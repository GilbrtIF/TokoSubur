const withComma = (value, digits = 1) => Number(value).toFixed(digits).replace('.', ',');

export const formatNumberId = (value) => Number(value || 0).toLocaleString('id-ID');

// 1406 (juta) - 'Rp1.406 Juta'
export const formatRupiahJuta = (jutaValue) =>
  `Rp${Number(jutaValue || 0).toLocaleString('id-ID', { maximumFractionDigits: 1 })} Juta`;

// 98000 - 'Rp98,0 rb'; 89400000 - 'Rp89,4 juta'; di bawah seribu ditulis penuh.
export const formatRupiahShort = (value) => {
  const n = Number(value || 0);
  if (Math.abs(n) >= 1e6) return `Rp${withComma(n / 1e6)} juta`;
  if (Math.abs(n) >= 1e3) return `Rp${withComma(n / 1e3)} rb`;
  return `Rp${n.toLocaleString('id-ID')}`;
};

export const formatRupiahFull = (value) => `Rp${Number(value || 0).toLocaleString('id-ID')}`;

// 28.6 - '28,6 %' (gaya KPI); 3.8 - '3,80%' dipakai formatPercent dengan digits.
export const formatPercent = (value, digits = 1) => `${withComma(value, digits)}%`;
export const formatPercentSpaced = (value, digits = 1) => `${withComma(value, digits)} %`;

// +1.4 - '+1,4 poin'
export const formatPoin = (value) => `${value > 0 ? '+' : ''}${withComma(value, 1)} poin`;

// 21.4 - '+21,4%', -1.7 - '-1,7%'
export const formatDeltaPercent = (value) => `${value > 0 ? '+' : ''}${withComma(value, 1)}%`;

// Sumbu Y grafik tren: 300000 - '300K', 1200000 - '1.2M'. Di bawah seribu ditulis penuh.
export const formatAxisShort = (value) => {
  const n = Number(value || 0);
  if (n === 0) return '0';
  if (Math.abs(n) >= 1e6) return `${Number((n / 1e6).toFixed(1))}M`;
  if (Math.abs(n) >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(Math.round(n));
};

export const readableTextColor = (hex) => {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#111111' : '#FFFFFF';
};

export const buildPageList = (current, total) => {
  if (total <= 6) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3].forEach((p) => pages.add(p));
  if (current >= total - 2) [total - 1, total - 2].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const result = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) result.push('…');
    result.push(page);
  });
  return result;
};

const csvCell = (value) => {
  const text = String(value ?? '');
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// Mengunduh peringkat produk sebagai CSV (BOM agar Excel membaca UTF-8 dengan benar).
export const downloadRankingCsv = (ranking, filename = 'peringkat-produk.csv') => {
  const header = ['Peringkat', 'SKU', 'Produk', 'Kategori', 'Unit', 'Omzet (Rp)', 'Kontribusi (%)', 'Pergeseran'];
  const rows = ranking.map((row) => [
    row.rank,
    row.sku,
    row.name,
    row.category,
    row.units,
    row.revenue,
    withComma(row.contribution, 1),
    row.shift,
  ]);
  const csv = [header, ...rows].map((line) => line.map(csvCell).join(',')).join('\n');
  const blob = new Blob([String.fromCharCode(0xfeff), csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};