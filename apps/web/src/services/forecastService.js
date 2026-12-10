import api from './api';
import { extractError } from '../utils/apiError';

export const syncActiveForecasts = async () => {
  try {
    const { data } = await api.post('/forecasts/sync', {}, { timeout: 310000 });
    if (data?.status !== 'success' || data.data?.status !== 'success') throw new Error(data?.message || 'Sinkronisasi prediksi gagal.');
    return data.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal menjalankan model ML Service.'), { cause: error });
  }
};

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

export const currentForecastMonth = () => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year').value;
  const month = parts.find((part) => part.type === 'month').value;
  return `${year}-${month}`;
};

// GET /api/forecasts berisi prediksi harian model aktif. Ambil tepat satu
// bulan untuk setiap SKU, lalu jumlahkan kuantitas dan buffer operasionalnya.
export const fetchActiveMonthlyForecasts = async ({ skus, month }) => {
  const [year, monthNumber] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(days).padStart(2, '0')}`;
  try {
    const modelsResponse = await api.get('/forecasts/models');
    if (modelsResponse.data?.status !== 'success') throw new Error('Format model aktif tidak sesuai.');
    const model = modelsResponse.data.data?.modelAktif;
    if (!model) return { model: null, month, from, to, items: [] };

    const responses = await Promise.all(skus.map((sku) => api.get('/forecasts', {
      params: { runId: model.runId, sku, from, to, granularitas: 'harian', limit: days },
    })));
    const items = responses.map((response, index) => {
      const payload = response.data;
      if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
        throw new Error('Format data forecast tidak sesuai.');
      }
      const rows = payload.data;
      // Jangan tampilkan angka sebulan bila hari prediksinya tidak lengkap.
      if (Number(payload.meta?.total) !== days || rows.length !== days
        || new Set(rows.map((row) => String(row.periode).slice(0, 10))).size !== days
        || rows.some((row) => !Number.isFinite(Number(row.qtyPrediksi)))) return null;
      const hasBounds = rows.every((row) => row.qtyBawah != null && row.qtyAtas != null);
      return {
        sku: skus[index], nama: rows[0].nama, satuanStok: rows[0].satuanStok,
        qtyPrediksi: rows.reduce((sum, row) => sum + Number(row.qtyPrediksi), 0),
        qtyBawah: hasBounds ? rows.reduce((sum, row) => sum + Number(row.qtyBawah), 0) : null,
        qtyAtas: hasBounds ? rows.reduce((sum, row) => sum + Number(row.qtyAtas), 0) : null,
      };
    }).filter(Boolean);
    return { model, month, from, to, items };
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat prediksi model aktif.'), { cause: error });
  }
};

export const fetchStockProjection = async () => {
  try {
    const limit = 200;
    let offset = 0;
    let total = Infinity;
    const eligible = [];
    while (offset < total && eligible.length < 5) {
      const { data: payload } = await api.get('/forecasts/stock-projection', {
        params: { limit, offset },
      });
      if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
        throw new Error('Format proyeksi stok tidak sesuai.');
      }
      eligible.push(...payload.data.filter((item) =>
        Number(item.stokSaatIni) > 0 && Number(item.estimasiHariHabis) > 0,
      ));
      total = Number(payload.meta?.total ?? offset + payload.data.length);
      if (payload.data.length === 0) break;
      offset += payload.data.length;
    }
    return eligible.slice(0, 5);
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat proyeksi stok.'), { cause: error });
  }
};
