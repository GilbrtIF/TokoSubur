const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');

const stockService = require('../src/services/stockService');
const stockRepository = require('../src/repositories/stockRepository');
const productRepository = require('../src/repositories/productRepository');
const dataProcessingClient = require('../src/integrations/dataProcessingClient');

const TEST_USER = {
  id: 1,
  username: 'test-owner',
  role: 'owner',
};

const createFile = () => ({
  originalname: 'stok-import.csv',
  mimetype: 'text/csv',
  buffer: Buffer.from('dummy'),
});

const createStockWorkbook = ({ masukKeluar = [], pemecahan = [], rakitPaket = [] } = {}) => {
  const workbook = XLSX.utils.book_new();
  [
    ['Masuk Keluar', ['Tanggal', 'SKU', 'Jenis', 'Qty', 'Harga Beli Satuan', 'Supplier', 'Keterangan'], masukKeluar],
    ['Pemecahan', ['Tanggal', 'Barang Induk', 'Bahan Dipakai (kg)', 'SKU Hasil', 'Jumlah Kemasan', 'Catatan'], pemecahan],
    ['Rakit Paket', ['Tanggal', 'SKU Paket', 'Jumlah Paket Jadi', 'Catatan'], rakitPaket],
  ].forEach(([name, headers, rows]) => {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, ...rows]), name);
  });
  return {
    originalname: 'stok-import.xlsx',
    mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }),
  };
};

const createRow = (
  rowNumber,
  values,
  { rawValues = values, errors = [] } = {}
) => ({
  rowNumber,
  values,
  rawValues,
  errors,
  hasChanges: false,
});

const createProcessed = (rows, overrides = {}) => ({
  fileName: 'stok-import.csv',
  headerMapping: {
    tanggal: 'tanggal',
    sku: 'sku',
    jenis: 'jenis',
    qty: 'qty',
  },
  summary: {
    totalRows: rows.length,
    rowsWithChanges: 0,
    rowsWithErrors: 0,
    changeCount: 0,
  },
  rows,
  changeLog: [],
  ...overrides,
});

const splitRow = (overrides = {}) => ({
  sheet: 'Pemecahan', rowNumber: 2, status: 'valid', reason: null,
  values: { tanggal: '2026-12-01', sku_induk: 'INDUK', sku_hasil: 'HASIL',
    barang_induk: 'INDUK', jumlah_kemasan: 5, bahan_dipakai: 10,
    qty_induk_keluar: 10, catatan: '' },
  rawValues: { tanggal: '2026-12-01', barang_induk: 'INDUK',
    bahan_dipakai: 10, sku_hasil: 'HASIL', jumlah_kemasan: 5, catatan: '' },
  movements: [
    { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'SPLIT_OUT', qty: -10 },
    { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'SPLIT_IN', qty: 5 },
  ],
  errors: [], warnings: [], suggestions: [],
  ...overrides,
});
const assemblyRow = (overrides = {}) => ({
  sheet: 'Rakit Paket', rowNumber: 2, status: 'valid', reason: null,
  values: { tanggal: '2026-12-01', sku_paket: 'PAKET', jumlah_paket: 2, catatan: '' },
  rawValues: { tanggal: '2026-12-01', sku_paket: 'PAKET', jumlah_paket: 2, catatan: '' },
  movements: [
    { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'ASSEMBLE_OUT', qty: -2 },
    { tanggal: '2026-12-01', sku: 'LAIN', jenis: 'ASSEMBLE_OUT', qty: -4 },
    { tanggal: '2026-12-01', sku: 'PAKET', jenis: 'ASSEMBLE_IN', qty: 2 },
  ],
  errors: [], warnings: [], suggestions: [],
  ...overrides,
});
const createTransferProcessed = ({ rows = [], splitRows = [], assemblyRows = [] } = {}) =>
  createProcessed(rows, { splitRows, assemblyRows,
    transferSummary: { pemecahan: {}, rakitPaket: {} }, transferChangeLog: [] });

const parentProduct = { sku: 'INDUK', is_active: true, is_induk_pemecahan: true };
const resultProduct = { sku: 'HASIL', is_active: true, sku_induk: 'INDUK', faktor_ke_induk: 2 };
const bundleProduct = { sku: 'PAKET', is_active: true, is_bundle: true };
const otherProduct = { sku: 'LAIN', is_active: true };
const bundleComponents = [
  { sku_paket: 'PAKET', sku_komponen: 'HASIL', qty_komponen_per_paket: 1, komponen_aktif: true },
  { sku_paket: 'PAKET', sku_komponen: 'LAIN', qty_komponen_per_paket: 2, komponen_aktif: true },
];

const activeProduct = {
  sku: 'SKU-001',
  nama: 'Pupuk Urea',
  satuan_stok: 'karung',
  is_active: true,
};

/**
 * Membuat mock untuk seluruh dependency preview.
 *
 * Tes tidak menggunakan FastAPI maupun PostgreSQL sungguhan.
 */
/**
 * Membuat mock untuk seluruh dependency preview.
 *
 * Tes tidak menggunakan FastAPI maupun PostgreSQL sungguhan.
 */
const mockPreviewDependencies = (
  t,
  processed,
  {
    products = [],
    aliases = [],
    existingMovements = [],
    findProductsBySkus,
    components = [],
    stocks = [],
    groupedMovements = [],
    supplierExists = async () => true,
  } = {}
) => {
  const findProductsImplementation =
    findProductsBySkus || (async () => products);

  // Mock FastAPI stock import preview.
  const previewMock = t.mock.method(
    dataProcessingClient,
    'previewStockImport',
    async () => processed
  );

  // Mock pencarian produk berdasarkan SKU.
  const productsMock = t.mock.method(
    stockRepository,
    'findProductsBySkus',
    findProductsImplementation
  );

  // Mock pencarian alias produk.
  const aliasesMock = t.mock.method(
    stockRepository,
    'findProductAliasesByTexts',
    async () => aliases
  );

  // Mock pemeriksaan duplikat di database.
  const duplicatesMock = t.mock.method(
    stockRepository,
    'findExistingStockMovementsForDedup',
    async () => existingMovements
  );

  // Mock pengambilan kelompok mutasi berdasarkan referensi.
  const groupedMovementsMock = t.mock.method(
    stockRepository,
    'findStockMovementsByRefs',
    async () => groupedMovements
  );

  // Mock konfigurasi komponen paket.
  const componentsMock = t.mock.method(
    stockRepository,
    'findBundleComponentsBySkus',
    async () => components
  );

  // Mock pengambilan stok terkini untuk simulasi transfer.
  const stocksMock = t.mock.method(
    stockRepository,
    'findCurrentStocksBySkus',
    async () => stocks
  );

  // Mock pemeriksaan keberadaan supplier.
  // Secara default supplier dianggap terdaftar.
  // Test dapat memberikan implementasi khusus untuk menguji supplier tidak valid.
  const supplierMock = t.mock.method(
    productRepository,
    'supplierExists',
    supplierExists
  );

  // Mock penyimpanan preview ke PostgreSQL.
  const saveMock = t.mock.method(
    stockRepository,
    'saveStockImportPreview',
    async ({ previewId }) => ({
      preview_id: previewId,
      expires_at: new Date(
        Date.now() + 15 * 60 * 1000
      ).toISOString(),
    })
  );

  return {
    previewMock,
    productsMock,
    aliasesMock,
    duplicatesMock,
    groupedMovementsMock,
    componentsMock,
    stocksMock,
    supplierMock,
    saveMock,
  };
};

