import { channelColor } from './dashboardUtils';

// Data contoh Sales Analytics (mengikuti angka di Figma). Dipakai sampai halaman disambung ke API.
// Angka antar kartu belum saling cocok persis karena semuanya data dummy.

export const ANALYTICS_PERIODS = [
  { key: 'all', label: 'Nov 23 - Okt 26', months: 36 },
  { key: '12m', label: 'Nov 25 - Okt 26', months: 12 },
  { key: '6m', label: 'Mei 26 - Okt 26', months: 6 },
  { key: '3m', label: 'Agu 26 - Okt 26', months: 3 },
];

export const DEFAULT_ANALYTICS_PERIOD = 'all';

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];
const TOTAL_MONTHS = 36; // Nov 23 sampai Okt 26
const TOKOPEDIA_SHOPEE_START = 15; // Feb 25
const TIKTOK_START = 19; // Jun 25
const TOTAL_REVENUE_JUTA = 1406;
const TOTAL_UNITS = 34560;
const UNIT_PRICE = 9500; // pembagi kasar rupiah -> unit untuk grafik "Unit terjual"

const monthLabel = (index) => {
  const absolute = 10 + index; // 10 = Nov (indeks bulan), tahun dasar 2023
  const month = absolute % 12;
  const year = 2023 + Math.floor(absolute / 12);
  return `${MONTH_NAMES[month]} ${String(year).slice(2)}`;
};

const wobble = (i, seed) => 1 + Math.sin(i * 1.7 + seed) * 0.035 + Math.cos(i * 0.9 + seed * 2) * 0.02;
const round1000 = (n) => Math.round(n / 1000) * 1000;

const buildAllPoints = () =>
  Array.from({ length: TOTAL_MONTHS }, (_, i) => {
    const offline = 480000 + 770000 * (i / (TOTAL_MONTHS - 1)) ** 1.15;
    const tShopee = (i - TOKOPEDIA_SHOPEE_START) / (TOTAL_MONTHS - 1 - TOKOPEDIA_SHOPEE_START);
    const tTiktok = (i - TIKTOK_START) / (TOTAL_MONTHS - 1 - TIKTOK_START);
    return {
      label: monthLabel(i),
      offline: round1000(offline * wobble(i, 1)),
      tokopedia: i >= TOKOPEDIA_SHOPEE_START ? round1000((680000 + 120000 * tShopee) * wobble(i, 2)) : null,
      shopee: i >= TOKOPEDIA_SHOPEE_START ? round1000((690000 + 330000 * tShopee ** 1.1) * wobble(i, 3)) : null,
      tiktok: i >= TIKTOK_START ? round1000((410000 + 150000 * tTiktok) * wobble(i, 4)) : null,
    };
  });

const sumPoint = (p) => (p.offline || 0) + (p.tokopedia || 0) + (p.shopee || 0) + (p.tiktok || 0);

const MARKERS = [
  { label: monthLabel(TOKOPEDIA_SHOPEE_START), title: 'Tokopedia & Shopee', subtitle: '[mulai Feb 25]' },
  { label: monthLabel(TIKTOK_START), title: 'TikTok Shop', subtitle: '[mulai Jun 25]' },
];

// --- Kanal ---
const CHANNEL_BASE = [
  { key: 'offline', name: 'Offline Store', shortName: 'Offline', revenueJuta: 140.6, units: 4838, margin: 30.2 },
  { key: 'tokopedia', name: 'Tokopedia', shortName: 'Tokopedia', revenueJuta: 506.2, units: 11405, margin: 25.8 },
  { key: 'shopee', name: 'Shopee', shortName: 'Shopee', revenueJuta: 421.8, units: 10022, margin: 23.6 },
  { key: 'tiktok', name: 'TikTok Shop', shortName: 'TikTok Shop', revenueJuta: 337.4, units: 8295, margin: 11.4 },
];

// --- Kategori ---
const CATEGORY_BASE = [
  { name: 'Insektisida', color: '#3B2F8F', revenueJuta: 490.2, margin: 30 },
  { name: 'Pupuk', color: '#7C83F5', revenueJuta: 364.2, margin: 29.4 },
  { name: 'Herbisida', color: '#F59E0B', revenueJuta: 206.8, margin: 25.5 },
  { name: 'Fungisida', color: '#FACC15', revenueJuta: 173.4, margin: 26.7 },
  { name: 'Nutrisi dan ZPT', color: '#A16207', revenueJuta: 133.2, margin: 30 },
  { name: 'Perlengkapan', color: '#78350F', revenueJuta: 38.2, margin: 25 },
];

