const test = require('node:test');
const assert = require('node:assert/strict');
const repository = require('../src/repositories/marketplaceMetricsRepository');
const db = require('../src/config/db');
const service = require('../src/services/marketplaceMetricsService');
const processing = require('../src/integrations/dataProcessingClient');

const file = { originalname: 'metrik.csv', buffer: Buffer.from('test upload') };
const metric = (status = 'valid') => ({ rowNumber: 2, sheet: 'Shopee', status,
  reason: status === 'invalid' ? 'Impresi tidak valid' : null,
  values: { produk: 'Produk Satu', sku: 'SKU1', periode: '2026-11', periode_mulai: '2026-11-01',
    periode_akhir: '2026-11-30', kanal: 'Shopee', impresi: 0, klik: 0, pesanan: 0,
    rating: null, jumlah_ulasan: null, harga_tayang: 78168, aturan_sku: 'nama produk', sku_inferred: true },
  warnings: [{ message: 'Rating belum tersedia' }], suggestions: [],
});

test('preview meneruskan file dan kanal dan mempertahankan nilai nol/null dari FastAPI', async (t) => {
  t.mock.method(processing, 'previewMarketplaceMetrics', async (upload, kanal) => {
    assert.equal(upload, file); assert.equal(kanal, 'Shopee');
    return { rows: [metric(), metric('duplicate'), metric('invalid')], skippedSheets: ['Petunjuk'] };
  });
  const result = await service.previewImport(file, 'Shopee');
  assert.deepEqual([result.total, result.valid, result.duplicate, result.invalid], [3, 1, 1, 1]);
  assert.equal(result.rows[0].periodeMulai, '2026-11-01');
  assert.equal(result.rows[0].rating, null);
  assert.equal(result.rows[0].impresi, 0);
  assert.equal(result.rows[0].hargaTayang, 78168);
  assert.equal(result.rows[0].warnings[0].message, 'Rating belum tersedia');
});

test('commit memvalidasi ulang dan menghitung konflik database sebagai duplikat', async (t) => {
  let calls = 0;
  t.mock.method(processing, 'previewMarketplaceMetrics', async () => {
    calls += 1;
    return { rows: calls === 1 ? [metric(), metric()] : [metric(), metric('invalid')] };
  });
  t.mock.method(repository, 'insertRows', async (rows, filename) => {
    assert.equal(rows.length, 1); assert.equal(rows[0].sku, 'SKU1');
    assert.equal(filename, file.originalname); return 0;
  });
  await service.previewImport(file, 'Shopee');
  const result = await service.commitImport(file, 'Shopee');
  assert.equal(calls, 2);
  assert.deepEqual([result.inserted, result.duplicate, result.invalid], [0, 1, 1]);
});

test('kegagalan FastAPI tidak menulis data', async (t) => {
  t.mock.method(processing, 'previewMarketplaceMetrics', async () => { throw new Error('FastAPI tidak tersedia'); });
  const insert = t.mock.method(repository, 'insertRows', async () => 1);
  await assert.rejects(service.commitImport(file, 'Shopee'), /FastAPI tidak tersedia/);
  assert.equal(insert.mock.callCount(), 0);
});

test('agregasi menghitung rasio dari total dan median konversi produk', async (t) => {
  t.mock.method(repository, 'getAnalytics', async () => ({
    channels: [{ kanal: 'Shopee', impresi: '100', klik: '20', pesanan: '2' },
      { kanal: 'Tokopedia', impresi: '300', klik: '30', pesanan: '3' }],
    products: [{ sku: 'A', nama: 'A', klik: '100', pesanan: '1' },
      { sku: 'B', nama: 'B', klik: '100', pesanan: '5' },
      { sku: 'C', nama: 'C', klik: '100', pesanan: '10' }],
  }));
  const result = await service.getAnalytics({ from: '2026-11-01', to: '2026-11-30' });
  assert.equal(result.marketplace.ctr, 12.5);
  assert.equal(result.marketplace.konversi, 10);
  assert.equal(result.lowConversion.median, 5);
  assert.deepEqual(result.lowConversion.rows.map((row) => row.sku), ['A']);
});

test('repository menyimpan satu batch secara atomik dan mengabaikan konflik kunci', async (t) => {
  const statements = [];
  let released = false;
  t.mock.method(db, 'connect', async () => ({
    query: async (sql) => { statements.push(sql); return { rowCount: sql.includes('INSERT INTO marketplace_metrics') ? 1 : 0 }; },
    release: () => { released = true; },
  }));
  const inserted = await repository.insertRows([{ periode: '2026-11', periodeMulai: '2026-11-01', periodeAkhir: '2026-11-30', kanal: 'Shopee', sku: 'SKU1', impresi: 100, klik: 20, pesanan: 2, rating: null, jumlahUlasan: null, hargaTayang: null, aturanSku: 'SKU langsung', skuInferred: false, rowNumber: 2 }], 'metrik.csv');
  assert.equal(inserted, 1);
  assert.equal(statements[0], 'BEGIN');
  assert.match(statements[1], /ON CONFLICT \(periode, kanal, sku\) DO NOTHING/);
  assert.equal(statements[2], 'COMMIT');
  assert.equal(released, true);
});