/**
 * Memastikan preview tersimpan dengan identitas pengguna yang benar.
 */
const assertPreviewSaved = (result, saveMock) => {
  assert.match(
    result.previewId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );

  assert.ok(result.expiresAt);
  assert.ok(Number.isFinite(Date.parse(result.expiresAt)));

  assert.equal(saveMock.mock.callCount(), 1);

  const savedPayload = saveMock.mock.calls[0].arguments[0];

  assert.equal(savedPayload.previewId, result.previewId);
  assert.equal(savedPayload.requestedByUserId, TEST_USER.id);
  assert.equal(
    savedPayload.requestedByUsername,
    TEST_USER.username
  );
  assert.equal(savedPayload.fileName, result.fileName);
  assert.equal(savedPayload.expiresInMinutes, 15);

  assert.deepEqual(
    savedPayload.previewData.summary,
    result.summary
  );

  assert.deepEqual(
    savedPayload.previewData.validRows,
    result.validRows
  );

  assert.deepEqual(
    savedPayload.previewData.duplicateRows,
    result.duplicateRows
  );

  assert.deepEqual(
    savedPayload.previewData.rejectedRows,
    result.rejectedRows
  );
};

// ============================================================
// 1. File wajib diunggah.
// ============================================================

test('menolak preview ketika file tidak diunggah', async (t) => {
  const previewMock = t.mock.method(
    dataProcessingClient,
    'previewStockImport',
    async () => {
      throw new Error('FastAPI tidak seharusnya dipanggil');
    }
  );

  await assert.rejects(
    stockService.previewStockImport(null),
    /Berkas import stok wajib diunggah/
  );

  assert.equal(previewMock.mock.callCount(), 0);
});

test('workbook campuran diteruskan ke FastAPI dan operasi transfer tetap tercatat', async (t) => {
  const masukKeluar = [['2026-12-01', 'SKU-001', 'RESTOK', 1, 10000, 'Pemasok', '']];
  const processed = createTransferProcessed({
    rows: [createRow(2, { tanggal: '2026-12-01', sku: 'SKU-001', jenis: 'RESTOK', qty: 1, catatan: '' })],
    assemblyRows: [assemblyRow({ status: 'invalid', reason: 'Paket tidak valid', movements: [],
      errors: [{ field: 'sku_paket', code: 'UNKNOWN_PRODUCT', message: 'Paket tidak valid' }] })],
  });
  const { previewMock, saveMock } = mockPreviewDependencies(t, processed, {
    products: [activeProduct],
  });
  const file = createStockWorkbook({ masukKeluar,
    rakitPaket: [['2026-12-01', 'PAKET', 2, '']] });
  const result = await stockService.previewStockImport(file, TEST_USER);
  assert.equal(previewMock.mock.callCount(), 1);
  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.transferOperations.assemblyRows[0].status, 'invalid');
  assertPreviewSaved(result, saveMock);
});

test('workbook Masuk Keluar saja tetap diteruskan ke FastAPI dan menghasilkan preview', async (t) => {
  const processed = createProcessed([
    createRow(2, { tanggal: '2026-12-01', sku: 'SKU-001', jenis: 'RESTOK', qty: 1, catatan: '' }),
  ]);
  const { previewMock, saveMock } = mockPreviewDependencies(t, processed, {
    products: [activeProduct],
  });
  const file = createStockWorkbook({
    masukKeluar: [['2026-12-01', 'SKU-001', 'RESTOK', 1, 10000, 'Pemasok', '']],
  });
  const result = await stockService.previewStockImport(file, TEST_USER);
  assert.equal(previewMock.mock.callCount(), 1);
  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.validRows[0].jenis, 'RESTOCK_IN');
  assertPreviewSaved(result, saveMock);
});

test('Masuk Keluar tetap memetakan Restok, Retur Pembeli, dan Rusak/Kadaluarsa', async (t) => {
  const processed = createTransferProcessed({ rows: [
    createRow(2, { tanggal: '2026-12-01', sku: 'SKU-001', jenis: 'RESTOK', qty: 2, catatan: '' }),
    createRow(3, { tanggal: '2026-12-02', sku: 'SKU-001', jenis: 'RETUR PEMBELI', qty: 3, catatan: '' }),
    createRow(4, { tanggal: '2026-12-03', sku: 'SKU-001', jenis: 'RUSAK/KADALUARSA', qty: 1, catatan: '' }),
  ] });
  mockPreviewDependencies(t, processed, { products: [activeProduct] });
  const file = createStockWorkbook({ masukKeluar: [
    ['2026-12-01', 'SKU-001', 'RESTOK', 2, 10000, 'Pemasok', ''],
    ['2026-12-02', 'SKU-001', 'RETUR PEMBELI', 3, '', '', ''],
    ['2026-12-03', 'SKU-001', 'RUSAK/KADALUARSA', 1, '', '', ''],
  ] });
  const result = await stockService.previewStockImport(file, TEST_USER);
  assert.deepEqual(result.validRows.map((row) => [row.jenis, row.qty]), [
    ['RESTOCK_IN', 2], ['RETURN_IN', 3], ['DAMAGED_OUT', -1],
  ]);
  assert.match(result.validRows[0].catatan, /Supplier: PEMASOK/);
  assert.match(result.validRows[0].catatan, /10000/);
  assert.equal(result.transferOperations.summary.totalOperations, 0);
});

