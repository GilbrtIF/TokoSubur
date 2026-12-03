import { buildMockDashboard } from '../utils/mockDashboard';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Selama API belum tersambung, pakai data contoh.
// Mengembalikan null kalau periode tidak punya data (ditampilkan sebagai pesan, bukan error).
// TODO: ganti dengan api.get('/stocks/summary') dan api.get('/analytics/...')
export async function getDashboardData(period = 'all') {
  await wait(350);
  return buildMockDashboard(period);
}
