
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  validateStockImportCommitPayload,
} = require('../src/validators/stockValidator');

const {
  validateStockImportPreviewData,
} = require('../src/validators/stockImportPreviewValidator');

const PREVIEW_ID = 'a6e8c90e-6a0a-4c22-8de7-7dcb1f20c001';

const createPreviewData = (overrides = {}) => ({
  fileName: 'stok-import.csv',
  summary: {
    totalRows: 1,
    readyCount: 1,
    duplicateCount: 0,
    errorCount: 0,
  },
  validRows: [
    {
      rowNumber: 2,
      tanggal: '2026-12-04',
      sku: 'SKU-001',
      jenis: 'RESTOCK_IN',
      qty: 10,
      catatan: 'Penambahan stok',
    },
  ],
  duplicateRows: [],
  rejectedRows: [],
  ...overrides,
});

// ============================================================
// 1. Payload commit hanya menerima previewId.
// ============================================================

test('menerima payload commit dengan previewId UUID v4 yang valid', () => {
  const result = validateStockImportCommitPayload({
    previewId: PREVIEW_ID,
  });

  assert.deepEqual(result, {
    previewId: PREVIEW_ID,
  });
});

// ============================================================
// 2. previewId dengan whitespace dinormalisasi.
// ============================================================

test('menghapus whitespace pada previewId', () => {
  const result = validateStockImportCommitPayload({
    previewId: `  ${PREVIEW_ID}  `,
  });

  assert.equal(result.previewId, PREVIEW_ID);
});

// ============================================================
// 3. Browser tidak boleh mengirim data hasil preview.
// ============================================================

test('menolak payload commit yang menyertakan validRows', () => {
  assert.throws(
    () =>
      validateStockImportCommitPayload({
        previewId: PREVIEW_ID,
        validRows: [
          {
            sku: 'SKU-001',
            qty: 10,
          },
        ],
      }),
    /hanya boleh berisi previewId/
  );
});

test('menolak payload commit yang menyertakan duplicateCount', () => {
  assert.throws(
    () =>
      validateStockImportCommitPayload({
        previewId: PREVIEW_ID,
        duplicateCount: 10,
      }),
    /hanya boleh berisi previewId/
  );
});

// ============================================================
// 4. Payload commit harus memiliki UUID yang valid.
// ============================================================

test('menolak previewId yang tidak valid', () => {
  const invalidIds = [
    '',
    '123456',
    'not-a-uuid',

    // UUID versi 1, bukan UUID v4.
    'a6e8c90e-6a0a-1c22-8de7-7dcb1f20c002',

    // Variant UUID tidak valid.
    'a6e8c90e-6a0a-4c22-7de7-7dcb1f20c002',

    null,
    undefined,
  ];

  invalidIds.forEach((previewId) => {
    assert.throws(
      () =>
        validateStockImportCommitPayload({
          previewId,
        }),
      /previewId harus berupa UUID yang valid/
    );
  });
});

test('menerima UUID v4 yang formatnya valid meskipun belum diketahui database', () => {
  const unknownPreviewId =
    'a6e8c90e-6a0a-4c22-8de7-7dcb1f20c002';

  const result = validateStockImportCommitPayload({
    previewId: unknownPreviewId,
  });

  assert.equal(result.previewId, unknownPreviewId);
});

test('menolak payload commit yang bukan objek JSON', () => {
  const invalidPayloads = [
    null,
    [],
    'previewId',
    123,
  ];

  invalidPayloads.forEach((payload) => {
    assert.throws(
      () => validateStockImportCommitPayload(payload),
      /Payload harus berupa objek JSON/
    );
  });
});

// ============================================================
// 5. Preview tersimpan membaca duplicateCount dari summary.
// ============================================================

test('memvalidasi preview tersimpan dan membaca duplicateCount dari summary', () => {
  const previewData = createPreviewData({
    summary: {
      totalRows: 3,
      readyCount: 1,
      duplicateCount: 2,
      errorCount: 0,
    },
  });

  const result = validateStockImportPreviewData(previewData);

  assert.deepEqual(result, {
    fileName: 'stok-import.csv',
    duplicateCount: 2,
    validRows: [
      {
        rowNumber: 2,
        tanggal: '2026-12-04',
        sku: 'SKU-001',
        jenis: 'RESTOCK_IN',
        qty: 10,
        catatan: 'Penambahan stok',
      },
    ],
    rejectedRows: [],
  });
});

// ============================================================
// 6. Preview yang seluruh barisnya ditolak tetap dapat diproses.
// ============================================================

test('menerima preview yang seluruh barisnya ditolak', () => {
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

  const result = validateStockImportPreviewData(previewData);

  assert.equal(result.fileName, 'stok-import.csv');
  assert.equal(result.duplicateCount, 0);
  assert.deepEqual(result.validRows, []);

  assert.deepEqual(result.rejectedRows, [
    {
      rowNumber: 2,
      rawText: '2026-12-04 | SKU-001 | restok | abc',
      reason: 'qty tidak valid',
    },
  ]);
});

// ============================================================
// 7. Data preview harus tetap memenuhi validasi bisnis dasar.
// ============================================================

test('menolak tanggal yang tidak valid pada preview tersimpan', () => {
  const previewData = createPreviewData({
    validRows: [
      {
        rowNumber: 2,
        tanggal: '2026-02-30',
        sku: 'SKU-001',
        jenis: 'RESTOCK_IN',
        qty: 10,
      },
    ],
  });

  assert.throws(
    () => validateStockImportPreviewData(previewData),
    /tanggal tidak valid/
  );
});

test('menolak SKU yang tidak valid pada preview tersimpan', () => {
  const previewData = createPreviewData({
    validRows: [
      {
        rowNumber: 2,
        tanggal: '2026-12-04',
        sku: '',
        jenis: 'RESTOCK_IN',
        qty: 10,
      },
    ],
  });

  assert.throws(
    () => validateStockImportPreviewData(previewData),
    /sku wajib diisi/
  );
});

test('menolak jenis mutasi yang tidak dikenal', () => {
  const previewData = createPreviewData({
    validRows: [
      {
        rowNumber: 2,
        tanggal: '2026-12-04',
        sku: 'SKU-001',
        jenis: 'JENIS_TIDAK_VALID',
        qty: 10,
      },
    ],
  });

  assert.throws(
    () => validateStockImportPreviewData(previewData),
    /jenis tidak valid/
  );
});

test('menolak qty positif untuk DAMAGED_OUT', () => {
  const previewData = createPreviewData({
    validRows: [
      {
        rowNumber: 2,
        tanggal: '2026-12-04',
        sku: 'SKU-001',
        jenis: 'DAMAGED_OUT',
        qty: 10,
      },
    ],
  });

  assert.throws(
    () => validateStockImportPreviewData(previewData),
    /DAMAGED_OUT harus bernilai negatif/
  );
});

// ============================================================
// 8. Menolak preview tanpa baris yang dapat diproses.
// ============================================================

test('menolak preview yang tidak memiliki validRows, rejectedRows, atau duplikat', () => {
  const previewData = createPreviewData({
    summary: {
      totalRows: 0,
      readyCount: 0,
      duplicateCount: 0,
      errorCount: 0,
    },
    validRows: [],
    duplicateRows: [],
    rejectedRows: [],
  });

  assert.throws(
    () => validateStockImportPreviewData(previewData),
    /Tidak ada baris data import/
  );
});