test('pembelian dalam karung tetap dikonversi menggunakan isi per pembelian', async (t) => {
  const processed = createTransferProcessed({ rows: [
    createRow(2, { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RESTOK', qty: 1, catatan: '' }),
  ] });
  mockPreviewDependencies(t, processed, { products: [{ ...parentProduct,
    isi_per_pembelian: 50, nama: 'Induk', satuan_stok: 'kg',
    satuan_beli: 'karung' }] });
  const file = createStockWorkbook({ masukKeluar: [
    ['2026-12-01', 'INDUK', 'RESTOK', '1 karung', 100000, 'Pemasok', ''],
  ] });
  const result = await stockService.previewStockImport(file, TEST_USER);
  assert.equal(result.validRows[0].qty, 50);
});

test('menolak RESTOK jika supplier tidak terdaftar', async (t) => {
  const processed = createTransferProcessed({
    rows: [
      createRow(2, {
        tanggal: '2026-12-01',
        sku: 'SKU-001',
        jenis: 'RESTOK',
        qty: 1,
        catatan: '',
      }),
    ],
  });

  mockPreviewDependencies(t, processed, {
    products: [activeProduct],
    supplierExists: async () => false,
  });

  const file = createStockWorkbook({
    masukKeluar: [
      [
        '2026-12-01',
        'SKU-001',
        'RESTOK',
        1,
        10000,
        'PEMASOK-TIDAK-ADA',
        '',
      ],
    ],
  });

  const result = await stockService.previewStockImport(file, TEST_USER);

  assert.equal(result.summary.readyCount, 0);
  assert.equal(result.summary.errorCount, 1);

  assert.match(
    result.rejectedRows[0].reason,
    /Supplier "PEMASOK-TIDAK-ADA" tidak ditemukan/
  );
});

const previewTransfer = async (t, {
  splitRows = [], assemblyRows = [], products = [parentProduct, resultProduct,
    bundleProduct, otherProduct], components = bundleComponents,
  stocks = [{ sku: 'INDUK', stok: 20 }, { sku: 'HASIL', stok: 10 },
    { sku: 'LAIN', stok: 10 }], existingMovements = [], groupedMovements = [],
} = {}) => {
  const movementInsert = t.mock.method(stockRepository, 'insertStockMovementsBatch', async () =>
    assert.fail('Preview tidak boleh menyimpan mutasi stok'));
  const batchInsert = t.mock.method(stockRepository, 'insertStockImportBatch', async () =>
    assert.fail('Preview tidak boleh membuat batch import'));
  const processed = createTransferProcessed({ splitRows, assemblyRows });
  const mocks = mockPreviewDependencies(t, processed, {
    products, components, stocks, existingMovements, groupedMovements,
  });
  const file = createStockWorkbook({
    pemecahan: splitRows.map((row) => [row.values.tanggal, row.values.barang_induk,
      row.values.bahan_dipakai, row.values.sku_hasil, row.values.jumlah_kemasan, row.values.catatan]),
    rakitPaket: assemblyRows.map((row) => [row.values.tanggal, row.values.sku_paket,
      row.values.jumlah_paket, row.values.catatan]),
  });
  const result = await stockService.previewStockImport(file, TEST_USER);
  assertPreviewSaved(result, mocks.saveMock);
  assert.equal(movementInsert.mock.callCount(), 0);
  assert.equal(batchInsert.mock.callCount(), 0);
  return { result, mocks };
};

const previewCombined = async (t, {
  masukKeluar = [], splitRows = [], assemblyRows = [],
  products = [parentProduct, resultProduct, bundleProduct, otherProduct],
  components = bundleComponents, stocks = [], existingMovements = [],
} = {}) => {
  const movementInsert = t.mock.method(stockRepository, 'insertStockMovementsBatch', async () =>
    assert.fail('Preview tidak boleh menyimpan mutasi stok'));
  const batchInsert = t.mock.method(stockRepository, 'insertStockImportBatch', async () =>
    assert.fail('Preview tidak boleh membuat batch import'));
  const rows = masukKeluar.map((row, index) => createRow(index + 2, {
    tanggal: row.tanggal, sku: row.sku, jenis: row.jenis, qty: row.qty, catatan: '',
  }));
  const processed = createTransferProcessed({ rows, splitRows, assemblyRows });
  const mocks = mockPreviewDependencies(t, processed, {
    products, components, stocks, existingMovements,
  });
  const file = createStockWorkbook({
    masukKeluar: masukKeluar.map((row) => [row.tanggal, row.sku, row.jenis, row.qty,
      row.jenis === 'RESTOK' ? 10000 : '', row.jenis === 'RESTOK' ? 'Pemasok' : '', '']),
    pemecahan: splitRows.map((row) => [row.values.tanggal, row.values.barang_induk,
      row.values.bahan_dipakai, row.values.sku_hasil, row.values.jumlah_kemasan, row.values.catatan]),
    rakitPaket: assemblyRows.map((row) => [row.values.tanggal, row.values.sku_paket,
      row.values.jumlah_paket, row.values.catatan]),
  });
  const result = await stockService.previewStockImport(file, TEST_USER);
  assertPreviewSaved(result, mocks.saveMock);
  assert.equal(movementInsert.mock.callCount(), 0);
  assert.equal(batchInsert.mock.callCount(), 0);
  return { result, mocks };
};

test('preview hanya Pemecahan menyimpan dua mutasi sebagai satu operasi tanpa insert', async (t) => {
  const { result } = await previewTransfer(t, { splitRows: [splitRow()] });
  assert.deepEqual(result.summary, { totalRows: 0, readyCount: 0,
    duplicateCount: 0, errorCount: 0 });
  assert.equal(result.transferOperations.summary.validOperations, 1);
  assert.equal(result.transferOperations.summary.movementCount, 2);
  assert.deepEqual(result.transferOperations.splitRows[0].source,
    { sheetName: 'Pemecahan', rowNumber: 2 });
  assert.deepEqual(result.transferOperations.splitRows[0].movements.map((row) => row.jenis),
    ['SPLIT_OUT', 'SPLIT_IN']);
});

test('warning MATERIAL_MISMATCH tetap diterima tanpa mengubah mutasi', async (t) => {
  const warning = { field: 'bahan_dipakai', code: 'MATERIAL_MISMATCH', message: 'Bahan berbeda' };
  const row = splitRow({ warnings: [warning] });
  const { result } = await previewTransfer(t, { splitRows: [row] });
  assert.equal(result.transferOperations.splitRows[0].status, 'valid');
  assert.deepEqual(result.transferOperations.splitRows[0].warnings, [warning]);
});

[
  ['induk tidak ditemukan', { products: [resultProduct] }],
  ['induk nonaktif', { products: [{ ...parentProduct, is_active: false }, resultProduct] }],
  ['bukan induk pemecahan', { products: [{ ...parentProduct, is_induk_pemecahan: false }, resultProduct] }],
  ['hasil tidak ditemukan', { products: [parentProduct] }],
  ['hasil nonaktif', { products: [parentProduct, { ...resultProduct, is_active: false }] }],
  ['relasi induk salah', { products: [parentProduct, { ...resultProduct, sku_induk: 'LAIN' }] }],
  ['faktor tidak valid', { products: [parentProduct, { ...resultProduct, faktor_ke_induk: 0 }] }],
  ['jumlah kemasan tidak valid', { splitRows: [splitRow({ values: {
    ...splitRow().values, jumlah_kemasan: 0 } })] }],
  ['rencana mutasi tidak sesuai', { splitRows: [splitRow({ movements: [
    { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'SPLIT_OUT', qty: -9 },
    { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'SPLIT_IN', qty: 5 },
  ] })] }],
  ['stok induk tidak cukup', { stocks: [{ sku: 'INDUK', stok: 9 }] }],
].forEach(([name, config]) => {
  test(`Pemecahan menolak seluruh operasi saat ${name}`, async (t) => {
    const { result } = await previewTransfer(t, { splitRows: [splitRow()], ...config });
    const [operation] = result.transferOperations.splitRows;
    assert.equal(operation.status, 'invalid');
    assert.equal(result.transferOperations.summary.validOperations, 0);
    assert.equal(result.transferOperations.summary.movementCount, 0);
  });
});

test('preview hanya Rakit Paket menyimpan komponen keluar dan paket masuk sebagai kelompok', async (t) => {
  const { result } = await previewTransfer(t, { assemblyRows: [assemblyRow()] });
  const [operation] = result.transferOperations.assemblyRows;
  assert.equal(operation.status, 'valid');
  assert.deepEqual(operation.source, { sheetName: 'Rakit Paket', rowNumber: 2 });
  assert.deepEqual(operation.movements.map((move) => move.jenis),
    ['ASSEMBLE_OUT', 'ASSEMBLE_OUT', 'ASSEMBLE_IN']);
  assert.equal(result.transferOperations.summary.movementCount, 3);
});

[
  ['bundle tidak ditemukan', { products: [resultProduct, otherProduct] }],
  ['bundle nonaktif', { products: [{ ...bundleProduct, is_active: false }, resultProduct, otherProduct] }],
  ['produk bukan bundle', { products: [{ ...bundleProduct, is_bundle: false }, resultProduct, otherProduct] }],
  ['tanpa komponen', { components: [] }],
  ['komponen tidak aktif', { components: [bundleComponents[0],
    { ...bundleComponents[1], komponen_aktif: false }] }],
  ['rasio tidak valid', { components: [bundleComponents[0],
    { ...bundleComponents[1], qty_komponen_per_paket: 0 }] }],
  ['jumlah paket tidak valid', { assemblyRows: [assemblyRow({ values: {
    ...assemblyRow().values, jumlah_paket: 0 } })] }],
  ['rencana komponen tidak sesuai', { assemblyRows: [assemblyRow({ movements: [
    { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'ASSEMBLE_OUT', qty: -2 },
    { tanggal: '2026-12-01', sku: 'LAIN', jenis: 'ASSEMBLE_OUT', qty: -3 },
    { tanggal: '2026-12-01', sku: 'PAKET', jenis: 'ASSEMBLE_IN', qty: 2 },
  ] })] }],
  ['satu komponen kurang stok', { stocks: [{ sku: 'HASIL', stok: 10 },
    { sku: 'LAIN', stok: 3 }] }],
].forEach(([name, config]) => {
  test(`Rakit Paket menolak seluruh operasi saat ${name}`, async (t) => {
    const { result } = await previewTransfer(t, { assemblyRows: [assemblyRow()], ...config });
    assert.equal(result.transferOperations.assemblyRows[0].status, 'invalid');
    assert.equal(result.transferOperations.summary.movementCount, 0);
  });
});

test('workbook kedua sheet transfer membedakan nomor baris sama dan ringkasan terpisah', async (t) => {
  const { result } = await previewTransfer(t, { splitRows: [splitRow()],
    assemblyRows: [assemblyRow()] });
  assert.equal(result.transferOperations.summary.totalOperations, 2);
  assert.equal(result.transferOperations.summary.movementCount, 5);
  assert.equal(result.validRows.length, 0);
  assert.deepEqual(result.transferOperations.splitRows[0].source,
    { sheetName: 'Pemecahan', rowNumber: 2 });
  assert.deepEqual(result.transferOperations.assemblyRows[0].source,
    { sheetName: 'Rakit Paket', rowNumber: 2 });
});

test('workbook tiga sheet berisi data menghasilkan preview lama dan dua kelompok transfer', async (t) => {
  const processed = createTransferProcessed({
    rows: [createRow(2, { tanggal: '2026-12-01', sku: 'SKU-001',
      jenis: 'RESTOK', qty: 1, catatan: '' })],
    splitRows: [splitRow()], assemblyRows: [assemblyRow()],
  });
  const { saveMock } = mockPreviewDependencies(t, processed, {
    products: [activeProduct, parentProduct, resultProduct, bundleProduct, otherProduct],
    components: bundleComponents,
    stocks: [{ sku: 'INDUK', stok: 10 }, { sku: 'HASIL', stok: 0 },
      { sku: 'LAIN', stok: 4 }],
  });
  const file = createStockWorkbook({
    masukKeluar: [['2026-12-01', 'SKU-001', 'RESTOK', 1, 10000, 'Pemasok', '']],
    pemecahan: [['2026-12-01', 'INDUK', 10, 'HASIL', 5, '']],
    rakitPaket: [['2026-12-01', 'PAKET', 2, '']],
  });
  const result = await stockService.previewStockImport(file, TEST_USER);
  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.transferOperations.summary.validOperations, 2);
  assert.equal(result.transferOperations.summary.movementCount, 5);
  assertPreviewSaved(result, saveMock);
});

const storedSplitGroup = (ref = 'BATCH-2026-12-01-ABCD-1') => [
  { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'SPLIT_OUT', qty: -10,
    ref, sumber: 'Pemecahan ke HASIL' },
  { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'SPLIT_IN', qty: 5,
    ref, sumber: 'Pemecahan dari INDUK' },
];
const storedAssemblyGroup = (ref = 'BATCH-2026-12-01-ABCD-2') => [
  { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'ASSEMBLE_OUT', qty: -2,
    ref, sumber: 'Perakitan paket PAKET' },
  { tanggal: '2026-12-01', sku: 'LAIN', jenis: 'ASSEMBLE_OUT', qty: -4,
    ref, sumber: 'Perakitan paket PAKET' },
  { tanggal: '2026-12-01', sku: 'PAKET', jenis: 'ASSEMBLE_IN', qty: 2,
    ref, sumber: 'Hasil perakitan paket PAKET' },
];

test('Pemecahan identik dengan satu ref tersimpan menjadi duplikat kelompok', async (t) => {
  const group = storedSplitGroup();
  const { result } = await previewTransfer(t, { splitRows: [splitRow()],
    existingMovements: group, groupedMovements: group });
  assert.equal(result.transferOperations.splitRows[0].status, 'duplicate');
  assert.equal(result.transferOperations.summary.movementCount, 0);
});

test('Rakit Paket identik dengan satu ref tersimpan menjadi duplikat kelompok', async (t) => {
  const group = storedAssemblyGroup();
  const { result } = await previewTransfer(t, { assemblyRows: [assemblyRow()],
    existingMovements: group, groupedMovements: group });
  assert.equal(result.transferOperations.assemblyRows[0].status, 'duplicate');
});

test('kecocokan satu kaki mutasi menghasilkan konflik tanpa menerima kaki lainnya', async (t) => {
  const partial = storedSplitGroup().slice(0, 1);
  const { result } = await previewTransfer(t, { splitRows: [splitRow()],
    existingMovements: partial, groupedMovements: partial });
  assert.equal(result.transferOperations.splitRows[0].status, 'conflict');
  assert.equal(result.transferOperations.summary.conflictOperations, 1);
  assert.equal(result.transferOperations.summary.movementCount, 0);
});

test('kelompok ref dengan mutasi tambahan bukan duplikat penuh', async (t) => {
  const group = [...storedSplitGroup(), { tanggal: '2026-12-01', sku: 'LAIN',
    jenis: 'SPLIT_IN', qty: 1, ref: 'BATCH-2026-12-01-ABCD-1', sumber: 'Tambahan' }];
  const { result } = await previewTransfer(t, { splitRows: [splitRow()],
    existingMovements: group.slice(0, 2), groupedMovements: group });
  assert.equal(result.transferOperations.splitRows[0].status, 'conflict');
});

test('ref kosong tidak digabung menjadi kelompok duplikat palsu', async (t) => {
  const rows = storedSplitGroup('').map((row) => ({ ...row, ref: '' }));
  const { result } = await previewTransfer(t, { splitRows: [splitRow()],
    existingMovements: rows });
  assert.equal(result.transferOperations.splitRows[0].status, 'conflict');
});

test('frekuensi kelompok tersimpan dihitung; satu ref tidak menghapus dua operasi sumber', async (t) => {
  const group = storedSplitGroup();
  const { result } = await previewTransfer(t, { splitRows: [splitRow(),
    splitRow({ rowNumber: 3 })], existingMovements: group, groupedMovements: group });
  assert.deepEqual(result.transferOperations.splitRows.map((row) => row.status),
    ['duplicate', 'valid']);
  assert.equal(result.transferOperations.summary.movementCount, 2);
});

test('status duplicate FastAPI tidak membuat mutasi baru', async (t) => {
  const row = assemblyRow({ status: 'duplicate', reason: 'Baris identik', movements: [] });
  const { result } = await previewTransfer(t, { assemblyRows: [row] });
  assert.equal(result.transferOperations.assemblyRows[0].status, 'duplicate');
  assert.equal(result.transferOperations.summary.movementCount, 0);
});

test('simulasi menggunakan hasil operasi sebelumnya dan menolak operasi berikutnya secara utuh', async (t) => {
  const rows = [splitRow(), splitRow({ rowNumber: 3 })];
  const { result } = await previewTransfer(t, { splitRows: rows,
    stocks: [{ sku: 'INDUK', stok: 10 }] });
  assert.deepEqual(result.transferOperations.splitRows.map((row) => row.status),
    ['valid', 'invalid']);
  assert.equal(result.transferOperations.summary.movementCount, 2);
});

test('operasi invalid tidak mengubah saldo simulasi bagi operasi berikutnya', async (t) => {
  const bad = splitRow({ movements: [
    { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'SPLIT_OUT', qty: -9 },
    { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'SPLIT_IN', qty: 5 },
  ] });
  const good = splitRow({ rowNumber: 3 });
  const { result } = await previewTransfer(t, { splitRows: [bad, good],
    stocks: [{ sku: 'INDUK', stok: 10 }] });
  assert.deepEqual(result.transferOperations.splitRows.map((row) => row.status),
    ['invalid', 'valid']);
});

const datedSplitRow = (rowNumber, tanggal) => {
  const row = splitRow({ rowNumber });
  return { ...row, values: { ...row.values, tanggal },
    rawValues: { ...row.rawValues, tanggal },
    movements: row.movements.map((movement) => ({ ...movement, tanggal })) };
};

test('simulasi mengurutkan tanggal sebelum nomor baris', async (t) => {
  const { result } = await previewTransfer(t, { splitRows: [
    datedSplitRow(2, '2026-12-02'), datedSplitRow(3, '2026-12-01')],
  stocks: [{ sku: 'INDUK', stok: 10 }] });
  assert.deepEqual(result.transferOperations.splitRows.map((row) => row.status),
    ['invalid', 'valid']);
});

test('pada tanggal sama Pemecahan diproses sebelum Rakit Paket', async (t) => {
  const { result } = await previewTransfer(t, { splitRows: [splitRow()],
    assemblyRows: [assemblyRow()], stocks: [
      { sku: 'INDUK', stok: 10 }, { sku: 'HASIL', stok: 0 }, { sku: 'LAIN', stok: 4 }],
  });
  assert.deepEqual([result.transferOperations.splitRows[0].status,
    result.transferOperations.assemblyRows[0].status], ['valid', 'valid']);
});

test('RESTOK Masuk Keluar menambah saldo sebelum Pemecahan pada tanggal sama', async (t) => {
  const row = splitRow({ values: { ...splitRow().values, jumlah_kemasan: 15,
    qty_induk_keluar: 30 }, movements: [
    { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'SPLIT_OUT', qty: -30 },
    { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'SPLIT_IN', qty: 15 },
  ] });
  const { result, mocks } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RESTOK', qty: 50 }],
    splitRows: [row], stocks: [{ sku: 'INDUK', stok: 0 }],
  });
  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.transferOperations.splitRows[0].status, 'valid');
  assert.equal(result.transferSummary.pemecahan.valid, 1);
  assert.equal(mocks.stocksMock.mock.callCount(), 1);
});

