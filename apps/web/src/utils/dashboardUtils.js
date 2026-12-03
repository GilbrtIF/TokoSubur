const id = (n, digits = 1) => n.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: digits });

// 22700000 -> "Rp22,7 Juta"
export const formatOmzet = (n) => `Rp${id(n / 1e6)} Juta`;
// 8200000 -> "Rp8,2 Jt"
export const formatJt = (n) => `Rp${id(n / 1e6)} Jt`;
// 4829 -> "4.829"
export const formatNumber = (n) => n.toLocaleString('id-ID');
// 14 -> "+14%", -3.4 -> "-3,4%"
export const formatDelta = (n) => `${n > 0 ? '+' : ''}${id(n)}%`;

// Tanggal ala desain: "THURSDAY, 3 DECEMBER 2026"
export function formatToday(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .formatToParts(date)
    .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.weekday}, ${parts.day} ${parts.month} ${parts.year}`.toUpperCase();
}

// Unduh ringkasan Dashboard sebagai CSV
const BOM = String.fromCharCode(0xfeff);
const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export function downloadDashboardCsv(data, periodLabel) {
  const rows = [
    ['Ringkasan Dashboard', periodLabel],
    [],
    ['Metrik', 'Nilai'],
    ['Total Omzet', data.kpi.omzet],
    ['Unit Terjual', data.kpi.unit],
    ['Total Transaksi', data.kpi.transaksi],
    ['SKU Kritis', data.kpi.skuKritis],
    [],
    ['Kanal', 'Omzet', 'Pertumbuhan (%)', 'Pesanan'],
    ...data.channels.map((c) => [c.name, c.revenue, c.growth, c.orders]),
    [],
    ['Produk Terlaris', 'Unit'],
    ...data.topProducts.map((p) => [p.name, p.units]),
    [],
    ['Prediksi Kebutuhan', 'Perubahan (%)'],
    ...data.forecast.map((p) => [p.name, p.pct]),
  ];
  const csv = rows.map((r) => r.map(cell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([BOM + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ringkasan-dashboard.csv';
  a.click();
  URL.revokeObjectURL(url);
}
