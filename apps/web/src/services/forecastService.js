import api from './api';
import { extractError } from '../utils/apiError';

export const syncActiveForecasts = async () => {
  try {
    const { data } = await api.post('/forecasts/sync', {}, { timeout: 310000 });
    if (data?.status !== 'success' || data.data?.status !== 'success') {
      throw new Error(data?.message || 'Sinkronisasi prediksi gagal.');
    }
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

export const currentForecastMonth = (referenceDate = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit',
  }).formatToParts(referenceDate);
  const year = Number(parts.find((part) => part.type === 'year').value);
  const month = Number(parts.find((part) => part.type === 'month').value);
  // Target prediksi 1 bulan ke depan adalah bulan kalender berikutnya (mis. Des 2026 -> Jan 2027).
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
};

<<<<<<< HEAD
const toMonthlyItem = (sku, row) => {
  if (!row || !Number.isFinite(Number(row.qtyPrediksi))) return null;
  const hasBounds = row.qtyBawah != null && row.qtyAtas != null;
  return {
    sku,
    nama: row.nama,
    satuanStok: row.satuanStok,
    qtyPrediksi: Number(row.qtyPrediksi),
    qtyBawah: hasBounds ? Number(row.qtyBawah) : null,
    qtyAtas: hasBounds ? Number(row.qtyAtas) : null,
    granularitas: 'bulanan',
    periode: String(row.periode).slice(0, 7),
  };
};

