
const test = require('node:test');
const assert = require('node:assert/strict');

const stockService = require('../src/services/stockService');
const stockRepository = require('../src/repositories/stockRepository');

const PREVIEW_ID = 'a6e8c90e-6a0a-4c22-8de7-7dcb1f20c001';

const TEST_USER = {
  id: 1,
  username: 'test-owner',
  role: 'owner',
};

const activeProduct = {
  sku: 'SKU-001',
  nama: 'Pupuk Urea',
  satuan_stok: 'karung',
  is_active: true,
};

const createValidRow = (overrides = {}) => ({
  rowNumber: 2,
  tanggal: '2026-12-04',
  sku: 'SKU-001',
  jenis: 'RESTOCK_IN',
  qty: 10,
  catatan: null,
  ...overrides,
});

const createPreviewData = (overrides = {}) => ({
  fileName: 'stok-import.csv',
  summary: {
    totalRows: 1,
    readyCount: 1,
    duplicateCount: 0,
    errorCount: 0,
  },
  validRows: [
    createValidRow(),
  ],
  duplicateRows: [],
  rejectedRows: [],
  ...overrides,
});

const createExistingMovement = (overrides = {}) => ({
  tanggal: '2026-12-04',
  sku: 'SKU-001',
  jenis: 'RESTOCK_IN',
  qty: 10,
  ref: 'IMPORT-123',
  sumber: 'Import Berkas (stok-lama.csv)',
  ...overrides,
});

const createBatch = (payload) => {
  let status = 'berhasil';

  if ((payload.newRowCount === undefined ? payload.validRows.length : payload.newRowCount) === 0) {
    status = 'gagal';
  } else if (
    payload.duplicateCount > 0 ||
    payload.rejectedRows.length > 0
  ) {
    status = 'sebagian';
  }

  return {
    batch_id: 501,
    jenis_impor: 'stok',
    nama_berkas: payload.fileName,
    baris_total: payload.totalRows,
    baris_baru: payload.newRowCount === undefined ? payload.validRows.length : payload.newRowCount,
    baris_duplikat: payload.duplicateCount,
    baris_ditolak: payload.rejectedRows.length,
    status,
    diimpor_oleh: payload.importedBy,
    diimpor_pada: '2026-12-04T10:00:00.000Z',
  };
};

/**
 * Membuat mock repository untuk pengujian commit.
 *
 * Tidak menggunakan koneksi PostgreSQL atau Supabase sungguhan.
 */
const mockCommitDependencies = (
  t,
  {
    previewData = createPreviewData(),
    previewOverrides = {},
    products = [activeProduct],
    existingMovements = [],
    findProductsBySkus,
    components = [],
    stocks = [],
    movementsByRef = [],
  } = {}
) => {
  const client = {
    mockTransactionClient: true,
  };

  const preview = {
    preview_id: PREVIEW_ID,
    requested_by_user_id: TEST_USER.id,
    requested_by_username: TEST_USER.username,
    nama_berkas: 'stok-import.csv',
    preview_data: previewData,
    created_at: new Date('2026-12-04T10:00:00Z'),
    expires_at: new Date('2026-12-04T10:15:00Z'),
    consumed_at: null,
    ...previewOverrides,
  };

  let transactionOptions = null;
  let insertPayload = null;
  let insertExecutor = null;

  const transactionMock = t.mock.method(
    stockRepository,
    'withStockImportPreviewTransaction',
    async (options, callback) => {
      transactionOptions = options;
      return callback(preview, client);
    }
  );

  const findProductsImplementation =
    findProductsBySkus || (async () => products);

  const productsMock = t.mock.method(
    stockRepository,
    'findProductsBySkus',
    findProductsImplementation
  );

  const lockMock = t.mock.method(
    stockRepository,
    'lockStockImportMovements',
    async () => undefined
  );

  const duplicatesMock = t.mock.method(
    stockRepository,
    'findExistingStockMovementsForDedup',
    async () => existingMovements
  );

  t.mock.method(stockRepository, 'findBundleComponentsBySkus', async () => components);
  t.mock.method(stockRepository, 'findStockMovementsByRefs', async () => movementsByRef);
  t.mock.method(stockRepository, 'findCurrentStocksBySkus', async () => stocks);

  const insertMock = t.mock.method(
    stockRepository,
    'insertStockImportBatch',
    async (payload, executor) => {
      insertPayload = payload;
      insertExecutor = executor;

      return {
        batch: createBatch(payload),
        insertedMovements: payload.validRows.map((row, index) => ({
          movement_id: index + 1,
          tanggal: row.tanggal,
          sku: row.sku,
          jenis: row.jenis,
          qty: row.qty,
        })),
      };
    }
  );

  return {
    client,
    transactionMock,
    productsMock,
    lockMock,
    duplicatesMock,
    insertMock,
    getTransactionOptions: () => transactionOptions,
    getInsertPayload: () => insertPayload,
    getInsertExecutor: () => insertExecutor,
  };
};

