import { formatRupiah } from './transactionUtils';

// Rentang periode di dashboard. Data bersifat historis, jadi rentang dihitung mundur dari
// tanggal penjualan terakhir yang ada di database (periode.to dari /dashboard/summary).
export const PERIODS = [
  { key: '1D', label: '1D', days: 1, trendDays: 7, granularity: 'harian' },
  { key: 'Month', label: 'Month', days: 30, trendDays: 30, granularity: 'harian' },
  { key: 'Quarter', label: 'Quarter', days: 90, trendDays: 90, granularity: 'mingguan' },
  { key: 'Year', label: 'Year', days: 365, trendDays: 365, granularity: 'bulanan' },
];

export const DEFAULT_PERIOD_KEY = 'Month';

// 'YYYY-MM-DD' digeser sejumlah hari (UTC, supaya tidak terpengaruh zona waktu browser).
export const shiftDate = (iso, deltaDays) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export const formatPeriodLabel = (iso, granularity) => {
  if (!iso) return '';
  const [year, month, day] = String(iso).slice(0, 10).split('-');
  if (granularity === 'bulanan') return `${MONTHS[Number(month) - 1]} ${year.slice(2)}`;
  return `${day}/${month}`;
};

const decimal = (value) => value.toFixed(1).replace('.', ',');

// Rp12,3 Juta / Rp1,2 Miliar; di bawah 1 juta ditulis penuh.
export const formatCompactRupiah = (value) => {
  const n = Number(value || 0);
  if (Math.abs(n) >= 1e9) return `Rp${decimal(n / 1e9)} Miliar`;
  if (Math.abs(n) >= 1e6) return `Rp${decimal(n / 1e6)} Juta`;
  return formatRupiah(n);
};

// 5400 -> 5,4K; di bawah 1000 ditulis penuh.
export const formatCompactNumber = (value) => {
  const n = Number(value || 0);
  if (Math.abs(n) >= 1000) return `${decimal(n / 1000)}K`;
  return n.toLocaleString('id-ID');
};

// Label sumbu Y grafik: 1.500.000 -> 1,5jt, 25.000 -> 25rb.
export const formatAxisRupiah = (value) => {
  const n = Number(value || 0);
  if (Math.abs(n) >= 1e6) return `${Number((n / 1e6).toFixed(1))}jt`;
  if (Math.abs(n) >= 1e3) return `${Math.round(n / 1e3)}rb`;
  return String(n);
};

// 14.2 -> '+14,2%'; null (periode sebelumnya 0) -> undefined agar badge tidak tampil.
export const formatGrowthBadge = (growth) => {
  if (growth === null || growth === undefined) return undefined;
  const rounded = Math.round(growth * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${String(rounded).replace('.', ',')}%`;
};

export const growthBadgeType = (growth) => (growth !== null && growth !== undefined && growth < 0 ? 'danger' : 'success');

export const truncate = (text, max = 16) => {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

const CHANNEL_COLORS = {
  Offline: '#C6F25E',
  Shopee: '#111827',
  Tokopedia: '#6B8E23',
  'TikTok Shop': '#9CA3AF',
};
const FALLBACK_COLORS = ['#111827', '#C6F25E', '#6B8E23', '#9CA3AF', '#D1D5DB'];

export const channelColor = (kanal, index = 0) =>
  CHANNEL_COLORS[kanal] || FALLBACK_COLORS[index % FALLBACK_COLORS.length];

export const RANK_COLORS = ['#111827', '#374151', '#6B7280', '#9CA3AF', '#C6F25E'];