test('DAMAGED_OUT lebih dulu mengurangi saldo yang dibutuhkan Rakit Paket', async (t) => {
  const row = assemblyRow({ values: { ...assemblyRow().values, jumlah_paket: 3 },
    movements: [
      { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'ASSEMBLE_OUT', qty: -3 },
      { tanggal: '2026-12-01', sku: 'LAIN', jenis: 'ASSEMBLE_OUT', qty: -6 },
      { tanggal: '2026-12-01', sku: 'PAKET', jenis: 'ASSEMBLE_IN', qty: 3 },
    ] });
  const { result } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-01', sku: 'HASIL', jenis: 'RUSAK/KADALUARSA', qty: 3 }],
    assemblyRows: [row], stocks: [{ sku: 'HASIL', stok: 5 }, { sku: 'LAIN', stok: 6 }],
  });
  assert.equal(result.validRows[0].qty, -3);
  assert.equal(result.transferOperations.assemblyRows[0].status, 'invalid');
  assert.equal(result.transferSummary.rakitPaket.invalid, 1);
  assert.equal(result.transferSummary.rakitPaket.movements, 0);
});

test('tanggal lebih awal mendahului prioritas sheet', async (t) => {
  const split = datedSplitRow(2, '2026-12-01');
  const { result } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-02', sku: 'INDUK', jenis: 'RESTOK', qty: 10 }],
    splitRows: [split], stocks: [{ sku: 'INDUK', stok: 0 }],
  });
  assert.equal(result.transferOperations.splitRows[0].status, 'invalid');
  assert.equal(result.summary.readyCount, 1);
});

