const path = require('node:path');
const repository = require('../repositories/marketplaceMetricsRepository');
const { parseTabularFile, formatExcelDate } = require('../utils/tabularFileParser');
const { InvariantError } = require('../exceptions');

const REQUIRED_COLUMNS = ['periode_mulai', 'periode_akhir', 'kanal', 'produk', 'impresi', 'klik', 'pesanan'];
const ALIASES = {
  produk: ['sku', 'sku_/_nama_produk', 'nama_produk'],
  klik: ['klik_/_pengunjung'],
  rating: ['rating_(1-5)'],
  harga_tayang: ['harga_tayang_(rp)'],
};
const INT_MAX = 2147483647;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const keyOf = ({ periode, kanal, sku }) => `${periode}|${kanal}|${sku}`;
const text = (value) => String(value === null || value === undefined ? '' : value).trim();

const dateValue = (value) => {
  const iso = formatExcelDate(value);
  if (!datePattern.test(iso)) return null;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
};

const numericValue = (value, label, { optional = false, integer = false, max = Infinity, decimals } = {}) => {
  if (text(value) === '') {
    if (optional) return null;
    throw new InvariantError(`${label} wajib diisi`);
  }
  let input = text(value);
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(input)) input = input.replaceAll('.', '').replace(',', '.');
  else if (/^\d+,\d+$/.test(input)) input = input.replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(input) || (decimals !== undefined && (input.split('.')[1] || '').length > decimals)) {
    throw new InvariantError(`${label} harus ${integer ? 'bilangan bulat nonnegatif' : `angka nonnegatif${decimals === undefined ? '' : ` dengan maksimal ${decimals} angka di belakang koma`}`}`);
  }
  const number = Number(input);
  if (!Number.isFinite(number) || number < 0 || number > max || (integer && !Number.isInteger(number))) {
    throw new InvariantError(`${label} harus ${integer ? 'bilangan bulat ' : 'angka '}antara 0 dan ${max === Infinity ? 'batas yang diizinkan' : max}`);
  }
  return number;
};

const addCandidate = (map, identifier, sku) => {
  const key = text(identifier).toLowerCase();
  if (!key || !sku) return;
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(sku);
};

