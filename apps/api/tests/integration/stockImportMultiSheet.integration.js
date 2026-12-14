const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const XLSX = require('xlsx');

const db = require('../../src/config/db');
const stockRepository = require('../../src/repositories/stockRepository');
const stockService = require('../../src/services/stockService');
const dataProcessingClient = require('../../src/integrations/dataProcessingClient');

const prefix = `P23${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const owner = { id: 2, username: 'fauzi' };
const date = '2026-12-04';
let safeDatabase = false;

test.before(async () => {
  const { rows: [row] } = await db.query(
    'SELECT current_database() AS name, inet_server_port() AS port');
  if (row.name !== 'tokosubur_stock_import_test' || Number(row.port) !== 55432) {
    throw new Error('Integration test memerlukan PostgreSQL lokal terisolasi pada port 55432');
  }
  safeDatabase = true;
});

test.after(async () => {
  if (safeDatabase) {
    const pattern = `${prefix}%`;
    await db.query('DELETE FROM stock_import_previews WHERE nama_berkas LIKE $1', [pattern]);
    await db.query(`DELETE FROM laporan_ditolak WHERE batch_id IN
      (SELECT batch_id FROM import_batches WHERE nama_berkas LIKE $1)`, [pattern]);
    await db.query('DELETE FROM stock_opname WHERE sku LIKE $1', [pattern]);
    await db.query('DELETE FROM stock_movements WHERE sku LIKE $1', [pattern]);
    await db.query('DELETE FROM import_batches WHERE nama_berkas LIKE $1', [pattern]);
    await db.query('DELETE FROM bundle_components WHERE sku_paket LIKE $1', [pattern]);
    await db.query('DELETE FROM products WHERE sku LIKE $1 AND sku_induk IS NOT NULL', [pattern]);
    await db.query('DELETE FROM products WHERE sku LIKE $1', [pattern]);
  }
  await db.end();
});

const fixture = async (tag, { parentStock = 30, componentStock = 10 } = {}) => {
  const sku = {
    parent: `${prefix}${tag}I`, result: `${prefix}${tag}R`,
    componentA: `${prefix}${tag}A`, componentB: `${prefix}${tag}B`,
    bundle: `${prefix}${tag}P`,
  };
  const insertProduct = ([name, code]) => db.query(`INSERT INTO products
      (sku, nama, is_sellable, is_bundle, satuan_stok, is_induk_pemecahan,
       sku_induk, faktor_ke_induk)
      VALUES ($1, $2, TRUE, $3, 'unit', $4, $5, $6)`, [
      code, `Patch 2.3 ${tag} ${name}`, name === 'bundle', name === 'parent',
      name === 'result' ? sku.parent : null, name === 'result' ? 2 : null,
    ]);
  await insertProduct(['parent', sku.parent]);
  await Promise.all(Object.entries(sku).filter(([name]) => name !== 'parent')
    .map(insertProduct));
  await db.query(`INSERT INTO bundle_components
    (sku_paket, sku_komponen, qty_komponen_per_paket)
    VALUES ($1, $2, 2), ($1, $3, 3)`, [sku.bundle, sku.componentA, sku.componentB]);
  await db.query(`INSERT INTO stock_movements (tanggal, sku, jenis, qty, ref, sumber)
    VALUES ($1, $2, 'RESTOCK_IN', $3, $4, 'Fixture Patch 2.3'),
      ($1, $5, 'RESTOCK_IN', $6, $4, 'Fixture Patch 2.3'),
      ($1, $7, 'RESTOCK_IN', $6, $4, 'Fixture Patch 2.3')`,
  [date, sku.parent, parentStock, `${prefix}-${tag}-SEED`, sku.componentA,
    componentStock, sku.componentB]);
  return sku;
};

const split = (sku, rowNumber = 2, count = 5) => ({
  source: { sheetName: 'Pemecahan', rowNumber }, operationType: 'SPLIT',
  fastApiStatus: 'valid', status: 'valid', reason: null,
  values: { tanggal: date, sku_induk: sku.parent, sku_hasil: sku.result,
    jumlah_kemasan: count },
  rawValues: { sku_induk: sku.parent, sku_hasil: sku.result, jumlah_kemasan: count },
  movements: [
    { tanggal: date, sku: sku.parent, jenis: 'SPLIT_OUT', qty: -2 * count,
      catatan: `Pemecahan ke ${sku.result}` },
    { tanggal: date, sku: sku.result, jenis: 'SPLIT_IN', qty: count,
      catatan: `Pemecahan dari ${sku.parent}` },
  ], errors: [], warnings: [], suggestions: [],
});

const assembly = (sku, rowNumber = 2, count = 2) => ({
  source: { sheetName: 'Rakit Paket', rowNumber }, operationType: 'ASSEMBLE',
  fastApiStatus: 'valid', status: 'valid', reason: null,
  values: { tanggal: date, sku_paket: sku.bundle, jumlah_paket: count },
  rawValues: { sku_paket: sku.bundle, jumlah_paket: count },
  movements: [
    { tanggal: date, sku: sku.componentA, jenis: 'ASSEMBLE_OUT', qty: -2 * count,
      catatan: `Perakitan paket ${sku.bundle}` },
    { tanggal: date, sku: sku.componentB, jenis: 'ASSEMBLE_OUT', qty: -3 * count,
      catatan: `Perakitan paket ${sku.bundle}` },
    { tanggal: date, sku: sku.bundle, jenis: 'ASSEMBLE_IN', qty: count,
      catatan: `Hasil perakitan paket ${sku.bundle}` },
  ], errors: [], warnings: [], suggestions: [],
});

const savePreview = async (tag, { legacy = [], splits = [], assemblies = [], rejected = [] } = {}) => {
  const previewId = crypto.randomUUID();
  const fileName = `${prefix}-${tag}-${previewId}.xlsx`;
  await stockRepository.saveStockImportPreview({
    previewId, requestedByUserId: owner.id, requestedByUsername: owner.username,
    fileName, expiresInMinutes: 15,
    previewData: {
      fileName,
      summary: { totalRows: legacy.length + rejected.length, readyCount: legacy.length,
        duplicateCount: 0, errorCount: rejected.length },
      validRows: legacy, duplicateRows: [], rejectedRows: rejected,
      transferOperations: { splitRows: splits, assemblyRows: assemblies },
    },
  });
  return previewId;
};

const commit = (previewId) => stockService.commitStockImport({
  previewId, requestedByUserId: owner.id, importedBy: owner.username,
});

const observeAdvisoryWait = async (remaining = 100) => {
  const { rows: [row] } = await db.query(`SELECT COUNT(*)::int AS waiting
      FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND query LIKE '%pg_advisory_xact_lock%'`);
  if (row.waiting > 0) return true;
  if (remaining === 0) return false;
  await new Promise((resolve) => { setTimeout(resolve, 10); });
  return observeAdvisoryWait(remaining - 1);
};

test('tiga sheet tersimpan sebagai satu batch dengan ref per operasi', async () => {
  const sku = await fixture('T');
  const previewId = await savePreview('three', {
    legacy: [{ rowNumber: 2, tanggal: date, sku: sku.parent,
      jenis: 'RESTOCK_IN', qty: 5, catatan: null }],
    splits: [split(sku)], assemblies: [assembly(sku)],
  });
  const result = await commit(previewId);
  assert.equal(result.batch.barisTotal, 3);
  assert.equal(result.batch.barisBaru, 3);
  assert.equal(result.insertedCount, 6);
  const { rows } = await db.query(`SELECT jenis, sku, qty, ref, batch_id
    FROM stock_movements WHERE batch_id = $1 ORDER BY movement_id`, [result.batch.batchId]);
  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map((row) => row.batch_id)).size, 1);
  assert.equal(new Set(rows.filter((row) => row.jenis.startsWith('SPLIT'))
    .map((row) => row.ref)).size, 1);
  assert.equal(new Set(rows.filter((row) => row.jenis.startsWith('ASSEMBLE'))
    .map((row) => row.ref)).size, 1);
  assert.equal(new Set(rows.map((row) => row.ref)).size, 3);
  assert.deepEqual(rows.map((row) => row.jenis), [
    'RESTOCK_IN', 'SPLIT_OUT', 'SPLIT_IN',
    'ASSEMBLE_OUT', 'ASSEMBLE_OUT', 'ASSEMBLE_IN',
  ]);
});

test('preview workbook tiga sheet tersimpan di PostgreSQL lalu dapat di-commit', async (t) => {
  const sku = await fixture('P');
  const workbook = XLSX.utils.book_new();
  [
    ['Masuk Keluar', ['Tanggal', 'SKU', 'Jenis', 'Qty', 'Harga Beli Satuan', 'Supplier', 'Keterangan'],
      [[date, sku.parent, 'RESTOK', 5, 10000, 'Pemasok', '']]],
    ['Pemecahan', ['Tanggal', 'Barang Induk', 'Bahan Dipakai (kg)', 'SKU Hasil', 'Jumlah Kemasan', 'Catatan'],
      [[date, sku.parent, 10, sku.result, 5, '']]],
    ['Rakit Paket', ['Tanggal', 'SKU Paket', 'Jumlah Paket Jadi', 'Catatan'],
      [[date, sku.bundle, 2, '']]],
  ].forEach(([name, headers, data]) => {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, ...data]), name);
  });
  const splitRow = split(sku);
  const assemblyRow = assembly(sku);
  t.mock.method(dataProcessingClient, 'previewStockImport', async () => ({
    fileName: 'from-fastapi.xlsx',
    rows: [{ rowNumber: 2,
      values: { tanggal: date, sku: sku.parent, jenis: 'RESTOK', qty: 5,
        catatan: '' },
      rawValues: { tanggal: date, sku: sku.parent, jenis: 'RESTOK', qty: 5 },
      errors: [], hasChanges: false }],
    splitRows: [{ ...splitRow, sheet: 'Pemecahan', rowNumber: 2 }],
    assemblyRows: [{ ...assemblyRow, sheet: 'Rakit Paket', rowNumber: 2 }],
    summary: { totalRows: 1, rowsWithChanges: 0, rowsWithErrors: 0, changeCount: 0 },
    changeLog: [], transferSummary: { pemecahan: {}, rakitPaket: {} },
    transferChangeLog: [],
  }));
  const file = { originalname: `${prefix}-preview.xlsx`,
    mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) };
  const preview = await stockService.previewStockImport(file, owner);
  const { rows: [saved] } = await db.query(`SELECT preview_data
    FROM stock_import_previews WHERE preview_id = $1`, [preview.previewId]);
  assert.equal(saved.preview_data.transferOperations.splitRows.length, 1);
  assert.equal(saved.preview_data.transferOperations.assemblyRows.length, 1);
  const result = await commit(preview.previewId);
  assert.equal(result.batch.barisBaru, 3);
  assert.equal(result.insertedCount, 6);
});

test('import menunggu stok manual dan tidak membuat saldo negatif', async (t) => {
  const sku = await fixture('M', { parentStock: 30 });
  const previewId = await savePreview('manual-race', { splits: [split(sku)] });
  const originalInsert = stockRepository.insertStockMovementsBatch;
  let entered;
  const atInsert = new Promise((resolve) => { entered = resolve; });
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  t.mock.method(stockRepository, 'insertStockMovementsBatch', async (movements) => {
    entered();
    await wait;
    return originalInsert(movements);
  });
  const manual = stockService.createBatchMovements({
    tanggal: date, items: [{ sku: sku.parent, jenis: 'DAMAGED_OUT', qty: 25 }],
  });
  await atInsert;
  const importing = commit(previewId);
  let waitingForAdvisoryLock;
  try {
    waitingForAdvisoryLock = await observeAdvisoryWait();
  } finally {
    release();
  }
  await manual;
  const importResult = await importing;
  assert.equal(waitingForAdvisoryLock, true);
  assert.equal(importResult.insertedCount, 0);
  const { rows: [balance] } = await db.query(
    'SELECT stok FROM v_stok_saat_ini WHERE sku = $1', [sku.parent]);
  assert.ok(Number(balance.stok) >= 0, `Saldo akhir negatif: ${balance.stok}`);
});

test('dua import transfer identik menunggu lock dan hanya satu menyimpan mutasi', async (t) => {
  const sku = await fixture('D');
  const firstId = await savePreview('duplicate-first', { splits: [split(sku)] });
  const secondId = await savePreview('duplicate-second', { splits: [split(sku)] });
  const originalInsert = stockRepository.insertStockImportBatch;
  let entered;
  const atInsert = new Promise((resolve) => { entered = resolve; });
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  t.mock.method(stockRepository, 'insertStockImportBatch', async (payload, client) => {
    if (payload.fileName.includes('duplicate-first')) {
      entered();
      await wait;
    }
    return originalInsert(payload, client);
  });
  const first = commit(firstId);
  await atInsert;
  const second = commit(secondId);
  let waited;
  try {
    waited = await observeAdvisoryWait();
  } finally {
    release();
  }
  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.equal(waited, true);
  assert.equal(firstResult.insertedCount, 2);
  assert.equal(secondResult.insertedCount, 0);
  assert.equal(secondResult.batch.barisDuplikat, 1);
  const { rows: [count] } = await db.query(`SELECT COUNT(*)::int AS movements
    FROM stock_movements WHERE batch_id = ANY($1::int[])`,
  [[firstResult.batch.batchId, secondResult.batch.batchId]]);
  assert.equal(count.movements, 2);
});

test('stock opname menunggu import dan menghitung selisih dari saldo terbaru', async (t) => {
  const sku = await fixture('O');
  const previewId = await savePreview('opname-race', { splits: [split(sku)] });
  const originalInsert = stockRepository.insertStockImportBatch;
  let entered;
  const atInsert = new Promise((resolve) => { entered = resolve; });
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  t.mock.method(stockRepository, 'insertStockImportBatch', async (payload, client) => {
    entered();
    await wait;
    return originalInsert(payload, client);
  });
  const importing = commit(previewId);
  await atInsert;
  const opname = stockService.submitStockOpname({
    tanggal: date, level: 'induk',
    items: [{ sku: sku.parent, stokFisik: 0.5, alasanSelisih: 'Hitung ulang' }],
  });
  let waited;
  try {
    waited = await observeAdvisoryWait();
  } finally {
    release();
  }
  await Promise.all([importing, opname]);
  const { rows: [balance] } = await db.query(
    'SELECT stok FROM v_stok_saat_ini WHERE sku = $1', [sku.parent]);
  const { rows: [record] } = await db.query(`SELECT stok_sistem, selisih
    FROM stock_opname WHERE tanggal = $1 AND sku = $2`, [date, sku.parent]);
  assert.equal(waited, true);
  assert.equal(Number(record.stok_sistem), 20);
  assert.equal(Number(record.selisih), 5);
  assert.equal(Number(balance.stok), 25);
});

test('gagal setelah insert database membatalkan batch, mutasi, laporan, dan consumed_at', async (t) => {
  const sku = await fixture('R');
  const previewId = await savePreview('rollback', {
    splits: [split(sku)],
    rejected: [{ rowNumber: 3, rawText: 'rusak', reason: 'uji rollback' }],
  });
  const originalInsert = stockRepository.insertStockImportBatch;
  const failedInsert = t.mock.method(stockRepository, 'insertStockImportBatch', async (payload, client) => {
    await originalInsert(payload, client);
    throw new Error('simulasi kegagalan setelah insert database');
  });
  await assert.rejects(commit(previewId), /simulasi kegagalan/);
  const { rows: [row] } = await db.query(`SELECT
    (SELECT COUNT(*)::int FROM import_batches WHERE nama_berkas LIKE $1) AS batches,
    (SELECT COUNT(*)::int FROM stock_movements
      WHERE sku = ANY($2::varchar[]) AND ref LIKE 'IMPORT-%') AS movements,
    (SELECT COUNT(*)::int FROM laporan_ditolak WHERE berkas LIKE $1) AS rejected,
    (SELECT consumed_at FROM stock_import_previews WHERE preview_id = $3) AS consumed`,
  [`${prefix}-rollback%`, [sku.parent, sku.result], previewId]);
  assert.equal(row.batches, 0);
  assert.equal(row.movements, 0);
  assert.equal(row.rejected, 0);
  assert.equal(row.consumed, null);
  const { rows: [balance] } = await db.query(
    'SELECT stok FROM v_stok_saat_ini WHERE sku = $1', [sku.parent]);
  assert.equal(Number(balance.stok), 30);
  failedInsert.mock.restore();
  const retried = await commit(previewId);
  assert.equal(retried.insertedCount, 2);
});