test('pada tanggal sama Masuk Keluar lalu Pemecahan lalu Rakit Paket berbagi satu saldo', async (t) => {
  const { result, mocks } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RESTOK', qty: 10 }],
    splitRows: [splitRow()], assemblyRows: [assemblyRow()],
    stocks: [{ sku: 'INDUK', stok: 0 }, { sku: 'HASIL', stok: 0 }, { sku: 'LAIN', stok: 4 }],
  });
  assert.equal(result.summary.readyCount, 1);
  assert.deepEqual([result.transferOperations.splitRows[0].status,
    result.transferOperations.assemblyRows[0].status], ['valid', 'valid']);
  assert.equal(mocks.stocksMock.mock.callCount(), 1);
});

test('perakitan gagal tidak memakai stok komponen bagi operasi berikutnya', async (t) => {
  const smaller = assemblyRow({ rowNumber: 3,
    values: { ...assemblyRow().values, jumlah_paket: 1 },
    movements: [
      { tanggal: '2026-12-01', sku: 'HASIL', jenis: 'ASSEMBLE_OUT', qty: -1 },
      { tanggal: '2026-12-01', sku: 'LAIN', jenis: 'ASSEMBLE_OUT', qty: -2 },
      { tanggal: '2026-12-01', sku: 'PAKET', jenis: 'ASSEMBLE_IN', qty: 1 },
    ] });
  const { result } = await previewCombined(t, {
    assemblyRows: [assemblyRow(), smaller],
    stocks: [{ sku: 'HASIL', stok: 2 }, { sku: 'LAIN', stok: 2 }],
  });
  assert.deepEqual(result.transferOperations.assemblyRows.map((row) => row.status),
    ['invalid', 'valid']);
  assert.equal(result.transferSummary.rakitPaket.invalid, 1);
  assert.equal(result.transferSummary.rakitPaket.valid, 1);
  assert.equal(result.transferSummary.rakitPaket.movements, 3);
});

