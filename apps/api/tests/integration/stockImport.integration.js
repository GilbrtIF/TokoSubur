
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const db = require('../../src/config/db');
const { databaseUrl } = require('../../src/config/env');
const stockService = require('../../src/services/stockService');
const stockRepository = require('../../src/repositories/stockRepository');

const EXPECTED_DATABASE = 'tokosubur';

const OWNER = {
  id: 2,
  username: 'fauzi',
};

const OTHER_USER = {
  id: 3,
  username: 'istri',
};

const RUN_ID = crypto.randomUUID()
  .replaceAll('-', '')
  .slice(0, 10)
  .toUpperCase();

const TEST_SKU = `IT-${RUN_ID}`;
const FILE_PREFIX = `it-stock-${RUN_ID}`;

let databaseVerified = false;

const makeFileName = (suffix) => `${FILE_PREFIX}-${suffix}.csv`;

/**
 * Membuat payload preview dengan struktur yang sama
 * seperti hasil previewStockImport().
 */
const createPreviewData = ({
  fileName,
  qty = 10,
  tanggal = '2026-12-04',
  rejectedRows = [],
}) => ({
  fileName,

  summary: {
    totalRows: 1 + rejectedRows.length,
    readyCount: 1,
    duplicateCount: 0,
    errorCount: rejectedRows.length,
  },

  validRows: [
    {
      rowNumber: 2,
      tanggal,
      sku: TEST_SKU,
      jenis: 'RESTOCK_IN',
      qty,
      catatan: null,
    },
  ],

  duplicateRows: [],
  rejectedRows,
});

/**
 * Menyimpan preview langsung melalui repository asli.
 * Tidak menggunakan mock.
 */
const savePreview = async ({
  suffix,
  qty = 10,
  tanggal = '2026-12-04',
  rejectedRows = [],
}) => {
  const fileName = makeFileName(suffix);
  const previewId = crypto.randomUUID();

  const previewData = createPreviewData({
    fileName,
    qty,
    tanggal,
    rejectedRows,
  });

  await stockRepository.saveStockImportPreview({
    previewId,
    requestedByUserId: OWNER.id,
    requestedByUsername: OWNER.username,
    fileName,
    previewData,
    expiresInMinutes: 15,
  });

  return {
    previewId,
    fileName,
    previewData,
  };
};

const commitPreview = (previewId, user = OWNER) => stockService.commitStockImport({
    previewId,
    requestedByUserId: user.id,
    importedBy: user.username,
  });

/**
 * Pastikan integration test hanya bisa berjalan
 * pada database lokal khusus pengujian.
 */
test.before(async () => {
  let configuredUrl;

  try {
    configuredUrl = new URL(databaseUrl);
  } catch (error) {
    throw new Error(
      `DATABASE_URL tidak valid untuk integration test: ${error.name}`,
      { cause: error }
    );
  }

  const configuredHost = configuredUrl.hostname.toLowerCase();
  const configuredDatabase = decodeURIComponent(
    configuredUrl.pathname.replace(/^\/+/, '')
  );

  const allowedLocalHosts = new Set([
    'localhost',
    '127.0.0.1',
    '::1',
  ]);

  if (
    !allowedLocalHosts.has(configuredHost) ||
    configuredDatabase !== EXPECTED_DATABASE
  ) {
    throw new Error(
      `Integration test dibatalkan. Koneksi harus menuju PostgreSQL lokal ${EXPECTED_DATABASE}. ` +
      `Host aktif: ${configuredHost}; database aktif: ${configuredDatabase || '(kosong)'}`
    );
  }

  const { rows } = await db.query(
    `
      SELECT
        current_database() AS database_name,
        inet_server_addr()::text AS server_address
    `
  );

  const databaseName = rows[0].database_name;
  const serverAddress = rows[0].server_address
    ? rows[0].server_address.split('/')[0]
    : null;

  const isLoopbackAddress = (
    serverAddress === '::1' ||
    serverAddress === '127.0.0.1' ||
    (serverAddress !== null && serverAddress.startsWith('::ffff:127.'))
  );

  if (databaseName !== EXPECTED_DATABASE || !isLoopbackAddress) {
    throw new Error(
      `Integration test dibatalkan. Database aktif: ${databaseName}; ` +
      `server address: ${serverAddress || '(tidak tersedia)'}. ` +
      `Dibutuhkan PostgreSQL lokal ${EXPECTED_DATABASE}.`
    );
  }

  databaseVerified = true;

  const { rows: users } = await db.query(
    `
      SELECT id, username, role
      FROM users
      WHERE id = $1
        AND username = $2
        AND role = 'owner'
    `,
    [OWNER.id, OWNER.username]
  );

  if (users.length !== 1) {
    throw new Error(
      'User fixture owner tidak ditemukan pada database pengujian'
    );
  }

  const { rows: otherUsers } = await db.query(
    `
      SELECT id, username
      FROM users
      WHERE id = $1
        AND username = $2
    `,
    [OTHER_USER.id, OTHER_USER.username]
  );

  if (otherUsers.length !== 1) {
    throw new Error(
      'User fixture kedua tidak ditemukan pada database pengujian'
    );
  }

  await db.query(
    `
      INSERT INTO products (
        sku,
        nama,
        is_sellable,
        is_bundle,
        satuan_stok,
        is_induk_pemecahan
      )
      VALUES ($1, $2, TRUE, FALSE, 'unit', FALSE)
    `,
    [TEST_SKU, `Integration Test ${RUN_ID}`]
  );
});

