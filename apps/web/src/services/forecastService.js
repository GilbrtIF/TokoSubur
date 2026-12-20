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

const toMonthlyItem = (sku, row) => {
  if (!row || row.qtyPrediksi == null || !Number.isFinite(Number(row.qtyPrediksi))) return null;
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

// GET /api/forecasts: gunakan total bulanan model aktif atau jumlahkan satu bulan penuh prediksi harian
// untuk bulan target; jika bulan target belum tersedia, fallback ke periode bulanan terakhir model aktif.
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

    const readForecast = async (params) => {
      const response = await api.get('/forecasts', { params });
      const payload = response.data;
      if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
        throw new Error('Format data forecast tidak sesuai.');
      }
      return payload;
    };

    const itemBySku = new Map();

    // 1. Coba baca prediksi untuk bulan target: prioritaskan granularitas 'bulanan',
    // lalu fallback ke agregasi 'harian' lengkap satu bulan penuh.
    await Promise.all(
      skus.map(async (sku) => {
        const monthlyPayload = await readForecast({
          runId: model.runId, sku, from, to, granularitas: 'bulanan', limit: 1,
        });
        const monthlyRows = monthlyPayload.data;
        if (
          Number(monthlyPayload.meta?.total) === 1 &&
          monthlyRows.length === 1 &&
          monthlyRows[0].qtyPrediksi != null &&
          Number.isFinite(Number(monthlyRows[0].qtyPrediksi))
        ) {
          const mapped = toMonthlyItem(sku, monthlyRows[0]);
          if (mapped) {
            itemBySku.set(sku, mapped);
            return;
          }
        }

        const dailyPayload = await readForecast({
          runId: model.runId, sku, from, to, granularitas: 'harian', limit: days,
        });
        const dailyRows = dailyPayload.data;
        const isCompleteDaily =
          Number(dailyPayload.meta?.total) === days &&
          dailyRows.length === days &&
          new Set(dailyRows.map((row) => String(row.periode).slice(0, 10))).size === days &&
          dailyRows.every((row) => row.qtyPrediksi != null && Number.isFinite(Number(row.qtyPrediksi)));

        if (isCompleteDaily) {
          const hasBounds = dailyRows.every((row) => row.qtyBawah != null && row.qtyAtas != null);
          itemBySku.set(sku, {
            sku,
            nama: dailyRows[0].nama,
            satuanStok: dailyRows[0].satuanStok,
            qtyPrediksi: dailyRows.reduce((sum, row) => sum + Number(row.qtyPrediksi), 0),
            qtyBawah: hasBounds ? dailyRows.reduce((sum, row) => sum + Number(row.qtyBawah), 0) : null,
            qtyAtas: hasBounds ? dailyRows.reduce((sum, row) => sum + Number(row.qtyAtas), 0) : null,
            granularitas: 'harian',
            periode: month,
          });
        }
      }),
    );

    let resolvedMonth = month;
    let isFallbackPeriod = false;

    // 2. Jika bulan target belum memiliki data sama sekali, tampilkan periode bulanan terakhir model aktif.
    if (itemBySku.size === 0 && skus.length > 0) {
      const latestPeriods = [];
      await Promise.all(
        skus.map(async (sku) => {
          const payload = await readForecast({
            runId: model.runId, sku, granularitas: 'bulanan', limit: 12,
          });
          if (payload.data.length > 0) {
            const latestRow = payload.data[payload.data.length - 1];
            const mapped = toMonthlyItem(sku, latestRow);
            if (mapped) {
              itemBySku.set(sku, mapped);
              latestPeriods.push(mapped.periode);
            }
          }
        }),
      );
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