const analyzeFile = async (file) => {
  const raw = await parseTabularFile(file, { requiredColumns: REQUIRED_COLUMNS, aliases: ALIASES, allSheets: true });
  const identifiers = [...new Set(raw.map((row) => text(row.produk)).filter(Boolean))];
  const references = await repository.findReferences(identifiers);
  const candidates = new Map();
  const productsBySku = new Map(references.products.map((product) => [product.sku, product]));
  const directSkuMap = new Map(references.products.map((product) => [product.sku.toLowerCase(), product.sku]));
  const historicalPrices = new Map();
  references.priceHistory.forEach((price) => {
    const key = `${price.sku}|${price.periode}`;
    if (!historicalPrices.has(key)) historicalPrices.set(key, new Set());
    historicalPrices.get(key).add(Number(price.harga));
  });
  references.products.forEach((product) => {
    addCandidate(candidates, product.sku, product.sku);
    addCandidate(candidates, product.nama, product.sku);
  });
  references.mappings.forEach((mapping) => addCandidate(candidates, mapping.identifier, mapping.sku));
  const channels = new Map(references.channels.map((channel) => [channel.kanal.toLowerCase().replace(/\s+/g, ''), channel.kanal]));
  const periods = [...new Set(raw.map((row) => dateValue(row.periode_mulai)).filter(Boolean).map((date) => date.slice(0, 7)))];
  const existing = new Set((await repository.findExistingKeys(periods)).map(keyOf));
  const filename = path.basename(file.originalname || 'metrik-marketplace').slice(0, 180);
  const sourceNames = [...new Set(raw.map((row) => row.sheet ? `${filename}[${row.sheet}]`.slice(0, 200) : filename))];
  const sourceRows = await repository.findSourceRows(sourceNames);
  const sourceMap = new Map(sourceRows.map((row) => [`${row.berkas}|${row.baris_excel}`, row]));
  const seen = new Set();
  const rows = raw.map((row) => {
    const result = { rowNumber: row.rowNumber, sheet: row.sheet, identifier: text(row.produk), status: 'invalid', reason: null };
    try {
      const periodeMulai = dateValue(row.periode_mulai);
      const periodeAkhir = dateValue(row.periode_akhir);
      if (!periodeMulai || !periodeAkhir || periodeAkhir < periodeMulai || periodeAkhir.slice(0, 7) !== periodeMulai.slice(0, 7)) {
        throw new InvariantError('Periode mulai/akhir harus tanggal valid dalam bulan yang sama');
      }
      const kanal = channels.get(text(row.kanal).toLowerCase().replace(/\s+/g, ''));
      if (!kanal) throw new InvariantError('Kanal marketplace tidak terdaftar');
      const matches = candidates.get(result.identifier.toLowerCase());
      if (!matches || !matches.size) throw new InvariantError('Produk/SKU tidak ditemukan di katalog atau mapping');
      const hargaTayang = numericValue(row.harga_tayang, 'Harga tayang', { optional: true, max: 999999999999.99, decimals: 2 });
      const impresi = numericValue(row.impresi, 'Impresi', { integer: true, max: INT_MAX });
      const klik = numericValue(row.klik, 'Klik', { integer: true, max: INT_MAX });
      const pesanan = numericValue(row.pesanan, 'Pesanan', { integer: true, max: INT_MAX });
      const rating = numericValue(row.rating, 'Rating', { optional: true, max: 5, decimals: 2 });
      if (rating !== null && rating < 1) throw new InvariantError('Rating harus antara 1 dan 5');
      const jumlahUlasan = numericValue(row.jumlah_ulasan, 'Jumlah ulasan', { optional: true, integer: true, max: INT_MAX });
      const priceMatches = hargaTayang === null ? [] : [...matches].filter((sku) => {
        const product = productsBySku.get(sku);
        const history = historicalPrices.get(`${sku}|${periodeMulai.slice(0, 7)}`);
        return (product && product.harga_jual_online != null && Number(product.harga_jual_online) === hargaTayang)
          || (history && history.has(hargaTayang));
      });
      const source = sourceMap.get(`${row.sheet ? `${filename}[${row.sheet}]`.slice(0, 200) : filename}|${row.rowNumber}`);
      const sourceMatches = source && source.periode === periodeMulai.slice(0, 7)
        && source.periode_mulai === periodeMulai && source.periode_akhir === periodeAkhir
        && source.kanal === kanal && Number(source.impresi) === impresi
        && Number(source.klik) === klik && Number(source.pesanan) === pesanan
        && Number(source.harga_tayang) === Number(hargaTayang) && matches.has(source.sku);
      const directSku = directSkuMap.get(result.identifier.toLowerCase());
      let resolved = [];
      if (directSku) resolved = [directSku];
      else if (matches.size === 1) resolved = [...matches];
      else if (priceMatches.length === 1) resolved = priceMatches;
      else if (sourceMatches) resolved = [source.sku];
      if (resolved.length !== 1) throw new InvariantError('Produk ambigu; gunakan SKU yang tepat');
      const [sku] = resolved;
      const metric = { ...result, periode: periodeMulai.slice(0, 7), periodeMulai, periodeAkhir, kanal, sku, impresi, klik, pesanan, rating, jumlahUlasan, hargaTayang,
        aturanSku: result.identifier.toUpperCase() === sku.toUpperCase() ? 'SKU langsung' : 'Nama/mapping produk', skuInferred: result.identifier.toUpperCase() !== sku.toUpperCase() };
      const key = keyOf(metric);
      if (seen.has(key)) return { ...metric, status: 'duplicate', reason: 'Duplikat periode, kanal, dan SKU dalam file' };
      seen.add(key);
      if (existing.has(key)) return { ...metric, status: 'duplicate', reason: 'Metrik periode, kanal, dan SKU sudah tersimpan' };
      return { ...metric, status: 'valid' };
    } catch (error) {
      return { ...result, reason: error.message };
    }
  });
  return { total: rows.length, valid: rows.filter((row) => row.status === 'valid').length,
    invalid: rows.filter((row) => row.status === 'invalid').length,
    duplicate: rows.filter((row) => row.status === 'duplicate').length, rows };
};

const previewImport = (file) => analyzeFile(file);

const commitImport = async (file) => {
  const preview = await analyzeFile(file);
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