test('nomor baris Masuk Keluar menentukan urutan pada tanggal sama', async (t) => {
  const invalid = splitRow({ status: 'invalid', reason: 'Sumber tidak valid', movements: [],
    errors: [{ field: 'sku_hasil', code: 'UNKNOWN', message: 'Sumber tidak valid' }] });
  const { result } = await previewCombined(t, {
    masukKeluar: [
      { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RESTOK', qty: 5 },
      { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RUSAK/KADALUARSA', qty: 4 },
    ], splitRows: [invalid], stocks: [{ sku: 'INDUK', stok: 0 }],
  });
  assert.equal(result.summary.readyCount, 2);
  assert.equal(result.summary.errorCount, 0);
});

test('DAMAGED_OUT tanpa saldo ditolak dan tidak mengurangi saldo untuk Pemecahan', async (t) => {
  const { result } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RUSAK/KADALUARSA', qty: 5 }],
    splitRows: [splitRow()], stocks: [{ sku: 'INDUK', stok: 2 }],
  });
  assert.equal(result.validRows.length, 0);
  assert.equal(result.rejectedRows.length, 1);
  assert.equal(result.rejectedRows[0].rowNumber, 2);
  assert.match(result.rejectedRows[0].reason, /INDUK.*dibutuhkan 5.*tersedia 2/);
  assert.equal(result.summary.readyCount, 0);
  assert.equal(result.summary.errorCount, 1);
  assert.equal(result.transferOperations.splitRows[0].status, 'invalid');
});

test('ADJUSTMENT positif dan negatif mempertahankan tanda pada workbook gabungan', async (t) => {
  const invalid = splitRow({ status: 'invalid', reason: 'Sumber tidak valid', movements: [],
    errors: [{ field: 'sku_hasil', code: 'UNKNOWN', message: 'Sumber tidak valid' }] });
  const { result } = await previewCombined(t, {
    masukKeluar: [
      { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'ADJUSTMENT', qty: 10 },
      { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'ADJUSTMENT', qty: -3 },
      { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'ADJUSTMENT', qty: -20 },
    ], splitRows: [invalid], stocks: [{ sku: 'INDUK', stok: 0 }],
  });
  assert.deepEqual(result.validRows.map((row) => row.qty), [10, -3]);
  assert.equal(result.rejectedRows.length, 1);
  assert.equal(result.rejectedRows[0].rowNumber, 4);
  assert.deepEqual(result.summary, { totalRows: 3, readyCount: 2,
    duplicateCount: 0, errorCount: 1 });
});

test('baris duplikat Masuk Keluar tidak menambah saldo simulasi', async (t) => {
  const old = { tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RETURN_IN', qty: 10,
    ref: 'IMPORT-1-2', sumber: 'Import Berkas (lama.xlsx)' };
  const { result } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RETUR PEMBELI', qty: 10 }],
    splitRows: [splitRow()], stocks: [{ sku: 'INDUK', stok: 0 }],
    existingMovements: [old],
  });
  assert.equal(result.summary.duplicateCount, 1);
  assert.equal(result.validRows.length, 0);
  assert.equal(result.transferOperations.splitRows[0].status, 'invalid');
});

test('single-sheet DAMAGED_OUT tetap valid tanpa pemeriksaan saldo baru', async (t) => {
  const { result, mocks } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-01', sku: 'INDUK', jenis: 'RUSAK/KADALUARSA', qty: 5 }],
    stocks: [{ sku: 'INDUK', stok: 0 }],
  });
  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.validRows[0].qty, -5);
  assert.equal(mocks.stocksMock.mock.callCount(), 0);
});

test('pengecualian ADJUSTMENT tidak mengubah validasi template single-sheet', async (t) => {
  const { result, mocks } = await previewCombined(t, {
    masukKeluar: [{ tanggal: '2026-12-01', sku: 'INDUK', jenis: 'ADJUSTMENT', qty: 5 }],
  });
  assert.equal(result.summary.readyCount, 0);
  assert.equal(result.summary.errorCount, 1);
  assert.equal(mocks.stocksMock.mock.callCount(), 0);
});

