const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const repository = require('../src/repositories/marketplaceMetricsRepository');
const db = require('../src/config/db');
const service = require('../src/services/marketplaceMetricsService');

const references = { products: [{ sku: 'SKU1', nama: 'Produk Satu', harga_jual_online: '100.00' }],
  mappings: [], channels: [{ kanal: 'Shopee' }], priceHistory: [] };

const stubReferences = (t) => {
  t.mock.method(repository, 'findReferences', async () => references);
  t.mock.method(repository, 'findExistingKeys', async () => []);
  t.mock.method(repository, 'findSourceRows', async () => []);
};

const csv = (lines) => ({ originalname: 'metrik.csv', buffer: Buffer.from([
  'periode_mulai,periode_akhir,kanal,sku,impresi,klik,pesanan,rating,jumlah_ulasan,harga_tayang',
  ...lines,
].join('\n')) });

test('preview memisahkan baris baru, duplikat, dan nilai tidak valid', async (t) => {
  stubReferences(t);
  const file = csv([
    '2026-11-01,2026-11-30,Shopee,SKU1,100,20,2,4.5,10,100',
    '2026-11-01,2026-11-30,Shopee,SKU1,100,20,2,4.5,10,100',
    '2026-12-01,2026-12-31,Shopee,SKU1,-1,20,2,4.5,10,100',
  ]);
  const result = await service.previewImport(file);
  assert.deepEqual([result.total, result.valid, result.duplicate, result.invalid], [3, 1, 1, 1]);
  assert.match(result.rows[2].reason, /Impresi/);
});

test('preview menolak kolom wajib yang hilang dan tanggal yang tidak valid', async (t) => {
  stubReferences(t);
  await assert.rejects(service.previewImport({ originalname: 'kosong.csv', buffer: Buffer.from('kanal,sku\nShopee,SKU1') }), /Kolom wajib/);
  const result = await service.previewImport(csv(['2026-02-30,2026-02-28,Shopee,SKU1,100,20,2,,,']));
  assert.equal(result.invalid, 1);
  assert.match(result.rows[0].reason, /Periode/);
});

test('referensi kosong tetap menghasilkan bentuk data lengkap', async () => {
  assert.deepEqual(await repository.findReferences([]), {
    products: [], mappings: [], channels: [], priceHistory: [],
  });
});

test('preview mengenali identitas yang sudah tersimpan sebagai duplikat', async (t) => {
  stubReferences(t);
  t.mock.method(repository, 'findExistingKeys', async () => [{ periode: '2026-11', kanal: 'Shopee', sku: 'SKU1' }]);
  const result = await service.previewImport(csv(['2026-11-01,2026-11-30,Shopee,SKU1,100,20,2,,,']));
  assert.equal(result.duplicate, 1);
  assert.equal(result.valid, 0);
});

test('commit hanya menyimpan baris valid dan melaporkan hasil', async (t) => {
  stubReferences(t);
  let insertedRows;
  t.mock.method(repository, 'insertRows', async (rows) => { insertedRows = rows; return rows.length; });
  const result = await service.commitImport(csv(['2026-11-01,2026-11-30,Shopee,SKU1,100,20,2,,,']));
  assert.equal(result.inserted, 1);
  assert.equal(insertedRows[0].sku, 'SKU1');
  assert.equal(insertedRows[0].periode, '2026-11');
});

test('workbook multi-sheet dibaca tanpa menggabungkan identitas baris', async (t) => {
  stubReferences(t);
  const workbook = XLSX.utils.book_new();
  const columns = ['Periode Mulai', 'Periode Akhir', 'Kanal', 'SKU / Nama Produk', 'Impresi', 'Klik / Pengunjung', 'Pesanan'];
  ['Sheet A', 'Sheet B'].forEach((name) => XLSX.utils.book_append_sheet(workbook,
    XLSX.utils.aoa_to_sheet([columns, ['2026-11-01', '2026-11-30', 'Shopee', 'SKU1', 100, 20, 2]]), name));
  const file = { originalname: 'metrik.xlsx', buffer: XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' }) };
  const result = await service.previewImport(file);
  assert.equal(result.total, 2);
  assert.equal(result.valid, 1);
  assert.equal(result.duplicate, 1);
  assert.equal(result.rows[0].sheet, 'Sheet A');
  assert.equal(result.rows[1].sheet, 'Sheet B');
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
