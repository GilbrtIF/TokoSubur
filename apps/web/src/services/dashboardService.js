import api from './api';
import { extractError } from '../utils/apiError';

/**
 * Ringkasan Dashboard. Kontrak: GET /api/dashboard/summary
 * Query opsional: from, to (YYYY-MM-DD), kanal.
 * Tanpa from/to, Back-End memakai 30 hari terakhir sampai tanggal penjualan terakhir.
 */
export const fetchDashboardSummary = async ({ from, to, kanal } = {}) => {
  const params = {};
  if (from) params.from = from;
  if (to) params.to = to;
  if (kanal && kanal !== 'All') params.kanal = kanal;

  let payload;
  try {
    const response = await api.get('/dashboard/summary', { params });
    payload = response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat ringkasan dashboard.'), { cause: error });
  }

  if (payload?.status !== 'success' || !payload.data?.cards) {
    throw new Error(
      payload?.message || 'Format response ringkasan dashboard tidak sesuai.',
    );
  }

  return payload.data;
};

/** Mengambil seluruh halaman dari endpoint berpaginasi (limit maksimum API = 200). */
export const fetchAllPages = async (path, params = {}) => {
  const limit = 200;
  const rows = [];
  let offset = 0;
  let total = Infinity;

  while (offset < total) {
    const response = await api.get(path, { params: { ...params, limit, offset } });
    const batch = Array.isArray(response.data?.data) ? response.data.data : [];
    rows.push(...batch);
    total = Number(response.data?.meta?.total ?? rows.length);
    if (batch.length < limit) break;
    offset += limit;
  }

  return rows;
};