test('workbook tanpa data di ketiga worksheet tetap ditolak', async (t) => {
  const previewMock = t.mock.method(dataProcessingClient, 'previewStockImport', async () =>
    createTransferProcessed());
  const saveMock = t.mock.method(stockRepository, 'saveStockImportPreview', async () =>
    assert.fail('Preview kosong tidak boleh disimpan'));
  await assert.rejects(stockService.previewStockImport(createStockWorkbook(), TEST_USER),
    /Berkas tidak memiliki baris data/);
  assert.equal(previewMock.mock.callCount(), 1);
  assert.equal(saveMock.mock.callCount(), 0);
});

test('FastAPI yang menghilangkan baris transfer ditolak sebelum preview disimpan', async (t) => {
  const processed = createTransferProcessed();
  const previewMock = t.mock.method(dataProcessingClient, 'previewStockImport', async () => processed);
  const saveMock = t.mock.method(stockRepository, 'saveStockImportPreview', async () =>
    assert.fail('Preview tidak boleh disimpan'));
  const file = createStockWorkbook({ pemecahan: [['2026-12-01', 'INDUK', 10, 'HASIL', 5, '']] });
  await assert.rejects(stockService.previewStockImport(file, TEST_USER),
    (error) => error.statusCode === 502 && /seluruh baris sumber/.test(error.message));
  assert.equal(previewMock.mock.callCount(), 1);
  assert.equal(saveMock.mock.callCount(), 0);
});

// ============================================================
// 2. Error parsing dari FastAPI harus menjadi rejectedRows.
// ============================================================

test('meneruskan error parsing FastAPI ke rejectedRows', async (t) => {
  const processed = createProcessed([
    createRow(
      2,
      {
        tanggal: '2026-12-04',
        sku: 'SKU-001',
        jenis: 'restok',
        qty: 'abc',
      },
      {
        rawValues: {
          tanggal: '2026-12-04',
          sku: 'SKU-001',
          jenis: 'restok',
          qty: 'abc',
        },
        errors: [
          {
            field: 'qty',
            code: 'INVALID_NUMBER',
            message: 'Nilai qty tidak valid',
          },
        ],
      }
    ),
  ]);

  const mocks = mockPreviewDependencies(t, processed);

  const result = await stockService.previewStockImport(
    createFile(),
    TEST_USER
  );

  assert.equal(result.summary.totalRows, 1);
  assert.equal(result.summary.readyCount, 0);
  assert.equal(result.summary.errorCount, 1);

  assert.deepEqual(result.rejectedRows, [
    {
      rowNumber: 2,
      rawText: '2026-12-04 | SKU-001 | restok | abc',
      reason: 'qty: Nilai qty tidak valid',
    },
  ]);

  assert.equal(mocks.productsMock.mock.callCount(), 0);
  assert.equal(mocks.aliasesMock.mock.callCount(), 0);
  assert.equal(mocks.duplicatesMock.mock.callCount(), 0);

  // Preview yang seluruh barisnya ditolak tetap disimpan.
  assertPreviewSaved(result, mocks.saveMock);
});

// ============================================================
// 3. SKU langsung dari katalog harus berhasil diproses.
// ============================================================

test('memproses baris valid dengan SKU langsung', async (t) => {
  const processed = createProcessed([
    createRow(2, {
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      jenis: 'restok',
      qty: 10,
      catatan: 'Penambahan stok',
    }),
  ]);

  const mocks = mockPreviewDependencies(t, processed, {
    products: [activeProduct],
  });

  const result = await stockService.previewStockImport(
    createFile(),
    TEST_USER
  );

  assert.equal(result.fileName, 'stok-import.csv');

  assert.deepEqual(result.summary, {
    totalRows: 1,
    readyCount: 1,
    duplicateCount: 0,
    errorCount: 0,
  });

  assert.deepEqual(result.validRows, [
    {
      rowNumber: 2,
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      namaProduk: 'Pupuk Urea',
      satuanStok: 'karung',
      jenis: 'RESTOCK_IN',
      qty: 10,
      catatan: 'Penambahan stok',
    },
  ]);

  assert.deepEqual(result.rejectedRows, []);
  assert.deepEqual(result.duplicateRows, []);

  assert.deepEqual(result.headerMapping, processed.headerMapping);
  assert.deepEqual(result.processingSummary, processed.summary);
  assert.deepEqual(result.changeLog, processed.changeLog);

  // Pastikan hasil preview disimpan.
  assertPreviewSaved(result, mocks.saveMock);
});

// ============================================================
// 4. Alias produk harus diarahkan ke SKU katalog.
// ============================================================

test('memproses baris valid menggunakan alias produk', async (t) => {
  const processed = createProcessed([
    createRow(2, {
      tanggal: '2026-12-04',
      sku: 'Pupuk Urea',
      jenis: 'restok',
      qty: 5,
    }),
  ]);

  const mocks = mockPreviewDependencies(t, processed, {
    aliases: [
      {
        normalized_teks: 'pupuk urea',
        sku_hasil: 'SKU-001',
      },
    ],
    findProductsBySkus: async (skus) => {
      if (skus.includes('SKU-001')) {
        return [activeProduct];
      }

      return [];
    },
  });

  const result = await stockService.previewStockImport(
    createFile(),
    TEST_USER
  );

  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.validRows[0].sku, 'SKU-001');
  assert.equal(result.validRows[0].jenis, 'RESTOCK_IN');
  assert.equal(result.validRows[0].qty, 5);

  assertPreviewSaved(result, mocks.saveMock);
});

// ============================================================
// 5. Express tetap bertanggung jawab atas validasi bisnis.
// ============================================================

test('menolak baris yang gagal validasi bisnis Express', async (t) => {
  const processed = createProcessed([
    createRow(2, {
      tanggal: '2026-02-30',
      sku: 'SKU-001',
      jenis: 'restok',
      qty: 5,
    }),
    createRow(3, {
      tanggal: '2026-12-04',
      sku: 'SKU-404',
      jenis: 'restok',
      qty: 5,
    }),
    createRow(4, {
      tanggal: '2026-12-04',
      sku: 'SKU-002',
      jenis: 'restok',
      qty: 5,
    }),
    createRow(5, {
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      jenis: 'jenis-tidak-dikenal',
      qty: 5,
    }),
    createRow(6, {
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      jenis: 'restok',
      qty: 0,
    }),
    createRow(7, {
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      jenis: 'restok',
      qty: -2,
    }),
    createRow(8, {
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      jenis: 'penyesuaian',
      qty: -3,
    }),
  ]);

  const mocks = mockPreviewDependencies(t, processed, {
    products: [
      activeProduct,
      {
        sku: 'SKU-002',
        nama: 'Produk Nonaktif',
        satuan_stok: 'pcs',
        is_active: false,
      },
    ],
  });

  const result = await stockService.previewStockImport(
    createFile(),
    TEST_USER
  );

  assert.equal(result.summary.totalRows, 7);
  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.summary.errorCount, 6);

  assert.match(result.rejectedRows[0].reason, /Format tanggal/);

  assert.match(
    result.rejectedRows[1].reason,
    /SKU "SKU-404" tidak ditemukan/
  );

  assert.match(
    result.rejectedRows[2].reason,
    /sudah nonaktif/
  );

  assert.match(result.rejectedRows[3].reason, /Jenis mutasi/);

  assert.match(result.rejectedRows[4].reason, /qty "0"/);

  assert.match(result.rejectedRows[5].reason, /qty "-2"/);

  // Penyesuaian boleh memiliki qty negatif.
  assert.equal(result.validRows.length, 1);
  assert.equal(result.validRows[0].jenis, 'ADJUSTMENT');
  assert.equal(result.validRows[0].qty, -3);

  assertPreviewSaved(result, mocks.saveMock);
});