[
  ['Pemecahan', { splitRows: [{ source: { sheetName: 'Pemecahan', rowNumber: 2 } }], assemblyRows: [] }],
  ['Rakit Paket', { splitRows: [], assemblyRows: [{ source: { sheetName: 'Rakit Paket', rowNumber: 2 } }] }],
  ['kedua sheet', { splitRows: [{ source: { sheetName: 'Pemecahan', rowNumber: 2 } }],
    assemblyRows: [{ source: { sheetName: 'Rakit Paket', rowNumber: 2 } }] }],
].forEach(([label, transferOperations]) => {
  test(`commit menolak preview ${label} yang rusak sebelum insert`, async (t) => {
    const previewData = createPreviewData({ transferOperations });
    const mocks = mockCommitDependencies(t, { previewData });
    await assert.rejects(stockService.commitStockImport({
      previewId: PREVIEW_ID,
      requestedByUserId: TEST_USER.id,
      importedBy: TEST_USER.username,
    }), (error) => error.statusCode === 400 && /preview tidak valid/.test(error.message));
    assert.equal(mocks.insertMock.mock.callCount(), 0);
    assert.equal(mocks.lockMock.mock.callCount(), 0);
    assert.equal(mocks.productsMock.mock.callCount(), 0);
    assert.equal(previewData.validRows.length, 1);
  });
});

test('commit lama tetap menerima preview Masuk Keluar dengan transferOperations kosong', async (t) => {
  const previewData = createPreviewData({ transferOperations: {
    splitRows: [], assemblyRows: [], summary: { totalOperations: 0 },
  } });
  const mocks = mockCommitDependencies(t, { previewData });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id, importedBy: TEST_USER.username,
  });
  assert.equal(result.insertedCount, 1);
  assert.equal(mocks.insertMock.mock.callCount(), 1);
});

const splitOperation = (overrides = {}) => ({
  source: { sheetName: 'Pemecahan', rowNumber: 2 },
  operationType: 'SPLIT', fastApiStatus: 'valid', status: 'valid', reason: null,
  values: { tanggal: '2026-12-04', sku_induk: 'INDUK', sku_hasil: 'HASIL',
    jumlah_kemasan: 5 },
  rawValues: { sku_induk: 'INDUK', sku_hasil: 'HASIL', jumlah_kemasan: 5 },
  movements: [
    { tanggal: '2026-12-04', sku: 'INDUK', jenis: 'SPLIT_OUT', qty: -10,
      catatan: 'Pemecahan ke HASIL' },
    { tanggal: '2026-12-04', sku: 'HASIL', jenis: 'SPLIT_IN', qty: 5,
      catatan: 'Pemecahan dari INDUK' },
  ],
  errors: [], warnings: [], suggestions: [], ...overrides,
});

const transferOnlyPreview = (transferOperations) => createPreviewData({
  summary: { totalRows: 0, readyCount: 0, duplicateCount: 0, errorCount: 0 },
  validRows: [], duplicateRows: [], rejectedRows: [], transferOperations,
});

