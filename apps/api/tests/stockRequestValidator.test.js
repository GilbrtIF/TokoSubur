const test = require('node:test');
const assert = require('node:assert/strict');

const {
  validateStockQuery,
  validateStockMovementsRequest,
  validateSkuParam,
  validateBatchMovementsPayload,
  validateOpnameSheetQuery,
  validateOpnameHistoryQuery,
  validateOpnamePayload,
} = require('../src/validators/stockValidator');

// ============================================================
// STOCK QUERY
// ============================================================

test('stock query menggunakan nilai default', () => {
  assert.deepEqual(validateStockQuery(), {
    isSellable: null,
    status: 'all',
    search: null,
    limit: 50,
    offset: 0,
  });
});

test('stock query menormalisasi filter dan pagination', () => {
  assert.deepEqual(
    validateStockQuery({
      isSellable: 'false',
      status: ' KRITIS ',
      search: '  pupuk  ',
      limit: '25',
      offset: '10',
    }),
    {
      isSellable: false,
      status: 'kritis',
      search: 'pupuk',
      limit: 25,
      offset: 10,
    }
  );
});

test('stock query menolak filter dan pagination tidak valid', () => {
  const invalidQueries = [
    [{ isSellable: 'yes' }, /isSellable/],
    [{ status: 'unknown' }, /status/],
    [{ limit: '0' }, /limit/],
    [{ limit: '201' }, /limit/],
    [{ offset: '-1' }, /offset/],
    [{ search: ['pupuk'] }, /search/],
  ];

  invalidQueries.forEach(([query, expectedError]) => {
    assert.throws(
      () => validateStockQuery(query),
      expectedError
    );
  });
});

// ============================================================
// STOCK SKU AND MOVEMENT QUERY
// ============================================================

test('SKU divalidasi dan whitespace dinormalisasi', () => {
  assert.equal(validateSkuParam(' SKU-001 '), 'SKU-001');
});

test('SKU kosong atau terlalu panjang ditolak', () => {
  assert.throws(() => validateSkuParam(''), /sku wajib diisi/);

  assert.throws(
    () => validateSkuParam('A'.repeat(31)),
    /maksimal 30 karakter/
  );
});

test('stock movements menggunakan pagination default', () => {
  assert.deepEqual(
    validateStockMovementsRequest({ sku: ' SKU-001 ' }),
    {
      sku: 'SKU-001',
      limit: 50,
      offset: 0,
    }
  );
});

test('stock movements menolak SKU dan pagination tidak valid', () => {
  assert.throws(
    () => validateStockMovementsRequest({ sku: '' }),
    /sku wajib diisi/
  );

  assert.throws(
    () => validateStockMovementsRequest(
      { sku: 'SKU-001' },
      { limit: '201' }
    ),
    /limit/
  );
});

// ============================================================
// BATCH STOCK MOVEMENTS
// ============================================================

test('batch movements menormalisasi jenis mutasi', () => {
  const result = validateBatchMovementsPayload({
    tanggal: '2026-12-10',
    items: [
      {
        sku: ' SKU-001 ',
        jenis: ' Restok ',
        qty: '5',
        catatan: ' Penambahan stok ',
        ref: ' REF-001 ',
      },
    ],
  });

  assert.deepEqual(result, {
    tanggal: '2026-12-10',
    items: [
      {
        sku: 'SKU-001',
        jenis: 'RESTOCK_IN',
        qty: 5,
        repackItems: [],
        catatan: 'Penambahan stok',
        ref: 'REF-001',
      },
    ],
  });
});

test('batch movements mendukung repack items', () => {
  const result = validateBatchMovementsPayload({
    tanggal: '2026-12-10',
    items: [
      {
        sku: 'SKU-INDUK',
        jenis: 'repack',
        repackItems: [
          {
            skuKemasan: 'SKU-KEMASAN',
            qtyKemasan: 2,
          },
        ],
      },
    ],
  });

  assert.deepEqual(result.items[0], {
    sku: 'SKU-INDUK',
    jenis: 'SPLIT',
    qty: null,
    repackItems: [
      {
        skuKemasan: 'SKU-KEMASAN',
        qtyKemasan: 2,
      },
    ],
    catatan: null,
    ref: null,
  });
});

