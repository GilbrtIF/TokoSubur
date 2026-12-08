const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const {
  parseStockTemplate, parseSalesTemplate, normalizeSalesTemplateRows,
} = require('../src/utils/importTemplateParser');

const stockHeaders = {
  'Masuk Keluar': ['Tanggal', 'SKU', 'Jenis', 'Qty', 'Harga Beli Satuan', 'Supplier', 'Keterangan'],
  Pemecahan: ['Tanggal', 'Barang Induk', 'Bahan Dipakai (kg)', 'SKU Hasil', 'Jumlah Kemasan', 'Catatan'],
  'Rakit Paket': ['Tanggal', 'SKU Paket', 'Jumlah Paket Jadi', 'Catatan'],
};
const offlineHeaders = ['Tanggal', 'No. Nota', 'Nama Produk di Nota', 'Qty', 'Harga Satuan', 'Diskon', 'Subtotal', 'Catatan'];
const onlineHeaders = [
  'NO', 'TANGGAL PESANAN MASUK', 'NO ORDER', 'DAERAH', 'NO HP', 'SKU BARANG',
  'NAMA PRODUK', 'HARGA', 'QTY', 'BRUTO', 'DISKON', 'RP DISKON PLATFORM',
  'RP DISKON', 'NETTO', 'TOTAL', 'ONGKIR', 'PROMO ONGKIR',
  'BIAYA PROGRAM ONGKIR', 'SISA ONGKIR (TANGGUNGAN PEMBELI)',
  'KOMISI PLATFORM', 'KOMISI AFFILIATOR / BIAYA CASHBACK',
  'LABA KOTOR (TIKTOK)', 'HARGA KULAKAN', 'BIAYA PACKING',
  'LABA BERSIH', 'BIAYA BALIK KULAKAN', 'LABA BERSIH TOTAL',
];

const makeFile = (sheets, name = 'upload.xlsx') => {
  const workbook = XLSX.utils.book_new();
  sheets.forEach(([sheetName, rows]) => XLSX.utils.book_append_sheet(
    workbook, XLSX.utils.aoa_to_sheet(rows), sheetName
  ));
  return { originalname: name, buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) };
};

test('stok: RESTOK memerlukan harga beli dan supplier, dan sheet lain tidak boleh diam-diam diabaikan', () => {
  const base = Object.entries(stockHeaders).map(([name, headers]) => [name, [headers]]);
  base[0][1].push(['2026-10-01', 'UREA50KG', 'RESTOK', '1 karung', '', '', '']);
  const parsed = parseStockTemplate(makeFile(base));
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rowErrors.get(2).length, 2);
  base[1][1].push(['2026-10-01', 'Pupuk Urea Petro', 50, 'UREA', 100, '']);
  assert.throws(() => parseStockTemplate(makeFile(base)), /Pemecahan berisi data/);
});

test('offline: subtotal salah dan tanggal di luar bulan laporan ditolak per baris', () => {
  const parsed = parseSalesTemplate(makeFile([
    ['Penjualan Offline', [offlineHeaders, ['2026-09-30', '2610-0001', 'Produk A', 2, 15500, 0, 30000, '']]],
  ]));
  const [row] = normalizeSalesTemplateRows(parsed, { kanal: 'Offline', month: '2026-10' });
  assert.match(row.templateErrors.join('; '), /Tanggal harus berada/);
  assert.match(row.templateErrors.join('; '), /Subtotal tidak sesuai/);
});

test('online: menghitung diskon persen bila rupiah kosong; header harus lengkap', () => {
  const cells = Array(27).fill('');
  Object.assign(cells, { 1: '2026-09-30', 2: 'ORDER-1', 5: 'SKU-1', 6: 'Produk A', 7: 10000, 8: 2, 9: 20000, 10: 0.1, 13: 18000 });
  const parsed = parseSalesTemplate(makeFile([['Penjualan Online', [onlineHeaders, cells]]]));
  const [row] = normalizeSalesTemplateRows(parsed, { kanal: 'Shopee', month: '2026-10' });
  assert.equal(row.diskonRp, 2000);
  assert.deepEqual(row.templateErrors, []);
  assert.throws(() => parseSalesTemplate(makeFile([['Penjualan Online', [onlineHeaders.slice(0, -1), cells]]])), /Header sheet/);
});