const assemblyOperation = (overrides = {}) => ({
  source: { sheetName: 'Rakit Paket', rowNumber: 2 },
  operationType: 'ASSEMBLE', fastApiStatus: 'valid', status: 'valid', reason: null,
  values: { tanggal: '2026-12-04', sku_paket: 'PAKET', jumlah_paket: 2 },
  rawValues: { sku_paket: 'PAKET', jumlah_paket: 2 },
  movements: [
    { tanggal: '2026-12-04', sku: 'KOMP-A', jenis: 'ASSEMBLE_OUT', qty: -4,
      catatan: 'Perakitan paket PAKET' },
    { tanggal: '2026-12-04', sku: 'KOMP-B', jenis: 'ASSEMBLE_OUT', qty: -6,
      catatan: 'Perakitan paket PAKET' },
    { tanggal: '2026-12-04', sku: 'PAKET', jenis: 'ASSEMBLE_IN', qty: 2,
      catatan: 'Hasil perakitan paket PAKET' },
  ],
  errors: [], warnings: [], suggestions: [], ...overrides,
});

const splitProducts = [
  { sku: 'INDUK', is_active: true, is_induk_pemecahan: true },
  { sku: 'HASIL', is_active: true, sku_induk: 'INDUK', faktor_ke_induk: 2 },
];
const assemblyProducts = [
  { sku: 'PAKET', is_active: true, is_bundle: true },
  { sku: 'KOMP-A', is_active: true }, { sku: 'KOMP-B', is_active: true },
];
const assemblyComponents = [
  { sku_paket: 'PAKET', sku_komponen: 'KOMP-A', komponen_aktif: true,
    qty_komponen_per_paket: 2 },
  { sku_paket: 'PAKET', sku_komponen: 'KOMP-B', komponen_aktif: true,
    qty_komponen_per_paket: 3 },
];

