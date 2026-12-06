import api from './api';
import { extractError } from '../utils/apiError';

/**
 * Deret waktu penjualan. Kontrak: GET /api/analytics/sales
 * Query: from, to, kanal, kategori, granularity (harian|mingguan|bulanan).
 * Tiap titik: { periode, revenue, qty, transaksi, perKanal: { <kanal>: { revenue, qty } } }
 */
export const fetchSalesSeries = async ({ from, to, granularity = 'harian', kanal } = {}) => {
  const params = { granularity };
  if (from) params.from = from;
  if (to) params.to = to;
  if (kanal) params.kanal = kanal;

  let payload;
  try {
    const response = await api.get('/analytics/sales', { params });
    payload = response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat tren penjualan.'), { cause: error });
  }

  if (payload?.status !== 'success' || !Array.isArray(payload.data?.series)) {
    throw new Error(payload?.message || 'Format response tren penjualan tidak sesuai.');
  }

  return payload.data;
};

// Pada responseType 'blob', pesan error dari server juga berbentuk Blob.
const readBlobError = async (error) => {
  const data = error?.response?.data;
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text())?.message || null;
    } catch {
      return null;
    }
  }
  return null;
};

/**
 * Mengunduh rekap penjualan. Kontrak: GET /api/analytics/export (xlsx|csv, berkas biner).
 */
export const downloadSalesExport = async ({ from, to, format = 'xlsx' }) => {
  const params = { format };
  if (from) params.from = from;
  if (to) params.to = to;

  try {
    const response = await api.get('/analytics/export', { params, responseType: 'blob' });
    const disposition = response.headers?.['content-disposition'] || '';
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const filename = match ? match[1] : `penjualan_${from || 'awal'}_${to || 'akhir'}.${format}`;

    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    return filename;
  } catch (error) {
    const blobMessage = await readBlobError(error);
    throw new Error(blobMessage || extractError(error, 'Gagal mengekspor data penjualan.'), { cause: error });
  }
};