/**
 * Menghapus seluruh fixture yang dibuat test.
 * Tidak menghapus data di luar prefix pengujian ini.
 */
test.after(async () => {
  try {
    if (databaseVerified) {
      const filePattern = `${FILE_PREFIX}%`;

      await db.query(
        `
          DELETE FROM stock_import_previews
          WHERE nama_berkas LIKE $1
        `,
        [filePattern]
      );

      await db.query(
        `
          DELETE FROM laporan_ditolak
          WHERE batch_id IN (
            SELECT batch_id
            FROM import_batches
            WHERE nama_berkas LIKE $1
          )
        `,
        [filePattern]
      );

      await db.query(
        `
          DELETE FROM stock_movements
          WHERE sku = $1
             OR batch_id IN (
               SELECT batch_id
               FROM import_batches
               WHERE nama_berkas LIKE $2
             )
        `,
        [TEST_SKU, filePattern]
      );

      await db.query(
        `
          DELETE FROM import_batches
          WHERE nama_berkas LIKE $1
        `,
        [filePattern]
      );

      await db.query(
        `
          DELETE FROM products
          WHERE sku = $1
        `,
        [TEST_SKU]
      );
    }
  } finally {
    await db.end();
  }
});

// ============================================================
// 1. Commit berhasil dan preview hanya dapat digunakan sekali.
// ============================================================

test('commit berhasil menyimpan batch, mutasi, dan laporan penolakan', async () => {
  const rejectedRows = [
    {
      rowNumber: 3,
      rawText: '2026-12-04 | SKU-TIDAK-VALID | RESTOCK_IN | abc',
      reason: 'qty tidak valid',
    },
  ];

  const preview = await savePreview({
    suffix: 'success',
    qty: 10,
    rejectedRows,
  });

  const result = await commitPreview(preview.previewId);

  assert.equal(result.insertedCount, 1);
  assert.equal(result.rejectedLoggedCount, 1);

  assert.equal(result.batch.barisTotal, 2);
  assert.equal(result.batch.barisBaru, 1);
  assert.equal(result.batch.barisDitolak, 1);
  assert.equal(result.batch.status, 'sebagian');

  const { rows: batches } = await db.query(
    `
      SELECT *
      FROM import_batches
      WHERE nama_berkas = $1
    `,
    [preview.fileName]
  );

  assert.equal(batches.length, 1);
  assert.equal(Number(batches[0].baris_baru), 1);

  const { rows: movements } = await db.query(
    `
      SELECT *
      FROM stock_movements
      WHERE batch_id = $1
    `,
    [batches[0].batch_id]
  );

  assert.equal(movements.length, 1);
  assert.equal(movements[0].sku, TEST_SKU);
  assert.equal(movements[0].jenis, 'RESTOCK_IN');
  assert.equal(Number(movements[0].qty), 10);

  const { rows: rejected } = await db.query(
    `
      SELECT *
      FROM laporan_ditolak
      WHERE batch_id = $1
    `,
    [batches[0].batch_id]
  );

  assert.equal(rejected.length, 1);
  assert.match(rejected[0].alasan, /qty tidak valid/);

  const { rows: storedPreview } = await db.query(
    `
      SELECT consumed_at
      FROM stock_import_previews
      WHERE preview_id = $1
    `,
    [preview.previewId]
  );

  assert.equal(storedPreview.length, 1);
  assert.ok(storedPreview[0].consumed_at);

  // Preview yang sama tidak boleh digunakan kembali.
  await assert.rejects(
    commitPreview(preview.previewId),
    (error) => {
      assert.equal(error.statusCode, 409);
      return true;
    }
  );
});

// ============================================================
// 2. User lain tidak boleh menggunakan preview milik owner.
// ============================================================

test('menolak penggunaan preview oleh user yang berbeda', async () => {
  const preview = await savePreview({
    suffix: 'owner-isolation',
    qty: 20,
  });

  await assert.rejects(
    commitPreview(preview.previewId, OTHER_USER),
    (error) => {
      assert.equal(error.statusCode, 404);
      return true;
    }
  );

  const { rows } = await db.query(
    `
      SELECT consumed_at
      FROM stock_import_previews
      WHERE preview_id = $1
    `,
    [preview.previewId]
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].consumed_at, null);
});

