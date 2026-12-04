
const test = require('node:test');
const assert = require('node:assert/strict');

const stockService = require('../src/services/stockService');
const stockRepository = require('../src/repositories/stockRepository');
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
const mockPreviewDependencies = (
  t,
  processed,
  {
    products = [],
    aliases = [],
    existingMovements = [],
    findProductsBySkus,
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
