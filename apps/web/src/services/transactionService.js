import api from './api';
import { fetchAllPages } from './dashboardService';

const extractError = (error, fallback) =>
  error.response?.data?.message ||
  (error.code === 'ERR_NETWORK' ? 'Tidak dapat terhubung ke server API.' : fallback);

export async function getTransactions({
  from,
  to,
  kanal,
  search,
  sku,
  limit = 10,
  offset = 0,
} = {}) {
  try {
    const params = { limit, offset };
    if (from) params.from = from;
    if (to) params.to = to;
    if (kanal && kanal !== 'All') params.kanal = kanal;
    if (search && search.trim() !== '') params.search = search.trim();
    if (sku && sku.trim() !== '') params.sku = sku.trim();

    const response = await api.get('/transactions', { params });
    return response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat daftar transaksi'), { cause: error });
  }
}

export async function getTransactionById(transactionId) {
  try {
    const response = await api.get(`/transactions/${encodeURIComponent(transactionId)}`);
    return response.data.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat detail transaksi'), { cause: error });
  }
}

export async function createTransaction({ tanggal, kanal, noNota, items }) {
  try {
    const payload = {
      tanggal,
      kanal: kanal || undefined,
      noNota: noNota && noNota.trim() !== '' ? noNota.trim() : undefined,
      items: items.map((item) => ({
        sku: item.sku,
        qty: Number(item.qty),
        hargaSatuan: Number(item.hargaSatuan),
        diskonRp: Number(item.diskonRp || 0),
      })),
    };
    const response = await api.post('/transactions', payload);
    return response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal menyimpan nota transaksi'), { cause: error });
  }
}

export async function getSellableProducts(search = '') {
  try {
    // Back-End hanya mengembalikan produk aktif secara default (status=active).
    const params = { isSellable: true };
    if (search.trim()) params.search = search.trim();
    // Ambil semua halaman agar produk di luar 200 pertama tetap bisa dipilih.
    const rawList = await fetchAllPages('/products', params);

    return rawList.map((p) => ({
      sku: p.sku,
      name: p.nama || p.name,
      satuan: p.satuanStok || p.satuan_stok || 'pcs',
      priceOffline: Number(p.hargaJualOffline ?? p.harga_jual_offline ?? 0),
      priceOnline: Number(p.hargaJualOnline ?? p.harga_jual_online ?? 0),
    }));
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat daftar produk'), { cause: error });
  }
}

export async function getChannels() {
  try {
    const response = await api.get('/channels');
    const rawList = Array.isArray(response.data?.data)
      ? response.data.data
      : response.data?.data?.channels || [];
    return rawList;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat daftar kanal penjualan'), { cause: error });
  }
}