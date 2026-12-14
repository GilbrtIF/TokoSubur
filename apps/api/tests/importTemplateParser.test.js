const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const transactionService = require('../src/services/transactionService');
const transactionRepository = require('../src/repositories/transactionRepository');
const masterRepository = require('../src/repositories/masterRepository');
const {
  parseStockTemplate, parseSalesTemplate, normalizeSalesTemplateRows,
} = require('../src/utils/importTemplateParser');

const stockHeaders = {
  'Masuk Keluar': ['Tanggal', 'SKU', 'Jenis', 'Qty', 'Harga Beli Satuan', 'Supplier', 'Keterangan'],
  Pemecahan: ['Tanggal', 'Barang Induk', 'Bahan Dipakai (kg)', 'SKU Hasil', 'Jumlah Kemasan', 'Catatan'],
  'Rakit Paket': ['Tanggal', 'SKU Paket', 'Jumlah Paket Jadi', 'Catatan'],
};
const offlineHeaders = ['Tanggal', 'No. Nota', 'Nama Produk di Nota', 'Qty', 'Harga Satuan', 'Diskon', 'Subtotal', 'Catatan'];
const onlineHeaders = [
  'NO', 'TANGGAL PESANAN MASUK', 'NO ORDER', 'DAERAH', 'NO HP', 'SKU BARANG',
  'NAMA PRODUK', 'HARGA', 'QTY', 'BRUTO', 'DISKON', 'RP DISKON PLATFORM',
  'RP DISKON', 'NETTO', 'TOTAL', 'ONGKIR', 'PROMO ONGKIR',
  'BIAYA PROGRAM ONGKIR', 'SISA ONGKIR (TANGGUNGAN PEMBELI)',
  'KOMISI PLATFORM', 'KOMISI AFFILIATOR / BIAYA CASHBACK',
  'LABA KOTOR (TIKTOK)', 'HARGA KULAKAN', 'BIAYA PACKING',
  'LABA BERSIH', 'BIAYA BALIK KULAKAN', 'LABA BERSIH TOTAL',
];

const makeFile = (sheets, name = 'upload.xlsx') => {
  const workbook = XLSX.utils.book_new();
  sheets.forEach(([sheetName, rows]) => XLSX.utils.book_append_sheet(
    workbook, XLSX.utils.aoa_to_sheet(rows), sheetName
  ));
  return { originalname: name, buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) };
};

const makeStockSheets = (data = {}) => Object.entries(stockHeaders).map(([name, headers]) => [
  name, [headers, ...(data[name] || [])],
]);

const readProcessingWorkbook = (parsed) => XLSX.read(parsed.processingFile.buffer, { type: 'buffer' });

test('stok: workbook tiga sheet kosong tetap terbaca dengan urutan sheet yang sama', () => {
  const parsed = parseStockTemplate(makeFile(makeStockSheets()));
  assert.deepEqual(Object.keys(parsed.sheets), Object.keys(stockHeaders));
  assert.deepEqual(parsed.rows, []);
  Object.values(parsed.sheets).forEach((rows) => assert.deepEqual(rows, []));
  const processed = readProcessingWorkbook(parsed);
  assert.deepEqual(processed.SheetNames, Object.keys(stockHeaders));
  assert.deepEqual(XLSX.utils.sheet_to_json(processed.Sheets['Masuk Keluar'], { header: 1 }), [
    ['tanggal', 'sku', 'jenis', 'qty', 'keterangan'],
  ]);
});

test('stok: setiap worksheet tetap wajib ada dengan header template yang tepat', () => {
  const missing = makeStockSheets().filter(([name]) => name !== 'Pemecahan');
  assert.throws(() => parseStockTemplate(makeFile(missing)), /Sheet "Pemecahan" tidak ditemukan/);
  const wrongHeader = makeStockSheets();
  wrongHeader[2][1][0] = ['Tanggal', 'SKU Paket', 'Jumlah Paket Jadi', 'Keterangan'];
  assert.throws(() => parseStockTemplate(makeFile(wrongHeader)), /Header sheet "Rakit Paket"/);
});

