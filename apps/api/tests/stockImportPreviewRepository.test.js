
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const stockRepository = require('../src/repositories/stockRepository');

const PREVIEW_ID = 'a6e8c90e-6a0a-4c22-8de7-7dcb1f20c001';
const USER_ID = 1;

const createPreview = (overrides = {}) => ({
  preview_id: PREVIEW_ID,
  requested_by_user_id: USER_ID,
  requested_by_username: 'test-owner',
  nama_berkas: 'stok-import.csv',
  preview_data: {
    fileName: 'stok-import.csv',
    validRows: [],
    rejectedRows: [],
  },
  created_at: new Date('2026-12-04T10:00:00Z'),
  expires_at: new Date('2026-12-04T10:15:00Z'),
  consumed_at: null,
  is_expired: false,
  ...overrides,
});

/**
 * Membuat mock koneksi PostgreSQL.
 *
 * Mock ini menguji alur transaksi repository,
 * tanpa menjalankan query ke database sungguhan.
 */
const createMockClient = ({
  previewRows = [createPreview()],
  consumedRows = [{ preview_id: PREVIEW_ID }],
} = {}) => {
  const calls = [];
  let released = false;

  const client = {
    query: async (sql, params = []) => {
      const normalizedSql = sql.replace(/\s+/g, ' ').trim();

      calls.push({
        sql: normalizedSql,
        params,
      });

      if (normalizedSql === 'BEGIN') {
        return { rows: [] };
      }

      if (normalizedSql.startsWith('SELECT')) {
        return { rows: previewRows };
      }

      if (
        normalizedSql.startsWith(
          'UPDATE stock_import_previews'
        )
      ) {
        return { rows: consumedRows };
      }

      if (
        normalizedSql === 'COMMIT' ||
        normalizedSql === 'ROLLBACK'
      ) {
        return { rows: [] };
      }

      // Query dari callback transaksi.
      return { rows: [] };
    },

    release: () => {
      released = true;
    },
  };

  return {
    client,
    calls,
    isReleased: () => released,
  };
};

// ============================================================
// 1. Commit berhasil dan preview ditandai terpakai.
// ============================================================

test('mengunci preview dan menyelesaikan transaksi dengan COMMIT', async (t) => {
  const mock = createMockClient();

  const connectMock = t.mock.method(
    db,
    'connect',
    async () => mock.client
  );

  const result = await stockRepository.withStockImportPreviewTransaction(
    {
      previewId: PREVIEW_ID,
      requestedByUserId: USER_ID,
    },
    async (preview, client) => {
      assert.equal(preview.preview_id, PREVIEW_ID);
      assert.equal(preview.requested_by_user_id, USER_ID);

      await client.query(
        'INSERT INTO import_batches (jenis_impor) VALUES ($1)',
        ['stok']
      );

      return {
        success: true,
        batchId: 100,
      };
    }
  );

  assert.deepEqual(result, {
    success: true,
    batchId: 100,
  });

  assert.equal(connectMock.mock.callCount(), 1);

  const sqlStatements = mock.calls.map((call) => call.sql);

  assert.equal(sqlStatements[0], 'BEGIN');

  assert.match(sqlStatements[1], /FOR UPDATE/);
  assert.match(sqlStatements[1], /requested_by_user_id = \$2/);

  assert.ok(
    sqlStatements.some((sql) =>
      sql.startsWith('UPDATE stock_import_previews')
    )
  );

  assert.equal(
    sqlStatements[sqlStatements.length - 1],
    'COMMIT'
  );

  assert.equal(mock.isReleased(), true);
});

// ============================================================
// 2. Preview tidak ditemukan atau bukan milik pengguna.
// ============================================================

test('menolak preview yang tidak ditemukan untuk pemilik tersebut', async (t) => {
  const mock = createMockClient({
    previewRows: [],
  });

  t.mock.method(
    db,
    'connect',
    async () => mock.client
  );

  let callbackExecuted = false;

  await assert.rejects(
    stockRepository.withStockImportPreviewTransaction(
      {
        previewId: PREVIEW_ID,
        requestedByUserId: USER_ID,
      },
      async () => {
        callbackExecuted = true;
      }
    ),
    (error) => {
      assert.equal(error.name, 'NotFoundError');
      assert.equal(error.statusCode, 404);
      return true;
    }
  );

  const sqlStatements = mock.calls.map((call) => call.sql);

  assert.ok(sqlStatements.includes('ROLLBACK'));
  assert.ok(!sqlStatements.includes('COMMIT'));
  assert.equal(callbackExecuted, false);
  assert.equal(mock.isReleased(), true);
});