test('commit Pemecahan mencatat dua kaki dalam satu batch dan satu baris sumber', async (t) => {
  const previewData = transferOnlyPreview({ splitRows: [splitOperation()], assemblyRows: [] });
  const mocks = mockCommitDependencies(t, {
    previewData,
    products: [
      { sku: 'INDUK', is_active: true, is_induk_pemecahan: true },
      { sku: 'HASIL', is_active: true, sku_induk: 'INDUK', faktor_ke_induk: 2 },
    ],
    stocks: [{ sku: 'INDUK', stok: 20 }, { sku: 'HASIL', stok: 0 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id, importedBy: TEST_USER.username,
  });
  const payload = mocks.getInsertPayload();
  assert.equal(payload.totalRows, 1);
  assert.equal(payload.newRowCount, 1);
  assert.deepEqual(payload.validRows.map((row) => row.jenis), ['SPLIT_OUT', 'SPLIT_IN']);
  assert.deepEqual(payload.validRows.map((row) => row.refSuffix), ['SPLIT-2', 'SPLIT-2']);
  assert.equal(mocks.getInsertExecutor(), mocks.client);
  assert.equal(mocks.lockMock.mock.calls[0].arguments[1], mocks.client);
  assert.equal(result.insertedCount, 2);
  assert.equal(result.insertedSourceRows, 1);
  assert.equal(result.batch.barisBaru, 1);
});

test('commit Pemecahan menolak operasi bila stok berubah setelah preview', async (t) => {
  const previewData = transferOnlyPreview({ splitRows: [splitOperation()], assemblyRows: [] });
  const mocks = mockCommitDependencies(t, {
    previewData,
    products: [
      { sku: 'INDUK', is_active: true, is_induk_pemecahan: true },
      { sku: 'HASIL', is_active: true, sku_induk: 'INDUK', faktor_ke_induk: 2 },
    ],
    stocks: [{ sku: 'INDUK', stok: 3 }, { sku: 'HASIL', stok: 0 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id, importedBy: TEST_USER.username,
  });
  assert.equal(result.insertedCount, 0);
  assert.equal(result.batch.barisDitolak, 1);
  assert.equal(mocks.getInsertPayload().validRows.length, 0);
  assert.match(mocks.getInsertPayload().rejectedRows[0].reason, /tidak mencukupi/);
});

test('commit Rakit Paket menyimpan seluruh kaki sebagai satu operasi', async (t) => {
  const mocks = mockCommitDependencies(t, {
    previewData: transferOnlyPreview({ splitRows: [], assemblyRows: [assemblyOperation()] }),
    products: assemblyProducts, components: assemblyComponents,
    stocks: [{ sku: 'KOMP-A', stok: 10 }, { sku: 'KOMP-B', stok: 10 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id,
  });
  const payload = mocks.getInsertPayload();
  assert.equal(payload.totalRows, 1);
  assert.equal(payload.newRowCount, 1);
  assert.deepEqual(payload.validRows.map((row) => row.qty), [-4, -6, 2]);
  assert.deepEqual(payload.validRows.map((row) => row.refSuffix),
    ['ASSEMBLE-2', 'ASSEMBLE-2', 'ASSEMBLE-2']);
  assert.equal(result.insertedCount, 3);
});

test('commit tiga sheet memakai satu batch dan simulasi gabungan', async (t) => {
  const previewData = createPreviewData({
    validRows: [createValidRow({ sku: 'INDUK', qty: 50 })],
    transferOperations: { splitRows: [splitOperation()], assemblyRows: [assemblyOperation()] },
  });
  const mocks = mockCommitDependencies(t, {
    previewData,
    products: [...splitProducts, ...assemblyProducts], components: assemblyComponents,
    stocks: [{ sku: 'INDUK', stok: 0 }, { sku: 'KOMP-A', stok: 10 },
      { sku: 'KOMP-B', stok: 10 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id,
  });
  assert.equal(mocks.insertMock.mock.callCount(), 1);
  assert.equal(mocks.getInsertPayload().totalRows, 3);
  assert.equal(mocks.getInsertPayload().newRowCount, 3);
  assert.equal(mocks.getInsertPayload().validRows.length, 6);
  assert.equal(result.insertedCount, 6);
  assert.equal(result.batch.barisBaru, 3);
});

test('konfigurasi transfer berubah setelah preview: operasi ditolak utuh', async (t) => {
  const mocks = mockCommitDependencies(t, {
    previewData: transferOnlyPreview({ splitRows: [splitOperation()], assemblyRows: [] }),
    products: [splitProducts[0], { ...splitProducts[1], faktor_ke_induk: 3 }],
    stocks: [{ sku: 'INDUK', stok: 100 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id,
  });
  assert.equal(result.insertedCount, 0);
  assert.equal(mocks.getInsertPayload().validRows.length, 0);
  assert.match(mocks.getInsertPayload().rejectedRows[0].reason, /tidak sesuai/);
});

test('stok komponen kurang: Rakit Paket ditolak tanpa mutasi parsial', async (t) => {
  const mocks = mockCommitDependencies(t, {
    previewData: transferOnlyPreview({ splitRows: [], assemblyRows: [assemblyOperation()] }),
    products: assemblyProducts, components: assemblyComponents,
    stocks: [{ sku: 'KOMP-A', stok: 10 }, { sku: 'KOMP-B', stok: 5 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id,
  });
  assert.equal(result.insertedCount, 0);
  assert.equal(mocks.getInsertPayload().rejectedRows.length, 1);
  assert.match(mocks.getInsertPayload().rejectedRows[0].rawText, /Rakit Paket/);
});

test('operasi transfer identik yang muncul setelah preview dihitung sebagai duplikat', async (t) => {
  const stored = splitOperation().movements.map((row) => ({
    ...row, ref: 'IMPORT-10-SPLIT-2', sumber: row.catatan,
  }));
  mockCommitDependencies(t, {
    previewData: transferOnlyPreview({ splitRows: [splitOperation()], assemblyRows: [] }),
    products: splitProducts, existingMovements: stored, movementsByRef: stored,
    stocks: [{ sku: 'INDUK', stok: 100 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id,
  });
  assert.equal(result.insertedCount, 0);
  assert.equal(result.batch.barisDuplikat, 1);
  assert.equal(result.batch.barisDitolak, 0);
});

test('kecocokan sebagian kaki transfer dicatat sebagai conflict', async (t) => {
  const stored = [{ ...splitOperation().movements[0],
    ref: 'IMPORT-10-SPLIT-2', sumber: 'Pemecahan ke HASIL' }];
  const mocks = mockCommitDependencies(t, {
    previewData: transferOnlyPreview({ splitRows: [splitOperation()], assemblyRows: [] }),
    products: splitProducts, existingMovements: stored, movementsByRef: stored,
    stocks: [{ sku: 'INDUK', stok: 100 }],
  });
  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id,
  });
  assert.equal(result.insertedCount, 0);
  assert.equal(result.batch.barisDitolak, 1);
  assert.match(mocks.getInsertPayload().rejectedRows[0].reason, /Sebagian mutasi/);
});

test('preview transfer dengan bentuk JSONB rusak ditolak sebelum query bisnis', async (t) => {
  const mocks = mockCommitDependencies(t, {
    previewData: createPreviewData({ transferOperations: { splitRows: {}, assemblyRows: [] } }),
  });
  await assert.rejects(stockService.commitStockImport({
    previewId: PREVIEW_ID, requestedByUserId: TEST_USER.id,
  }), /Struktur operasi transfer/);
  assert.equal(mocks.lockMock.mock.callCount(), 0);
  assert.equal(mocks.insertMock.mock.callCount(), 0);
});

// ============================================================
// 1. Commit berhasil menggunakan preview tersimpan.
// ============================================================

test('melakukan commit menggunakan data preview dari repository', async (t) => {
  const previewData = createPreviewData();

  const mocks = mockCommitDependencies(t, {
    previewData,
  });

  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID,
    requestedByUserId: TEST_USER.id,
    importedBy: TEST_USER.username,
  });

  assert.deepEqual(mocks.getTransactionOptions(), {
    previewId: PREVIEW_ID,
    requestedByUserId: TEST_USER.id,
  });

  assert.equal(mocks.transactionMock.mock.callCount(), 1);

  // Memastikan produk diperiksa kembali.
  assert.deepEqual(
    mocks.productsMock.mock.calls[0].arguments[0],
    ['SKU-001']
  );

  assert.equal(
    mocks.productsMock.mock.calls[0].arguments[1],
    mocks.client
  );

  // Memastikan advisory lock menggunakan koneksi transaksi.
    assert.deepEqual(
    mocks.lockMock.mock.calls[0].arguments[0].map(
        ({ tanggal, sku }) => ({ tanggal, sku })
    ),
    previewData.validRows.map(
        ({ tanggal, sku }) => ({ tanggal, sku })
    )
    );

  assert.equal(
    mocks.lockMock.mock.calls[0].arguments[1],
    mocks.client
  );

  // Memastikan pemeriksaan duplikat memakai koneksi yang sama.
  assert.equal(
    mocks.duplicatesMock.mock.calls[0].arguments[1],
    mocks.client
  );

  // Memastikan data yang disimpan berasal dari preview repository.
 assert.deepEqual(mocks.getInsertPayload(), {
  fileName: 'stok-import.csv',
  totalRows: 1,
  validRows: [
    {
      rowNumber: 2,
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      jenis: 'RESTOCK_IN',
      qty: 10,
      catatan: null,
    },
  ],
  duplicateCount: 0,
  rejectedRows: [],
  importedBy: TEST_USER.username,
});
  assert.equal(mocks.getInsertExecutor(), mocks.client);

  assert.deepEqual(result, {
    batch: {
      batchId: 501,
      jenisImpor: 'stok',
      berkas: 'stok-import.csv',
      barisTotal: 1,
      barisBaru: 1,
      barisDuplikat: 0,
      barisDitolak: 0,
      status: 'berhasil',
      diimporOleh: TEST_USER.username,
      diimporPada: '2026-12-04T10:00:00.000Z',
    },
    insertedCount: 1,
    skippedDuplicateCount: 0,
    rejectedLoggedCount: 0,
  });
});

// ============================================================
// 2. Pengguna harus memiliki ID yang valid.
// ============================================================

test('menolak commit tanpa identitas pengguna yang valid', async (t) => {
  const mocks = mockCommitDependencies(t);

  await assert.rejects(
    stockService.commitStockImport({
      previewId: PREVIEW_ID,
      requestedByUserId: null,
      importedBy: TEST_USER.username,
    }),
    (error) => {
      assert.equal(error.name, 'AuthenticationError');
      assert.equal(error.statusCode, 401);
      return true;
    }
  );

  assert.equal(mocks.transactionMock.mock.callCount(), 0);
});

// ============================================================
// 3. Data preview harus divalidasi sebelum penyimpanan.
// ============================================================

test('menolak data preview yang tidak valid', async (t) => {
  const previewData = createPreviewData({
    validRows: [
      createValidRow({
        tanggal: '2026-02-30',
      }),
    ],
  });

  const mocks = mockCommitDependencies(t, {
    previewData,
  });

  await assert.rejects(
    stockService.commitStockImport({
      previewId: PREVIEW_ID,
      requestedByUserId: TEST_USER.id,
      importedBy: TEST_USER.username,
    }),
    /tanggal tidak valid/
  );

  assert.equal(mocks.productsMock.mock.callCount(), 0);
  assert.equal(mocks.lockMock.mock.callCount(), 0);
  assert.equal(mocks.insertMock.mock.callCount(), 0);
});

// ============================================================
// 4. Produk yang tidak ditemukan harus ditolak.
// ============================================================

test('menolak commit jika SKU produk tidak ditemukan', async (t) => {
  const mocks = mockCommitDependencies(t, {
    products: [],
  });

  await assert.rejects(
    stockService.commitStockImport({
      previewId: PREVIEW_ID,
      requestedByUserId: TEST_USER.id,
      importedBy: TEST_USER.username,
    }),
    (error) => {
      assert.equal(error.name, 'NotFoundError');
      assert.equal(error.statusCode, 404);
      assert.match(error.message, /SKU-001/);
      return true;
    }
  );

  assert.equal(mocks.productsMock.mock.callCount(), 1);
  assert.equal(mocks.lockMock.mock.callCount(), 0);
  assert.equal(mocks.insertMock.mock.callCount(), 0);
});

// ============================================================
// 5. Produk nonaktif tidak boleh diimport.
// ============================================================

test('menolak commit jika produk sudah nonaktif', async (t) => {
  const mocks = mockCommitDependencies(t, {
    products: [
      {
        ...activeProduct,
        is_active: false,
      },
    ],
  });

  await assert.rejects(
    stockService.commitStockImport({
      previewId: PREVIEW_ID,
      requestedByUserId: TEST_USER.id,
      importedBy: TEST_USER.username,
    }),
    (error) => {
      assert.equal(error.name, 'InvariantError');
      assert.equal(error.statusCode, 400);
      assert.match(error.message, /sudah nonaktif/);
      return true;
    }
  );

  assert.equal(mocks.productsMock.mock.callCount(), 1);
  assert.equal(mocks.lockMock.mock.callCount(), 0);
  assert.equal(mocks.insertMock.mock.callCount(), 0);
});

// ============================================================
// 6. Perubahan database setelah preview harus dideteksi.
// ============================================================

test('mendeteksi duplikat baru yang muncul setelah preview dibuat', async (t) => {
  const previewData = createPreviewData({
    summary: {
      totalRows: 3,
      readyCount: 2,
      duplicateCount: 1,
      errorCount: 0,
    },
    validRows: [
      createValidRow({
        rowNumber: 2,
        qty: 10,
      }),
      createValidRow({
        rowNumber: 3,
        qty: 3,
        catatan: 'Penerimaan tambahan',
      }),
    ],
    duplicateRows: [
      {
        rowNumber: 4,
        rawText: 'baris duplikat saat preview',
        reason: 'Mutasi identik sudah tercatat di database',
      },
    ],
  });

  const mocks = mockCommitDependencies(t, {
    previewData,
    existingMovements: [
      createExistingMovement(),
    ],
  });

  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID,
    requestedByUserId: TEST_USER.id,
    importedBy: TEST_USER.username,
  });

  const insertPayload = mocks.getInsertPayload();

  // Baris qty 10 sudah ada di database.
  // Hanya baris qty 3 yang disimpan.
  assert.equal(insertPayload.validRows.length, 1);
  assert.equal(insertPayload.validRows[0].rowNumber, 3);
  assert.equal(insertPayload.validRows[0].qty, 3);

  // Satu duplikat dari preview + satu duplikat baru.
  assert.equal(insertPayload.duplicateCount, 2);

  assert.equal(insertPayload.totalRows, 3);

  assert.equal(result.insertedCount, 1);
  assert.equal(result.skippedDuplicateCount, 1);
  assert.equal(result.batch.barisDuplikat, 2);
  assert.equal(result.batch.status, 'sebagian');
});

// ============================================================
// 7. Semua baris valid ternyata sudah tercatat.
// ============================================================

test('menolak commit jika seluruh baris valid sudah menjadi duplikat', async (t) => {
  const previewData = createPreviewData();

  const mocks = mockCommitDependencies(t, {
    previewData,
    existingMovements: [
      createExistingMovement(),
    ],
  });

  await assert.rejects(
    stockService.commitStockImport({
      previewId: PREVIEW_ID,
      requestedByUserId: TEST_USER.id,
      importedBy: TEST_USER.username,
    }),
    /Semua baris valid sudah tercatat sebelumnya/
  );

  assert.equal(mocks.lockMock.mock.callCount(), 1);
  assert.equal(mocks.duplicatesMock.mock.callCount(), 1);

  // Tidak boleh membuat batch baru.
  assert.equal(mocks.insertMock.mock.callCount(), 0);
});

// ============================================================
// 8. Preview yang hanya memiliki rejectedRows tetap dapat dicatat.
// ============================================================

test('mencatat batch ketika seluruh baris preview ditolak', async (t) => {
  const previewData = createPreviewData({
    summary: {
      totalRows: 1,
      readyCount: 0,
      duplicateCount: 0,
      errorCount: 1,
    },
    validRows: [],
    rejectedRows: [
      {
        rowNumber: 2,
        rawText: '2026-12-04 | SKU-001 | restok | abc',
        reason: 'qty tidak valid',
      },
    ],
  });

  const mocks = mockCommitDependencies(t, {
    previewData,
    products: [],
  });

  const result = await stockService.commitStockImport({
    previewId: PREVIEW_ID,
    requestedByUserId: TEST_USER.id,
    importedBy: TEST_USER.username,
  });

  const insertPayload = mocks.getInsertPayload();

  assert.equal(mocks.productsMock.mock.callCount(), 0);
  assert.equal(mocks.lockMock.mock.callCount(), 1);

  assert.deepEqual(insertPayload.validRows, []);
  assert.equal(insertPayload.totalRows, 1);
  assert.equal(insertPayload.rejectedRows.length, 1);

  assert.equal(result.insertedCount, 0);
  assert.equal(result.rejectedLoggedCount, 1);
  assert.equal(result.batch.status, 'gagal');
});

// ============================================================
// 9. Username pemilik preview menjadi fallback importedBy.
// ============================================================

test('menggunakan username pemilik preview jika importedBy kosong', async (t) => {
  const mocks = mockCommitDependencies(t, {
    previewOverrides: {
      requested_by_username: 'preview-owner',
    },
  });

  await stockService.commitStockImport({
    previewId: PREVIEW_ID,
    requestedByUserId: TEST_USER.id,
    importedBy: null,
  });

  assert.equal(
    mocks.getInsertPayload().importedBy,
    'preview-owner'
  );
});