test('stok: Masuk Keluar tetap kompatibel dan mempertahankan validasi jenis serta RESTOK', () => {
  const parsed = parseStockTemplate(makeFile(makeStockSheets({
    'Masuk Keluar': [
      ['2026-10-01', 'UREA50KG', 'RESTOK', '1 karung', '', '', ''],
      ['2026-10-02', 'UREA50KG', 'TIDAK ADA', 2, '', '', ''],
    ],
  })));
  assert.equal(parsed.rows, parsed.sheets['Masuk Keluar']);
  assert.deepEqual(parsed.rows.map(({ sheetName, rowNumber }) => [sheetName, rowNumber]), [
    ['Masuk Keluar', 2], ['Masuk Keluar', 3],
  ]);
  assert.equal(parsed.rowErrors.get(2).length, 2);
  assert.match(parsed.rowErrors.get(3)[0], /Jenis harus/);
  const processed = readProcessingWorkbook(parsed);
  assert.deepEqual(XLSX.utils.sheet_to_json(processed.Sheets['Masuk Keluar'], { header: 1 })[1], [
    '2026-10-01', 'UREA50KG', 'RESTOK', 1, '',
  ]);
});

test('stok: Pemecahan dan Rakit Paket masing-masing dapat berisi data tanpa ditolak', () => {
  const cases = [
    ['Pemecahan', ['2026-10-01', 'INDUK', 50, 'KEMASAN', 100, 'Pisah']],
    ['Rakit Paket', ['2026-10-02', 'PAKET', 5, 'Rakit']],
  ];
  cases.forEach(([name, row]) => {
    const parsed = parseStockTemplate(makeFile(makeStockSheets({ [name]: [row] })));
    assert.deepEqual(parsed.rows, []);
    assert.deepEqual(parsed.sheets[name][0], { sheetName: name, rowNumber: 2, cells: row });
    assert.deepEqual(readProcessingWorkbook(parsed).SheetNames, Object.keys(stockHeaders));
  });
});

test('stok: tiga sheet mempertahankan nilai, header, dan identitas baris Excel termasuk sela kosong', () => {
  const rows = {
    'Masuk Keluar': [['2026-10-01', 'INDUK', 'RESTOK', 1, 120000, 'Supplier A', 'Baru']],
    Pemecahan: [[], ['2026-10-02', 'INDUK', 50, 'KEMASAN', 100, 'Pisah']],
    'Rakit Paket': [['2026-10-03', 'PAKET', 5, 'Rakit']],
  };
  const parsed = parseStockTemplate(makeFile(makeStockSheets(rows)));
  assert.deepEqual(Object.values(parsed.sheets).flat().map(({ sheetName, rowNumber }) => [sheetName, rowNumber]), [
    ['Masuk Keluar', 2], ['Pemecahan', 3], ['Rakit Paket', 2],
  ]);
  const processed = readProcessingWorkbook(parsed);
  assert.deepEqual(processed.SheetNames, Object.keys(stockHeaders));
  ['Pemecahan', 'Rakit Paket'].forEach((name) => {
    const cells = XLSX.utils.sheet_to_json(processed.Sheets[name], { header: 1, defval: '', blankrows: true });
    assert.deepEqual(cells[0], stockHeaders[name]);
    rows[name].forEach((row, index) => {
      if (row.length > 0) assert.deepEqual(cells[index + 1], row);
    });
  });
});

test('offline: subtotal salah dan tanggal di luar bulan laporan ditolak per baris', () => {
  const parsed = parseSalesTemplate(makeFile([
    ['Penjualan Offline', [offlineHeaders, ['2026-09-30', '2610-0001', 'Produk A', 2, 15500, 0, 30000, '']]],
  ]));
  const [row] = normalizeSalesTemplateRows(parsed, { kanal: 'Offline', month: '2026-10' });
  assert.match(row.templateErrors.join('; '), /Tanggal harus berada/);
  assert.match(row.templateErrors.join('; '), /Subtotal tidak sesuai/);
});

test('online: menghitung diskon persen bila rupiah kosong; header harus lengkap', () => {
  const cells = Array(27).fill('');
  Object.assign(cells, { 1: '2026-09-30', 2: 'ORDER-1', 5: 'SKU-1', 6: 'Produk A', 7: 10000, 8: 2, 9: 20000, 10: 0.1, 13: 18000 });
  const parsed = parseSalesTemplate(makeFile([['Penjualan Online', [onlineHeaders, cells]]]));
  const [row] = normalizeSalesTemplateRows(parsed, { kanal: 'Shopee', month: '2026-10' });
  assert.equal(row.diskonRp, 2000);
  assert.deepEqual(row.templateErrors, []);
  assert.throws(() => parseSalesTemplate(makeFile([['Penjualan Online', [onlineHeaders.slice(0, -1), cells]]])), /Header sheet/);
});