// GET /api/forecasts: prioritaskan agregasi prediksi harian lengkap untuk bulan target,
// lalu fallback ke granularitas 'bulanan' (bulan target atau bulan bulanan terakhir yang tersedia).
=======
// Gunakan total bulanan model aktif, atau jumlahkan satu bulan penuh prediksi harian.
>>>>>>> 34e2595bcf95c24fec64db44f93caaf8a57f1b8d
export const fetchActiveMonthlyForecasts = async ({ skus, month }) => {
  const [year, monthNumber] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(days).padStart(2, '0')}`;

  try {
    const modelsResponse = await api.get('/forecasts/models');
    if (modelsResponse.data?.status !== 'success') {
      throw new Error('Format model aktif tidak sesuai.');
    }
    const model = modelsResponse.data.data?.modelAktif;
    if (!model) {
      return {
        model: null,
        month,
        resolvedMonth: month,
        granularitas: null,
        isFallbackPeriod: false,
        from,
        to,
        items: [],
      };
    }

<<<<<<< HEAD
    // 1. Coba baca prediksi harian lengkap untuk bulan target.
    const dailyResponses = await Promise.all(
      skus.map((sku) =>
        api.get('/forecasts', {
          params: { runId: model.runId, sku, from, to, granularitas: 'harian', limit: days },
        }),
      ),
    );

    const itemBySku = new Map();
    const missingSkus = [];

    dailyResponses.forEach((response, index) => {
=======
    const readForecast = async (sku, granularitas, limit) => {
      const response = await api.get('/forecasts', {
        params: { runId: model.runId, sku, from, to, granularitas, limit },
      });
>>>>>>> 34e2595bcf95c24fec64db44f93caaf8a57f1b8d
      const payload = response.data;
      if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
        throw new Error('Format data forecast tidak sesuai.');
      }
      return payload;
    };
    const items = await Promise.all(skus.map(async (sku) => {
      let payload = await readForecast(sku, 'bulanan', 1);
      let expected = 1;
      if (payload.data.length === 0) {
        payload = await readForecast(sku, 'harian', days);
        expected = days;
      }
      const rows = payload.data;
<<<<<<< HEAD
      const isCompleteDaily =
        Number(payload.meta?.total) === days &&
        rows.length === days &&
        new Set(rows.map((row) => String(row.periode).slice(0, 10))).size === days &&
        rows.every((row) => Number.isFinite(Number(row.qtyPrediksi)));

      if (isCompleteDaily) {
        const hasBounds = rows.every((row) => row.qtyBawah != null && row.qtyAtas != null);
        itemBySku.set(skus[index], {
          sku: skus[index],
          nama: rows[0].nama,
          satuanStok: rows[0].satuanStok,
          qtyPrediksi: rows.reduce((sum, row) => sum + Number(row.qtyPrediksi), 0),
          qtyBawah: hasBounds ? rows.reduce((sum, row) => sum + Number(row.qtyBawah), 0) : null,
          qtyAtas: hasBounds ? rows.reduce((sum, row) => sum + Number(row.qtyAtas), 0) : null,
          granularitas: 'harian',
          periode: month,
        });
      } else {
        missingSkus.push(skus[index]);
      }
    });

    // 2. Fallback ke granularitas 'bulanan' untuk bulan target pada SKU yang belum lengkap hariannya.
    if (missingSkus.length > 0) {
      const monthlyTargetResponses = await Promise.all(
        missingSkus.map((sku) =>
          api.get('/forecasts', {
            params: { runId: model.runId, sku, from, to, granularitas: 'bulanan', limit: 1 },
          }),
        ),
      );
      monthlyTargetResponses.forEach((response, index) => {
        const payload = response.data;
        if (payload?.status === 'success' && Array.isArray(payload.data) && payload.data.length > 0) {
          const mapped = toMonthlyItem(missingSkus[index], payload.data[0]);
          if (mapped) itemBySku.set(missingSkus[index], mapped);
        }
      });
    }

    let resolvedMonth = month;
    let isFallbackPeriod = false;

    // 3. Jika bulan target belum memiliki data sama sekali, tampilkan periode bulanan terakhir model aktif.
    if (itemBySku.size === 0 && skus.length > 0) {
      const latestMonthlyResponses = await Promise.all(
        skus.map((sku) =>
          api.get('/forecasts', {
            params: { runId: model.runId, sku, granularitas: 'bulanan', limit: 12 },
          }),
        ),
      );
      const latestPeriods = [];
      latestMonthlyResponses.forEach((response, index) => {
        const payload = response.data;
        if (payload?.status === 'success' && Array.isArray(payload.data) && payload.data.length > 0) {
          const latestRow = payload.data[payload.data.length - 1];
          const mapped = toMonthlyItem(skus[index], latestRow);
          if (mapped) {
            itemBySku.set(skus[index], mapped);
            latestPeriods.push(mapped.periode);
          }
        }
      });
      if (latestPeriods.length > 0) {
        resolvedMonth = latestPeriods.sort().at(-1);
        isFallbackPeriod = resolvedMonth !== month;
      }
    }

    const items = skus.map((sku) => itemBySku.get(sku)).filter(Boolean);
    const granularitas = items.length > 0 ? items[0].granularitas : null;

    return {
      model,
      month,
      resolvedMonth,
      granularitas,
      isFallbackPeriod,
      from,
      to,
      items,
    };
=======
      if (Number(payload.meta?.total) !== expected || rows.length !== expected
        || new Set(rows.map((row) => String(row.periode).slice(0, 10))).size !== expected
        || rows.some((row) => row.qtyPrediksi == null || !Number.isFinite(Number(row.qtyPrediksi)))) return null;
      const hasBounds = rows.every((row) => row.qtyBawah != null && row.qtyAtas != null);
      return {
        sku, nama: rows[0].nama, satuanStok: rows[0].satuanStok,
        qtyPrediksi: rows.reduce((sum, row) => sum + Number(row.qtyPrediksi), 0),
        qtyBawah: hasBounds ? rows.reduce((sum, row) => sum + Number(row.qtyBawah), 0) : null,
        qtyAtas: hasBounds ? rows.reduce((sum, row) => sum + Number(row.qtyAtas), 0) : null,
      };
    }));
    return { model, month, from, to, items: items.filter(Boolean) };
>>>>>>> 34e2595bcf95c24fec64db44f93caaf8a57f1b8d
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