// ============================================================
// 6. Duplikat dalam file dan database harus terdeteksi.
// ============================================================

test('mendeteksi duplikat dalam file dan database', async (t) => {
  const processed = createProcessed([
    createRow(2, {
      tanggal: '2026-12-01',
      sku: 'SKU-001',
      jenis: 'restok',
      qty: 5,
    }),
    createRow(3, {
      tanggal: '2026-12-01',
      sku: 'SKU-001',
      jenis: 'restok',
      qty: 5,
    }),
    createRow(4, {
      tanggal: '2026-12-02',
      sku: 'SKU-001',
      jenis: 'restok',
      qty: 3,
    }),
  ]);

  const mocks = mockPreviewDependencies(t, processed, {
    products: [activeProduct],
    existingMovements: [
      {
        tanggal: '2026-12-02',
        sku: 'SKU-001',
        jenis: 'RESTOCK_IN',
        qty: 3,
        ref: 'IMPORT-123',
        sumber: 'Import Berkas (stok-lama.csv)',
      },
    ],
  });

  const result = await stockService.previewStockImport(
    createFile(),
    TEST_USER
  );

  assert.equal(result.summary.totalRows, 3);
  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.summary.duplicateCount, 2);

  assert.equal(result.validRows[0].rowNumber, 2);

  assert.deepEqual(
    result.duplicateRows.map((row) => row.rowNumber),
    [3, 4]
  );

  assert.match(
    result.duplicateRows[0].reason,
    /Baris duplikat di dalam berkas yang sama/
  );

  assert.match(
    result.duplicateRows[1].reason,
    /Mutasi identik sudah tercatat di database/
  );

  assertPreviewSaved(result, mocks.saveMock);
});


// ============================================================
// PR #17 - Quantity dengan satuan dan konversi SKU.
// ============================================================

const pr17PreviewStockQuantityCase = async (
  t,
  { product, qtyCell, qty, rawQty = qty }
) => {
  const values = {
    tanggal: '2026-12-01',
    sku: product.sku,
    jenis: 'RESTOK',
    qty,
    catatan: '',
  };

  const processed = createTransferProcessed({
    rows: [
      createRow(2, values, {
        rawValues: { ...values, qty: rawQty },
      }),
    ],
  });

  mockPreviewDependencies(t, processed, {
    products: [product],
  });

  const file = createStockWorkbook({
    masukKeluar: [[
      '2026-12-01',
      product.sku,
      'RESTOK',
      qtyCell,
      10000,
      'Pemasok',
      '',
    ]],
  });

  return stockService.previewStockImport(file, TEST_USER);
};

test('PR17: satu karung pada SKU turunan dikonversi menggunakan faktor ke induk', async (t) => {
  const product = {
    sku: 'DLMT',
    nama: 'Kapur Dolomite',
    is_active: true,
    is_induk_pemecahan: false,
    sku_induk: 'DLMT50KG',
    faktor_ke_induk: 0.5,
    satuan_stok: 'unit',
    satuan_beli: 'karung',
    isi_per_pembelian: 50,
  };

  const result = await pr17PreviewStockQuantityCase(t, {
    product,
    qtyCell: '1 karung',
    qty: 1,
    rawQty: 1,
  });

  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.validRows[0].qty, 100);
  assert.equal(result.validRows[0].satuanStok, 'unit');
});

test('PR17: pcs diterima untuk produk dengan satuan stok unit', async (t) => {
  const product = {
    ...activeProduct,
    sku: 'AGB',
    nama: 'Pupuk Amazing Grow',
    satuan_stok: 'unit',
    satuan_beli: 'pcs (min. beli 10)',
    isi_per_pembelian: 10,
  };

  const result = await pr17PreviewStockQuantityCase(t, {
    product,
    qtyCell: '20 pcs',
    qty: 20,
    rawQty: '20 pcs',
  });

  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.validRows[0].qty, 20);
});

test('PR17: kg diterima untuk produk dengan satuan stok kg', async (t) => {
  const product = {
    ...parentProduct,
    sku: 'UREA50KG',
    nama: 'Pupuk Urea Petro',
    is_active: true,
    satuan_stok: 'kg',
    satuan_beli: 'karung (SKU induk, tidak dijual)',
    isi_per_pembelian: 50,
  };

  const result = await pr17PreviewStockQuantityCase(t, {
    product,
    qtyCell: '50 kg',
    qty: 50,
    rawQty: '50 kg',
  });

  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.validRows[0].qty, 50);
});

test('PR17: bks diterima untuk produk yang satuan stoknya bks', async (t) => {
  const product = {
    ...activeProduct,
    sku: 'TEST-BKS',
    nama: 'Produk Bungkus',
    satuan_stok: 'bks',
    satuan_beli: 'bks',
    isi_per_pembelian: 1,
  };

  const result = await pr17PreviewStockQuantityCase(t, {
    product,
    qtyCell: '2 bks',
    qty: 2,
    rawQty: '2 bks',
  });

  assert.equal(result.summary.readyCount, 1);
  assert.equal(result.validRows[0].qty, 2);
});

test('PR17: satuan pcs ditolak untuk produk dengan satuan stok kg', async (t) => {
  const product = {
    ...parentProduct,
    sku: 'UREA50KG',
    nama: 'Pupuk Urea Petro',
    is_active: true,
    satuan_stok: 'kg',
    satuan_beli: 'karung (SKU induk, tidak dijual)',
    isi_per_pembelian: 50,
  };

  const result = await pr17PreviewStockQuantityCase(t, {
    product,
    qtyCell: '20 pcs',
    qty: 20,
    rawQty: '20 pcs',
  });

  assert.equal(result.summary.readyCount, 0);
  assert.equal(result.summary.errorCount, 1);
  assert.match(result.rejectedRows[0].reason, /satuan/i);
});
