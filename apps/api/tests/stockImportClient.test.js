const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DATA_PROCESSING_SERVICE_URL = 'http://127.0.0.1:8000';
process.env.DATA_PROCESSING_SERVICE_API_KEY = 'test-internal-key';
const client = require('../src/integrations/dataProcessingClient');

const file = { originalname: 'stok.xlsx', buffer: Buffer.from('workbook') };
const emptySummary = () => ({
  totalRows: 0, valid: 0, invalid: 0, duplicate: 0, rowsWithWarnings: 0, movements: 0,
});
const sheetSummary = (rows) => ({
  totalRows: rows.length,
  valid: rows.filter((row) => row.status === 'valid').length,
  invalid: rows.filter((row) => row.status === 'invalid').length,
  duplicate: rows.filter((row) => row.status === 'duplicate').length,
  rowsWithWarnings: rows.filter((row) => row.warnings.length > 0).length,
  movements: rows.reduce((total, row) => total + row.movements.length, 0),
});
const splitRow = () => ({
  sheet: 'Pemecahan', rowNumber: 2, status: 'valid', reason: null,
  values: {
    tanggal: '2026-10-06', barang_induk: 'Pupuk Urea Petro', sku_induk: 'UREA50KG',
    sku_hasil: 'UREA', jumlah_kemasan: 100, bahan_dipakai: 50,
    qty_induk_keluar: 50, catatan: '', aturan_sku: null,
  },
  rawValues: { tanggal: '2026-10-06', barang_induk: 'Pupuk Urea Petro',
    bahan_dipakai: 50, sku_hasil: 'UREA', jumlah_kemasan: 100, catatan: '' },
  movements: [
    { tanggal: '2026-10-06', sku: 'UREA50KG', jenis: 'SPLIT_OUT', qty: -50 },
    { tanggal: '2026-10-06', sku: 'UREA', jenis: 'SPLIT_IN', qty: 100 },
  ],
  errors: [], warnings: [], suggestions: [],
});
const assemblyRow = () => ({
  sheet: 'Rakit Paket', rowNumber: 2, status: 'valid', reason: null,
  values: { tanggal: '2026-10-22', sku_paket: 'PAKETAG', jumlah_paket: 3,
    catatan: '', aturan_sku: null },
  rawValues: { tanggal: '2026-10-22', sku_paket: 'PAKETAG', jumlah_paket: 3, catatan: '' },
  movements: [
    { tanggal: '2026-10-22', sku: 'AGB', jenis: 'ASSEMBLE_OUT', qty: -3 },
    { tanggal: '2026-10-22', sku: 'AGT', jenis: 'ASSEMBLE_OUT', qty: -3 },
    { tanggal: '2026-10-22', sku: 'PAKETAG', jenis: 'ASSEMBLE_IN', qty: 3 },
  ],
  errors: [], warnings: [], suggestions: [],
});
const makePayload = ({ rows = [], splitRows = [], assemblyRows = [] } = {}) => ({
  fileName: 'stok.xlsx', headerMapping: {},
  summary: { totalRows: rows.length, rowsWithChanges: 0, rowsWithErrors: 0, changeCount: 0 },
  rows, changeLog: [], splitRows, assemblyRows,
  transferSummary: {
    pemecahan: splitRows.length ? sheetSummary(splitRows) : emptySummary(),
    rakitPaket: assemblyRows.length ? sheetSummary(assemblyRows) : emptySummary(),
  },
  transferChangeLog: [],
});
const mockResponse = (t, payload) => t.mock.method(global, 'fetch', async (url, options) => {
  assert.equal(url, 'http://127.0.0.1:8000/api/v1/stock-imports/preview');
  assert.equal(options.headers['X-Internal-API-Key'], 'test-internal-key');
  assert.equal(options.body.get('file').name, 'stok.xlsx');
  return { ok: true, text: async () => JSON.stringify(payload) };
});
const isContractError = (error) => error.name === 'ServiceUnavailableError' &&
  error.statusCode === 502 && /tidak sesuai kontrak API/.test(error.message);

test('menerima respons Masuk Keluar dengan transfer kosong dan mempertahankan log', async (t) => {
  const payload = makePayload({ rows: [{ rowNumber: 2,
    values: { tanggal: '2026-10-04', sku: 'UREA50KG', jenis: 'RESTOK', qty: 1, catatan: '' },
    rawValues: { tanggal: '2026-10-04', sku: 'UREA50KG', jenis: 'RESTOK', qty: 1, catatan: '' },
    errors: [], hasChanges: false }] });
  payload.transferChangeLog.push({ tahap: 'stock_import_pemecahan', berkas: 'stok.xlsx',
    baris_excel: 2, kolom: 'bahan_dipakai', masalah: 'bahan dipakai kosong',
    tindakan: 'dihitung', nilai_lama: '', nilai_baru: 50 });
  mockResponse(t, payload);
  assert.deepEqual(await client.previewStockImport(file), payload);
});

[
  ['Pemecahan', [splitRow()], []],
  ['Rakit Paket', [], [assemblyRow()]],
  ['kedua sheet transfer', [splitRow()], [assemblyRow()]],
].forEach(([label, splitRows, assemblyRows]) => {
  test(`menerima respons ${label}`, async (t) => {
    const payload = makePayload({ splitRows, assemblyRows });
    mockResponse(t, payload);
    assert.deepEqual(await client.previewStockImport(file), payload);
  });
});

const setPath = (record, path, value) => {
  const keys = path.split('.');
  const lastKey = keys.pop();
  const target = keys.reduce((current, key) => current[key], record);
  target[lastKey] = value;
};

[
  ['sheet salah', 'splitRows.0.sheet', 'Rakit Paket'],
  ['nomor baris nol', 'splitRows.0.rowNumber', 0],
  ['status tak dikenal', 'splitRows.0.status', 'pending'],
  ['SKU mutasi kosong', 'splitRows.0.movements.0.sku', '  '],
  ['qty mutasi nol', 'splitRows.0.movements.0.qty', 0],
  ['qty mutasi bukan angka finite', 'splitRows.0.movements.0.qty', 'NaN'],
  ['operasi invalid masih berisi mutasi', 'splitRows.0.status', 'invalid'],
  ['operasi valid tanpa mutasi', 'splitRows.0.movements', []],
  ['warning tanpa code', 'splitRows.0.warnings', [{ field: 'bahan_dipakai', message: 'Beda' }]],
  ['error tanpa message', 'splitRows.0.errors', [{ field: 'sku_hasil', code: 'UNKNOWN' }]],
  ['suggestion tidak valid', 'splitRows.0.suggestions', [{ sku: 'UREA', nama: 123 }]],
  ['ringkasan mutasi tidak cocok', 'transferSummary.pemecahan.movements', 1],
  ['transferChangeLog bukan array', 'transferChangeLog', null],
  ['row transfer bukan objek', 'splitRows.0', null],
].forEach(([label, path, value]) => {
  test(`menolak ${label} dengan 502`, async (t) => {
    const payload = makePayload({ splitRows: [splitRow()] });
    setPath(payload, path, value);
    mockResponse(t, payload);
    await assert.rejects(client.previewStockImport(file), isContractError);
  });
});