test('batch movements menolak jenis mutasi dan kuantitas tidak valid', () => {
  assert.throws(
    () => validateBatchMovementsPayload({
      tanggal: '2026-12-10',
      items: [
        { sku: 'SKU-001', jenis: 'UNKNOWN', qty: 5 },
      ],
    }),
    /jenis tidak valid/
  );

  assert.throws(
    () => validateBatchMovementsPayload({
      tanggal: '2026-12-10',
      items: [
        { sku: 'SKU-001', jenis: 'restok', qty: 0 },
      ],
    }),
    /lebih dari 0/
  );
});

test('batch movements membatasi jumlah baris', () => {
  assert.throws(
    () => validateBatchMovementsPayload({
      tanggal: '2026-12-10',
      items: Array.from({ length: 101 }, () => ({
        sku: 'SKU-001',
        jenis: 'restok',
        qty: 1,
      })),
    }),
    /Maksimal 100/
  );
});

// ============================================================
// STOCK OPNAME QUERY
// ============================================================

test('opname sheet menggunakan level default sku', () => {
  assert.deepEqual(validateOpnameSheetQuery(), {
    level: 'sku',
    search: null,
  });
});

test('opname sheet menormalisasi level dan search', () => {
  assert.deepEqual(
    validateOpnameSheetQuery({
      level: ' INDUK ',
      search: ' pupuk ',
    }),
    {
      level: 'induk',
      search: 'pupuk',
    }
  );
});

test('opname sheet menolak level tidak valid', () => {
  assert.throws(
    () => validateOpnameSheetQuery({ level: 'invalid' }),
    /level harus bernilai sku atau induk/
  );
});

// ============================================================
// STOCK OPNAME HISTORY
// ============================================================

test('opname history menggunakan nilai default', () => {
  assert.deepEqual(validateOpnameHistoryQuery(), {
    sku: null,
    tanggal: null,
    limit: 50,
    offset: 0,
  });
});

test('opname history menerima filter SKU dan tanggal', () => {
  assert.deepEqual(
    validateOpnameHistoryQuery({
      sku: ' SKU-001 ',
      tanggal: '2026-12-10',
      limit: '20',
      offset: '5',
    }),
    {
      sku: 'SKU-001',
      tanggal: '2026-12-10',
      limit: 20,
      offset: 5,
    }
  );
});

test('opname history menolak tanggal tidak valid', () => {
  assert.throws(
    () => validateOpnameHistoryQuery({
      tanggal: '2026-02-30',
    }),
    /tanggal tidak valid/
  );
});

// ============================================================
// STOCK OPNAME PAYLOAD
// ============================================================

test('opname payload menerima stok fisik nol', () => {
  const result = validateOpnamePayload({
    tanggal: '2026-12-10',
    items: [
      {
        sku: ' SKU-001 ',
        stokFisik: 0,
        alasanSelisih: 'Rusak',
        catatan: ' Barang rusak ',
      },
    ],
  });

  assert.deepEqual(result, {
    tanggal: '2026-12-10',
    level: 'sku',
    items: [
      {
        sku: 'SKU-001',
        stokFisik: 0,
        alasanSelisih: 'Rusak',
        catatan: 'Barang rusak',
      },
    ],
  });
});

test('opname payload menerima alasan kosong sebagai null', () => {
  const result = validateOpnamePayload({
    tanggal: '2026-12-10',
    level: 'induk',
    items: [
      {
        sku: 'SKU-001',
        stokFisik: 10,
        alasanSelisih: '',
      },
    ],
  });

  assert.equal(result.level, 'induk');
  assert.equal(result.items[0].alasanSelisih, null);
});

test('opname payload menolak SKU duplikat', () => {
  assert.throws(
    () => validateOpnamePayload({
      tanggal: '2026-12-10',
      items: [
        { sku: 'SKU-001', stokFisik: 10 },
        { sku: 'SKU-001', stokFisik: 12 },
      ],
    }),
    /Duplikat SKU/
  );
});

test('opname payload menolak stok fisik negatif', () => {
  assert.throws(
    () => validateOpnamePayload({
      tanggal: '2026-12-10',
      items: [
        { sku: 'SKU-001', stokFisik: -1 },
      ],
    }),
    /minimal 0/
  );
});

test('opname payload menolak alasan selisih tidak dikenal', () => {
  assert.throws(
    () => validateOpnamePayload({
      tanggal: '2026-12-10',
      items: [
        {
          sku: 'SKU-001',
          stokFisik: 10,
          alasanSelisih: 'Alasan tidak dikenal',
        },
      ],
    }),
    /alasanSelisih harus salah satu dari/
  );
});