// ============================================================
// 3. Preview yang sudah kedaluwarsa harus ditolak.
// ============================================================

test('menolak preview yang sudah kedaluwarsa', async () => {
  const preview = await savePreview({
    suffix: 'expired',
    qty: 30,
  });

  // Constraint tabel mensyaratkan expires_at > created_at.
  // Karena itu kedua timestamp diubah sekaligus.
  await db.query(
    `
      UPDATE stock_import_previews
      SET
        created_at = clock_timestamp() - INTERVAL '2 hours',
        expires_at = clock_timestamp() - INTERVAL '1 hour'
      WHERE preview_id = $1
    `,
    [preview.previewId]
  );

  await assert.rejects(
    commitPreview(preview.previewId),
    (error) => {
      assert.equal(error.statusCode, 410);
      return true;
    }
  );

  const { rows } = await db.query(
    `
      SELECT consumed_at
      FROM stock_import_previews
      WHERE preview_id = $1
    `,
    [preview.previewId]
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].consumed_at, null);
});

// ============================================================
// 4. Kegagalan setelah INSERT harus membatalkan transaksi.
// ============================================================

test('melakukan rollback jika penyimpanan batch gagal di tengah transaksi', async (t) => {
  const preview = await savePreview({
    suffix: 'rollback',
    qty: 40,
  });

  const originalInsert = stockRepository.insertStockImportBatch;

  t.mock.method(
    stockRepository,
    'insertStockImportBatch',
    async (payload, executor) => {
      // Jalankan INSERT asli terlebih dahulu.
      await originalInsert(payload, executor);

      // Simulasikan kegagalan setelah INSERT.
      throw new Error('Simulated integration failure');
    }
  );

  await assert.rejects(
    commitPreview(preview.previewId),
    /Simulated integration failure/
  );

  const { rows: batches } = await db.query(
    `
      SELECT batch_id
      FROM import_batches
      WHERE nama_berkas = $1
    `,
    [preview.fileName]
  );

  assert.equal(batches.length, 0);

  const { rows: movements } = await db.query(
    `
      SELECT movement_id
      FROM stock_movements
      WHERE sku = $1
        AND qty = 40
    `,
    [TEST_SKU]
  );

  assert.equal(movements.length, 0);

  const { rows: storedPreview } = await db.query(
    `
      SELECT consumed_at
      FROM stock_import_previews
      WHERE preview_id = $1
    `,
    [preview.previewId]
  );

  assert.equal(storedPreview.length, 1);
  assert.equal(storedPreview[0].consumed_at, null);
});

// ============================================================
// 5. Dua commit bersamaan tidak boleh menghasilkan duplikasi.
// ============================================================

test('mencegah duplikasi ketika dua preview di-commit bersamaan', async () => {
  const sharedOptions = {
    qty: 50,
    tanggal: '2026-12-04',
  };

  const previewA = await savePreview({
    ...sharedOptions,
    suffix: 'concurrent-a',
  });

  const previewB = await savePreview({
    ...sharedOptions,
    suffix: 'concurrent-b',
  });

  const results = await Promise.allSettled([
    commitPreview(previewA.previewId),
    commitPreview(previewB.previewId),
  ]);

  const fulfilled = results.filter(
    (result) => result.status === 'fulfilled'
  );

  const rejected = results.filter(
    (result) => result.status === 'rejected'
  );

  assert.equal(
    fulfilled.length,
    1,
    'Harus tepat satu commit yang berhasil'
  );

  assert.equal(
    rejected.length,
    1,
    'Commit kedua harus ditolak sebagai duplikat'
  );

  assert.match(
    rejected[0].reason.message,
    /Semua baris valid sudah tercatat sebelumnya/
  );

  const { rows: movements } = await db.query(
    `
      SELECT movement_id, qty, tanggal, sku
      FROM stock_movements
      WHERE sku = $1
        AND tanggal = $2
        AND qty = $3
        AND jenis = 'RESTOCK_IN'
    `,
    [TEST_SKU, sharedOptions.tanggal, sharedOptions.qty]
  );

  assert.equal(
    movements.length,
    1,
    'Database hanya boleh memiliki satu mutasi identik'
  );

  const { rows: batches } = await db.query(
    `
      SELECT batch_id
      FROM import_batches
      WHERE nama_berkas IN ($1, $2)
    `,
    [previewA.fileName, previewB.fileName]
  );

  assert.equal(
    batches.length,
    1,
    'Hanya satu batch yang boleh berhasil dibuat'
  );
});
