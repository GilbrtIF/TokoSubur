const test = require('node:test');
const assert = require('node:assert/strict');

const stockRepository = require('../src/repositories/stockRepository');
const db = require('../src/config/db');

test('insert batch menghitung sumber dan memberi satu ref untuk seluruh kaki operasi', async () => {
  const calls = [];
  const executor = { query: async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('INSERT INTO import_batches')) return { rows: [{
      batch_id: 42, baris_total: values[2], baris_baru: values[3],
      baris_duplikat: values[4], baris_ditolak: values[5], status: values[6],
    }] };
    if (sql.includes('INSERT INTO stock_movements')) return { rows: [
      { movement_id: 1 }, { movement_id: 2 }, { movement_id: 3 },
    ] };
    return { rows: [] };
  } };
  const result = await stockRepository.insertStockImportBatch({
    fileName: 'multi.xlsx', totalRows: 2, newRowCount: 1, duplicateCount: 0,
    importedBy: 'owner',
    validRows: [
      { tanggal: '2026-12-04', sku: 'A', jenis: 'ASSEMBLE_OUT', qty: -2,
        catatan: 'rakit', rowNumber: 2, refSuffix: 'ASSEMBLE-2' },
      { tanggal: '2026-12-04', sku: 'B', jenis: 'ASSEMBLE_OUT', qty: -3,
        catatan: 'rakit', rowNumber: 2, refSuffix: 'ASSEMBLE-2' },
      { tanggal: '2026-12-04', sku: 'P', jenis: 'ASSEMBLE_IN', qty: 1,
        catatan: 'rakit', rowNumber: 2, refSuffix: 'ASSEMBLE-2' },
    ],
    rejectedRows: [{ rowNumber: 3, rawText: '[Pemecahan] salah', reason: 'invalid' }],
  }, executor);
  assert.equal(calls.length, 3);
  assert.equal(result.batch.baris_total, 2);
  assert.equal(result.batch.baris_baru, 1);
  assert.equal(result.batch.baris_ditolak, 1);
  assert.equal(result.batch.status, 'sebagian');
  assert.equal(result.insertedMovements.length, 3);
  assert.deepEqual([calls[1].values[4], calls[1].values[11], calls[1].values[18]],
    ['IMPORT-42-ASSEMBLE-2', 'IMPORT-42-ASSEMBLE-2', 'IMPORT-42-ASSEMBLE-2']);
  assert.deepEqual([calls[1].values[6], calls[1].values[13], calls[1].values[20]],
    [42, 42, 42]);
  assert.equal(calls[2].values[6], 42);
});

test('penguncian menambahkan kunci SKU lintas tanggal', async () => {
  let keys;
  await stockRepository.lockStockImportMovements([
    { tanggal: '2026-12-04', sku: 'A' },
    { tanggal: '2026-12-05', sku: 'A' },
  ], { query: async (_sql, values) => { [keys] = values; } });
  assert.equal(keys.length, 3);
  assert.ok(keys.includes(JSON.stringify(['sku', 'A'])));
});

test('gagal insert kaki mutasi memicu rollback dan tidak mengonsumsi preview', async (t) => {
  const statements = [];
  const client = {
    query: async (sql) => {
      const statement = sql.replace(/\s+/g, ' ').trim();
      statements.push(statement);
      if (statement.startsWith('SELECT') && statement.includes('stock_import_previews')) {
        return { rows: [{ preview_id: 'p', consumed_at: null, is_expired: false }] };
      }
      if (statement.startsWith('INSERT INTO import_batches')) {
        return { rows: [{ batch_id: 42 }] };
      }
      if (statement.startsWith('INSERT INTO stock_movements')) {
        throw new Error('simulasi kegagalan insert kaki');
      }
      return { rows: [] };
    },
    release: () => undefined,
  };
  t.mock.method(db, 'connect', async () => client);
  await assert.rejects(stockRepository.withStockImportPreviewTransaction({
    previewId: 'p', requestedByUserId: 1,
  }, async (_preview, executor) => stockRepository.insertStockImportBatch({
    fileName: 'x.xlsx', totalRows: 1, newRowCount: 1, duplicateCount: 0,
    rejectedRows: [], validRows: [{ tanggal: '2026-12-04', sku: 'A',
      jenis: 'SPLIT_OUT', qty: -1, rowNumber: 2, refSuffix: 'SPLIT-2' }],
  }, executor)), /simulasi kegagalan/);
  assert.ok(statements.includes('ROLLBACK'));
  assert.ok(!statements.includes('COMMIT'));
  assert.ok(!statements.some((sql) => sql.startsWith('UPDATE stock_import_previews')));
});