// --- Performa marketplace ---
const MARKETPLACE_BASE = [
  { name: 'Shopee', impresi: 1360418, klik: 33110, pesanan: 1306 },
  { name: 'Tokopedia', impresi: 616101, klik: 14876, pesanan: 485 },
  { name: 'TikTok Shop', impresi: 1164307, klik: 29577, pesanan: 1157 },
];

const LOW_CONVERSION_BASE = [
  { name: 'E-Trek anti rayap', sku: 'FTREKKCI', klik: 5119, pesanan: 170 },
  { name: 'MKP Pak Tani', sku: 'MKP1', klik: 3435, pesanan: 126 },
  { name: 'Kovin Plus 80P', sku: 'KOVINPLUS', klik: 3257, pesanan: 110 },
  { name: 'Bionik 400 EC', sku: 'BIONK400', klik: 1415, pesanan: 51 },
  { name: 'CN-G Kalsium Nitrat', sku: 'CNGI', klik: 1275, pesanan: 45 },
  { name: 'Roundup 486 SL', sku: 'RNDUP486', klik: 1190, pesanan: 42 },
  { name: 'Decis 25 EC', sku: 'DECIS25', klik: 1102, pesanan: 38 },
  { name: 'Antracol 70 WP', sku: 'ANTRACOL', klik: 980, pesanan: 33 },
  { name: 'Curacron 500 EC', sku: 'CURACRON', klik: 912, pesanan: 31 },
  { name: 'Gandasil D', sku: 'GANDASILD', klik: 855, pesanan: 29 },
];

// --- Peringkat produk: 20 baris contoh (dari 177 SKU terjual) ---
const TOTAL_SKU_SOLD = 177;
const TOTAL_SKU_ACTIVE = 186;
const RANKING_ROWS = [
  { name: 'MKP Pak Tani', sku: 'MKP1', category: 'Pupuk', units: 1302, revenue: 89400000, shift: 1 },
  { name: 'Emkapee Maxxi Agri', sku: 'EMKAFEI', category: 'Pupuk', units: 1105, revenue: 68300000, shift: -1 },
  { name: 'Metazeb 80 WP', sku: 'METAZEB', category: 'Fungisida', units: 323, revenue: 53600000, shift: 2 },
  { name: 'KCL Curah', sku: 'KCL', category: 'Pupuk', units: 4025, revenue: 52700000, shift: -1 },
  { name: 'Balistic 50 SC', sku: 'BLSTIC', category: 'Insektisida', units: 782, revenue: 44700000, shift: -1 },
  { name: 'Regent 50 SC 100 ml', sku: 'REGENT50-1', category: 'Insektisida', units: 466, revenue: 44400000, shift: 3 },
  { name: 'Urea Pusri 5 kg', sku: 'UREAPUSR-1', category: 'Pupuk', units: 725, revenue: 38700000, shift: -3 },
  { name: 'Roundup 486 SL 100 ml', sku: 'ROUNDUP4-1', category: 'Herbisida', units: 389, revenue: 34300000, shift: 0 },
  { name: 'Antracol 70 WP 100 ml', sku: 'ANTRACOL-1', category: 'Fungisida', units: 399, revenue: 30800000, shift: 1 },
  { name: 'ZA Petro 5 kg', sku: 'ZAPETRO-1', category: 'Pupuk', units: 585, revenue: 28100000, shift: -1 },
  { name: 'Curacron 500 EC 100 ml', sku: 'CURACRON-1', category: 'Insektisida', units: 258, revenue: 25700000, shift: 2 },
  { name: 'Gandasil D 100 ml', sku: 'GANDASIL-1', category: 'Nutrisi dan ZPT', units: 723, revenue: 23800000, shift: 1 },
  { name: 'Sprayer 16 L Standar', sku: 'SPRAYER1-1', category: 'Perlengkapan', units: 261, revenue: 22200000, shift: -1 },
  { name: 'Decis 25 EC 100 ml', sku: 'DECIS25E-1', category: 'Insektisida', units: 225, revenue: 20700000, shift: 2 },
  { name: 'Gramoxone 276 SL 100 ml', sku: 'GRAMOXON-1', category: 'Herbisida', units: 328, revenue: 19500000, shift: -1 },
  { name: 'Prevathon 50 SC 100 ml', sku: 'PREVATHO-1', category: 'Insektisida', units: 177, revenue: 18400000, shift: 1 },
  { name: 'NPK Mutiara 5 kg', sku: 'NPKMUTIA-1', category: 'Pupuk', units: 293, revenue: 17400000, shift: -2 },
  { name: 'Rafter 480 SL 100 ml', sku: 'RAFTER48-1', category: 'Herbisida', units: 310, revenue: 16500000, shift: 3 },
  { name: 'Dithane M-45 100 ml', sku: 'DITHANEM-1', category: 'Fungisida', units: 185, revenue: 15700000, shift: -3 },
  { name: 'SP-36 5 kg', sku: 'SP36-1', category: 'Pupuk', units: 278, revenue: 15000000, shift: 0 },
];

