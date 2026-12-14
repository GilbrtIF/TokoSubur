const path = require('node:path');
const repository = require('../repositories/marketplaceMetricsRepository');
const dataProcessingClient = require('../integrations/dataProcessingClient');
const { InvariantError } = require('../exceptions');

const analyzeFile = async (file, kanal) => {
  if (kanal !== undefined && (typeof kanal !== 'string' || kanal.length > 60)) {
    throw new InvariantError('Kanal marketplace tidak valid.');
  }
  const processed = await dataProcessingClient.previewMarketplaceMetrics(file, kanal);
  const rows = processed.rows.map((row) => {
    const value = row.values;
    return {
      rowNumber: row.rowNumber, sheet: row.sheet,
      identifier: value.produk, status: row.status, reason: row.reason,
      periode: value.periode, periodeMulai: value.periode_mulai,
      periodeAkhir: value.periode_akhir, kanal: value.kanal, sku: value.sku,
      impresi: value.impresi, klik: value.klik, pesanan: value.pesanan,
      rating: value.rating, jumlahUlasan: value.jumlah_ulasan,
      hargaTayang: value.harga_tayang, aturanSku: value.aturan_sku,
      skuInferred: value.sku_inferred,
      warnings: row.warnings || [], suggestions: row.suggestions || [],
    };
  });
  return {
    total: rows.length, valid: rows.filter((row) => row.status === 'valid').length,
    invalid: rows.filter((row) => row.status === 'invalid').length,
    duplicate: rows.filter((row) => row.status === 'duplicate').length,
    skippedSheets: processed.skippedSheets || [], rows,
  };
};

const previewImport = (file, kanal) => analyzeFile(file, kanal);

const commitImport = async (file, kanal) => {
  // Baca ulang file di FastAPI saat commit; hasil preview dari browser tidak dipercaya.
  const preview = await analyzeFile(file, kanal);
  const filename = path.basename(file.originalname || 'metrik-marketplace').slice(0, 180);
  const validRows = preview.rows.filter((row) => row.status === 'valid');
  const inserted = await repository.insertRows(validRows, filename);
  return { total: preview.total, inserted, duplicate: preview.duplicate + validRows.length - inserted,
    invalid: preview.invalid, rejected: preview.rows.filter((row) => row.status !== 'valid').map(({ rowNumber, sheet, reason }) => ({ rowNumber, sheet, reason })) };
};

const getAnalytics = async ({ from, to }) => {
  const data = await repository.getAnalytics({ from, to });
  const ratio = (numerator, denominator) => denominator > 0 ? numerator / denominator * 100 : 0;
  const rows = data.channels.map((row) => {
    const impresi = Number(row.impresi || 0);
    const klik = Number(row.klik || 0);
    const pesanan = Number(row.pesanan || 0);
    return { name: row.kanal, impresi, klik, pesanan, ctr: ratio(klik, impresi), konversi: ratio(pesanan, klik) };
  });
  const impresi = rows.reduce((sum, row) => sum + row.impresi, 0);
  const klik = rows.reduce((sum, row) => sum + row.klik, 0);
  const pesanan = rows.reduce((sum, row) => sum + row.pesanan, 0);
  const products = data.products.map((row) => ({ sku: row.sku, name: row.nama, klik: Number(row.klik), pesanan: Number(row.pesanan), konversi: ratio(Number(row.pesanan), Number(row.klik)) }));
  const ordered = products.map((row) => row.konversi).sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  let median = 0;
  if (ordered.length % 2) median = ordered[middle];
  else if (ordered.length) median = (ordered[middle - 1] + ordered[middle]) / 2;
  return { marketplace: { impresi, klik, pesanan, ctr: ratio(klik, impresi), konversi: ratio(pesanan, klik), rows },
    lowConversion: { median, rows: products.filter((row) => row.konversi < median) } };
};

module.exports = { previewImport, commitImport, getAnalytics };
