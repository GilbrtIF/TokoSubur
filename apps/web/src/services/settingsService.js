import api from './api';
import { extractError } from '../utils/apiError';

/**
 * Daftar pengaturan reorder. Kontrak: GET /api/settings/reorder
 * Query: search, kategori, limit, offset.
 */
export const fetchReorderSettings = async ({ search = '', limit = 20, offset = 0 } = {}) => {
  const params = { limit, offset };
  if (search.trim()) params.search = search.trim();

  try {
    const response = await api.get('/settings/reorder', { params });
    const payload = response.data;

    if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
      throw new Error(payload?.message || 'Format response pengaturan tidak sesuai.');
    }

    return {
      data: payload.data,
      meta: {
        limit: Number(payload.meta?.limit ?? limit),
        offset: Number(payload.meta?.offset ?? offset),
        total: Number(payload.meta?.total ?? payload.data.length),
      },
    };
  } catch (error) {
    throw new Error(extractError(error, error.message), { cause: error });
  }
};

/**
 * Ubah pengaturan reorder satu SKU. Kontrak: PUT /api/settings/reorder/:sku
 * Field: stokMinimumManual (null = otomatis), titikPesanUlang, stokPengaman, leadTimeHari.
 */
export const updateReorderSetting = async (sku, fields) => {
  try {
    const response = await api.put(`/settings/reorder/${encodeURIComponent(sku)}`, fields);
    return response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal menyimpan pengaturan.'), { cause: error });
  }
};