const RANKING_BASE = RANKING_ROWS.map((row, index) => ({
  ...row,
  rank: index + 1,
  contribution: (row.revenue / (TOTAL_REVENUE_JUTA * 1e6)) * 100,
}));
const ALL_POINTS = buildAllPoints();
const ALL_SUM = ALL_POINTS.reduce((s, p) => s + sumPoint(p), 0);

const percentOf = (part, total) => (total > 0 ? (part / total) * 100 : 0);

export function buildMockSalesAnalytics(periodKey = DEFAULT_ANALYTICS_PERIOD) {
  const period = ANALYTICS_PERIODS.find((p) => p.key === periodKey) ?? ANALYTICS_PERIODS[0];
  const points = ALL_POINTS.slice(TOTAL_MONTHS - period.months);
  const factor = points.reduce((s, p) => s + sumPoint(p), 0) / ALL_SUM; // porsi omzet periode ini
  const scale = (n) => Math.round(n * factor);

  const channelRevenueTotal = CHANNEL_BASE.reduce((s, c) => s + c.revenueJuta, 0);
  const channelUnitTotal = CHANNEL_BASE.reduce((s, c) => s + c.units, 0);
  const channels = CHANNEL_BASE.map((c) => ({
    ...c,
    color: channelColor(c.shortName), // palet sama dengan Dashboard (utils/dashboardUtils.js)
    revenueJuta: Number((c.revenueJuta * factor).toFixed(1)),
    units: scale(c.units),
    revenuePct: percentOf(c.revenueJuta, channelRevenueTotal),
    unitsPct: percentOf(c.units, channelUnitTotal),
  }));

  const categoryTotal = CATEGORY_BASE.reduce((s, c) => s + c.revenueJuta, 0);
  const categories = CATEGORY_BASE.map((c) => ({
    ...c,
    revenueJuta: Number((c.revenueJuta * factor).toFixed(1)),
    pct: percentOf(c.revenueJuta, categoryTotal),
  }));

  const marketplaceRows = MARKETPLACE_BASE.map((r) => {
    const impresi = scale(r.impresi);
    const klik = scale(r.klik);
    const pesanan = scale(r.pesanan);
    return { ...r, impresi, klik, pesanan, ctr: percentOf(klik, impresi), konversi: percentOf(pesanan, klik) };
  });
  const sum = (key) => marketplaceRows.reduce((s, r) => s + r[key], 0);

  const lowRows = LOW_CONVERSION_BASE.map((r) => {
    const klik = scale(r.klik);
    const pesanan = scale(r.pesanan);
    return { ...r, klik, pesanan, konversi: percentOf(pesanan, klik) };
  });

  const skuSold = factor === 1 ? TOTAL_SKU_SOLD : Math.max(60, Math.round(TOTAL_SKU_SOLD * (0.55 + 0.45 * factor)));
  const ranking = RANKING_BASE.map((r) => ({
    ...r,
    units: scale(r.units),
    revenue: scale(r.revenue),
  }));

  return {
    period,
    kpi: {
      marginBersih: { value: 28.6, delta: 1.4 },
      rataRataTransaksi: { value: 98000, delta: -1.7 },
      skuTerjual: { value: skuSold, total: TOTAL_SKU_ACTIVE },
      porsiOnline: { value: 13.8, delta: 8.7 },
    },
    trend: {
      points: points.map((p) => ({
        ...p,
        // versi "Unit terjual": omzet dibagi harga rata-rata kasar
        offlineUnit: p.offline == null ? null : Math.round(p.offline / UNIT_PRICE),
        tokopediaUnit: p.tokopedia == null ? null : Math.round(p.tokopedia / UNIT_PRICE),
        shopeeUnit: p.shopee == null ? null : Math.round(p.shopee / UNIT_PRICE),
        tiktokUnit: p.tiktok == null ? null : Math.round(p.tiktok / UNIT_PRICE),
      })),
      markers: MARKERS.filter((m) => points.some((p) => p.label === m.label)),
      totalOmzetJuta: Number((TOTAL_REVENUE_JUTA * factor).toFixed(0)),
      totalUnit: scale(TOTAL_UNITS),
      growthOmzet: 21.4,
      growthUnit: 12.8,
    },
    channels,
    categories,
    marketplace: {
      impresi: sum('impresi'),
      klik: sum('klik'),
      pesanan: sum('pesanan'),
      ctr: percentOf(sum('klik'), sum('impresi')),
      konversi: percentOf(sum('pesanan'), sum('klik')),
      rows: marketplaceRows,
    },
    lowConversion: { median: 3.67, rows: lowRows },
    ranking,
  };
}