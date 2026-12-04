import api from './api';
import { extractError } from '../utils/apiError';

/**
 * Perubahan permintaan: prediksi 30 hari vs aktual 30 hari per SKU.
 * Kontrak: GET /api/forecasts/demand-changes (query direction, search, limit).
 * Hasil diurutkan dari perubahan persentase terbesar. Kosong bila belum ada model aktif.
 */
export const fetchDemandChanges = async ({ limit = 5, direction = 'semua' } = {}) => {
  let payload;
  try {
    const response = await api.get('/forecasts/demand-changes', { params: { limit, direction } });
    payload = response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat prediksi kebutuhan produk.'), { cause: error });
  }

  if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
    throw new Error(payload?.message || 'Format response prediksi tidak sesuai.');
  }

  return payload.data;
};
