// Data contoh Dashboard (mock) mengikuti desain Figma.
// TODO: ganti dengan data asli dari API
//   - kartu stok  : GET /api/stocks/summary
//   - penjualan   : GET /api/analytics/...
// Aturan dari Project Plan: angka harus sama dengan Inventory dan Transaction.

export const PERIODS = [
  { key: 'all', label: 'All' },
  { key: 'month', label: 'Month' },
  { key: 'quarter', label: 'Quarter' },
  { key: 'year', label: 'Year' },
];

// Basis data (periode All / Year)
const BASE = {
  omzet: 22700000,
  unit: 186,
  transaksi: 4829,
  skuKritis: 18,
  delta: { omzet: 14, unit: 8.2, transaksi: -3.4 },
  channels: [
    { key: 'offline', name: 'Offline', revenue: 2300000, growth: 8, orders: 484, color: '#C6F25E' },
    { key: 'tokopedia', name: 'Tokopedia', revenue: 8200000, growth: 45, orders: 1738, color: '#059669' },
    { key: 'shopee', name: 'Shopee', revenue: 6800000, growth: 29, orders: 1448, color: '#EA580C' },
    { key: 'tiktok', name: 'TikTok Shop', revenue: 5400000, growth: 22, orders: 1159, color: '#111111' },
  ],
  forecast: [
    { name: 'NPK Phonska', pct: 30 },
    { name: 'Insektisida Regent', pct: 18 },
    { name: 'Benih Inpari 32', pct: 5 },
    { name: 'Pupuk Urea 50 kg', pct: -4 },
    { name: 'Sprayer 16 L', pct: -12 },
  ],
  topProducts: [
    { name: 'Pupuk Urea 50 kg', units: 420 },
    { name: 'NPK Phonska', units: 330 },
    { name: 'Benih Inpari 32', units: 218 },
    { name: 'Insektisida Regent', units: 160 },
    { name: 'Sprayer 16 L', units: 88 },
  ],
};

const MONTHS = ['AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL'];
const ONLINE = [5.2, 6.1, 7.4, 8.0, 9.6, 10.4, 12.1, 13.0, 15.9, 18.2, 20.6, 22.1].map((v) => v * 1e6);
const OFFLINE = [1.1, 1.3, 1.2, 1.5, 1.4, 1.6, 1.5, 1.7, 1.6, 1.8, 1.7, 1.9].map((v) => v * 1e6);
const WEEKS = ['M1', 'M2', 'M3', 'M4'];
const WEEK_ONLINE = [4.4, 5.1, 5.6, 6.0].map((v) => v * 1e6);
const WEEK_OFFLINE = [0.5, 0.6, 0.5, 0.7].map((v) => v * 1e6);

// Skala per periode (data contoh saja)
const SCALE = { all: 1, year: 1, quarter: 0.3, month: 0.1 };

// Bagi omzet online ke tiap marketplace sesuai porsinya (data contoh saja)
const ONLINE_CHANNELS = BASE.channels.filter((c) => c.key !== 'offline');
const ONLINE_TOTAL = ONLINE_CHANNELS.reduce((sum, c) => sum + c.revenue, 0);

function point(label, online, offline) {
  const row = { label, online, offline };
  ONLINE_CHANNELS.forEach((c) => {
    row[c.key] = Math.round((online * c.revenue) / ONLINE_TOTAL);
  });
  return row;
}

function trendFor(period) {
  if (period === 'month') return WEEKS.map((label, i) => point(label, WEEK_ONLINE[i], WEEK_OFFLINE[i]));
  const from = period === 'quarter' ? 9 : 0;
  return MONTHS.slice(from).map((label, i) => point(label, ONLINE[from + i], OFFLINE[from + i]));
}

export function buildMockDashboard(period = 'all') {
  const k = SCALE[period] ?? 1;
  const round = (n) => Math.round(n * k);
  return {
    period,
    kpi: {
      omzet: round(BASE.omzet),
      unit: round(BASE.unit),
      transaksi: round(BASE.transaksi),
      skuKritis: BASE.skuKritis, // stok kritis tidak tergantung periode
      delta: BASE.delta,
    },
    trend: trendFor(period),
    channels: BASE.channels.map((c) => ({ ...c, revenue: round(c.revenue), orders: round(c.orders) })),
    forecast: BASE.forecast,
    topProducts: BASE.topProducts.map((p) => ({ ...p, units: round(p.units) })),
  };
}