test('preview online tanpa bulan manual menerima tanggal lintas bulan dan menolak tanggal tidak valid', async (t) => {
  t.mock.method(masterRepository, 'findChannels', async () => [{ kanal: 'Shopee', jenis: 'marketplace', kode: 'SHP' }]);
  t.mock.method(transactionRepository, 'findSellableProducts', async () => [{ sku: 'SKU-1', nama: 'Produk A', is_active: true, is_sellable: true, satuan_stok: 'pcs' }]);
  t.mock.method(transactionRepository, 'findMappedSkus', async () => []);
  t.mock.method(transactionRepository, 'findExistingTransactionIds', async () => []);
  const dataRows = ['2026-10-31', '2026-11-01', '2026-02-30'].map((date, i) => {
    const cells = Array(27).fill('');
    Object.assign(cells, { 1: date, 2: `ORDER-${i}`, 5: 'SKU-1', 6: 'Produk A', 7: 10000, 8: 2, 9: 20000 });
    return cells;
  });
  const file = makeFile([['Penjualan Online', [onlineHeaders, ...dataRows]]]);
  const result = await transactionService.previewSalesImport(file, { kanal: 'Shopee' });
  assert.equal(result.summary.readyCount, 2);
  assert.deepEqual(result.validRows.map((row) => row.tanggal), ['2026-10-31', '2026-11-01']);
  assert.equal(result.summary.errorCount, 1);
  assert.match(result.rejectedRows[0].reason, /Tanggal/);
});

test('stok: harga RESTOK menerima format Rupiah Indonesia', () => {
  const prices = [
    8900,
    '19.100',
    'Rp 19.100',
    'Rp 19.100,50',
    '19100,50',
  ];

  const rows = prices.map((price, index) => [
    `2026-10-${String(index + 1).padStart(2, '0')}`,
    `SKU-${index + 1}`,
    'RESTOK',
    10,
    price,
    'Supplier A',
    '',
  ]);

  rows.push(
    ['2026-10-06', 'SKU-INVALID-1', 'RESTOK', 10, 'Rp abc', 'Supplier A', ''],
    ['2026-10-07', 'SKU-INVALID-2', 'RESTOK', 10, '', 'Supplier A', ''],
    ['2026-10-08', 'SKU-INVALID-3', 'RESTOK', 10, 0, 'Supplier A', ''],
  );

  const parsed = parseStockTemplate(
    makeFile(makeStockSheets({
      'Masuk Keluar': rows,
    }))
  );

  prices.forEach((_, index) => {
    assert.equal(
      parsed.rowErrors.has(index + 2),
      false,
      `Harga pada baris ${index + 2} seharusnya valid`
    );
  });

  [7, 8, 9].forEach((rowNumber) => {
    assert.match(
      parsed.rowErrors.get(rowNumber).join('; '),
      /Harga Beli Satuan/
    );
  });
});

test('stok: tanggal serial Excel dinormalisasi pada ketiga sheet', () => {
  const parsed = parseStockTemplate(
    makeFile(makeStockSheets({
      'Masuk Keluar': [
        [46327, 'SKU-INDUK', 'RESTOK', 1, 19000, 'Supplier A', ''],
      ],
      Pemecahan: [
        [46328, 'SKU-INDUK', 1, 'SKU-HASIL', 2, 'Pemecahan'],
      ],
      'Rakit Paket': [
        [46333, 'SKU-PAKET', 2, 'Perakitan'],
      ],
    }))
  );

  const processed = readProcessingWorkbook(parsed);

  const expectedDates = {
    'Masuk Keluar': '2026-11-01',
    Pemecahan: '2026-11-02',
    'Rakit Paket': '2026-11-07',
  };

  Object.entries(expectedDates).forEach(([sheetName, expectedDate]) => {
    const rows = XLSX.utils.sheet_to_json(
      processed.Sheets[sheetName],
      {
        header: 1,
        defval: '',
        blankrows: true,
      }
    );

    assert.equal(rows[1][0], expectedDate, sheetName);
  });
});