import api from './api';
import { mapStockImportPreview } from '../utils/stockImportUtils';

const MANUAL_JENIS = {
  Restok: 'restok',
  Retur: 'retur',
  Rusak: 'rusak',
  Repack: 'repack',
};

export const getErrorMessage = (error) => {
  const status = error?.response?.status;
  if (status === 401) return 'Sesi berakhir. Silakan masuk kembali.';
  if (status === 403) return 'Anda tidak memiliki akses untuk mengimpor stok.';
  if (status === 502) return 'Layanan pemrosesan berkas sedang terganggu. Coba lagi.';
  if (status === 503) return 'Layanan sedang tidak tersedia. Coba lagi nanti.';
  if (status >= 500) return 'Terjadi gangguan server. Coba lagi nanti.';
  if (status === 410) return 'Preview sudah kedaluwarsa. Silakan unggah ulang berkas.';
  if (status === 409) return 'Preview sudah digunakan atau terjadi konflik. Silakan unggah ulang berkas.';
  if ([400, 422].includes(status) && typeof error?.response?.data?.message === 'string') {
    return error.response.data.message;
  }
  if (error?.code === 'ERR_NETWORK') return 'Tidak dapat terhubung ke server API.';
  return error?.message || 'Terjadi kesalahan.';
};

export async function previewStockFile(file) {
  const formData = new FormData();

  // Nama field harus sama dengan upload.single('file') di Back-End.
  formData.append('file', file);

  const response = await api.post(
    '/stocks/import/preview',
    formData,
    {
      timeout: 60000,
    }
  );

  if (response.data?.status !== 'success' || !response.data?.data?.previewId) {
    throw new Error('Format preview import stok tidak sesuai. Silakan coba unggah ulang.');
  }
  return mapStockImportPreview(response.data.data);
}


export async function saveStockImport({ preview }) {
  // Backend menggunakan previewId yang tersimpan di PostgreSQL.
  // Browser tidak boleh mengirim ulang detail baris hasil preview.
  const previewId = preview?.raw?.previewId;

  if (typeof previewId !== 'string' || !previewId.trim()) {
    throw new Error(
      'ID preview tidak ditemukan. Silakan unggah ulang berkas.',
    );
  }

  const response = await api.post('/stocks/import/commit', {
    previewId: previewId.trim(),
  });

  if (response.data?.status !== 'success' || !response.data?.data?.batch) {
    throw new Error('Format hasil import stok tidak sesuai. Periksa riwayat import sebelum mencoba lagi.');
  }
  return response.data;
}


export async function saveManualStock({ date, items }) {
  const response = await api.post('/stocks/movements/batch', {
    tanggal: date,
    items: items.map((r) => {
      const item = {
        sku: r.sku,
        jenis: MANUAL_JENIS[r.type],
        qty: Number(r.qty),
      };
      if (r.note && r.note.trim()) {
        item.catatan = r.note.trim();
      }
      if (r.type === 'Repack' && r.repacks.length > 0) {
        item.repackItems = r.repacks.map((c) => ({
          skuKemasan: c.sku,
          qtyKemasan: Number(c.qty),
        }));
      }
      return item;
    }),
  });
  return response.data;
}
