// Alasan selisih stok (dropdown di tabel opname).
// Harus identik dengan ALLOWED_ALASAN_SELISIH di Back-End (stockValidator.js).
export const REASONS = ['Lengkap', 'Rusak', 'Belum dicatat', 'Pecah/susut', 'Lainnya'];

// baris kosong dihitung "tidak diopname"; selisih = fisik - sistem
export const getDiff = (item, physical) => (physical === '' ? null : Number(physical) - item.stock);