// ============================================================
// 3. Preview yang kedaluwarsa harus ditolak.
// ============================================================

test('menolak preview yang sudah kedaluwarsa', async (t) => {
  const mock = createMockClient({
    previewRows: [
      createPreview({
        is_expired: true,
      }),
    ],
  });

  t.mock.method(
    db,
    'connect',
    async () => mock.client
  );

  let callbackExecuted = false;

  await assert.rejects(
    stockRepository.withStockImportPreviewTransaction(
      {
        previewId: PREVIEW_ID,
        requestedByUserId: USER_ID,
      },
      async () => {
        callbackExecuted = true;
      }
    ),
    (error) => {
      assert.equal(error.statusCode, 410);
      assert.match(error.message, /kedaluwarsa/i);
      return true;
    }
  );

  const sqlStatements = mock.calls.map((call) => call.sql);

  assert.ok(sqlStatements.includes('ROLLBACK'));
  assert.ok(!sqlStatements.includes('COMMIT'));
  assert.equal(callbackExecuted, false);
  assert.equal(mock.isReleased(), true);
});

// ============================================================
// 4. Preview yang sudah digunakan tidak boleh digunakan ulang.
// ============================================================

test('menolak preview yang sudah digunakan', async (t) => {
  const mock = createMockClient({
    previewRows: [
      createPreview({
        consumed_at: new Date('2026-12-04T10:05:00Z'),
      }),
    ],
  });

  t.mock.method(
    db,
    'connect',
    async () => mock.client
  );

  let callbackExecuted = false;

  await assert.rejects(
    stockRepository.withStockImportPreviewTransaction(
      {
        previewId: PREVIEW_ID,
        requestedByUserId: USER_ID,
      },
      async () => {
        callbackExecuted = true;
      }
    ),
    (error) => {
      assert.equal(error.statusCode, 409);
      assert.match(error.message, /sudah digunakan/i);
      return true;
    }
  );

  const sqlStatements = mock.calls.map((call) => call.sql);

  assert.ok(sqlStatements.includes('ROLLBACK'));
  assert.ok(!sqlStatements.includes('COMMIT'));
  assert.equal(callbackExecuted, false);
  assert.equal(mock.isReleased(), true);
});

// ============================================================
// 5. Kegagalan callback harus menyebabkan ROLLBACK.
// ============================================================

test('melakukan rollback ketika proses penyimpanan gagal', async (t) => {
  const mock = createMockClient();

  t.mock.method(
    db,
    'connect',
    async () => mock.client
  );

  await assert.rejects(
    stockRepository.withStockImportPreviewTransaction(
      {
        previewId: PREVIEW_ID,
        requestedByUserId: USER_ID,
      },
      async () => {
        throw new Error('Simulasi kegagalan penyimpanan stok');
      }
    ),
    /Simulasi kegagalan penyimpanan stok/
  );

  const sqlStatements = mock.calls.map((call) => call.sql);

  assert.ok(sqlStatements.includes('BEGIN'));
  assert.ok(sqlStatements.includes('ROLLBACK'));
  assert.ok(!sqlStatements.includes('COMMIT'));

  // Preview tidak boleh ditandai terpakai
  // jika callback mengalami kegagalan.
  assert.ok(
    !sqlStatements.some((sql) =>
      sql.startsWith('UPDATE stock_import_previews')
    )
  );

  assert.equal(mock.isReleased(), true);
});

// ============================================================
// 6. Jika preview kedaluwarsa sebelum penandaan consumed,
//    seluruh transaksi harus dibatalkan.
// ============================================================

test('melakukan rollback ketika preview kedaluwarsa saat commit', async (t) => {
  const mock = createMockClient({
    consumedRows: [],
  });

  t.mock.method(
    db,
    'connect',
    async () => mock.client
  );

  let callbackExecuted = false;

  await assert.rejects(
    stockRepository.withStockImportPreviewTransaction(
      {
        previewId: PREVIEW_ID,
        requestedByUserId: USER_ID,
      },
      async () => {
        callbackExecuted = true;

        return {
          insertedCount: 1,
        };
      }
    ),
    (error) => {
      assert.equal(error.statusCode, 410);
      assert.match(error.message, /kedaluwarsa/i);
      return true;
    }
  );

  const sqlStatements = mock.calls.map((call) => call.sql);

  assert.equal(callbackExecuted, true);
  assert.ok(
    sqlStatements.some((sql) =>
      sql.startsWith('UPDATE stock_import_previews')
    )
  );
  assert.ok(sqlStatements.includes('ROLLBACK'));
  assert.ok(!sqlStatements.includes('COMMIT'));

  assert.equal(mock.isReleased(), true);
});
