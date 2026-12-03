/**
 * Mengambil pesan error yang dapat dibaca pengguna dari error axios.
 * Prioritas: message dari Back-End -> pesan jaringan/timeout -> fallback.
 */
export const extractError = (error, fallback = 'Terjadi kesalahan.') => {
  const apiMessage = error?.response?.data?.message;
  if (apiMessage) return apiMessage;
  if (error?.code === 'ERR_NETWORK') {
    return 'Tidak dapat terhubung ke server. Pastikan Back-End berjalan.';
  }
  if (error?.code === 'ECONNABORTED') return 'Server terlalu lama merespons. Coba lagi.';
  return fallback;
};
