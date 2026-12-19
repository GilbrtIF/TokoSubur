import api from './api';
import { extractError } from '../utils/apiError';
import { fetchAllPages } from './dashboardService';

const STATUS_LABELS = {
  aman: 'Aman',
  waspada: 'Waspada',
  kritis: 'Kritis',
  selisih_opname: 'Selisih Opname',
};

/**
 * Mengubah kontrak response Back-End menjadi model data yang digunakan UI.
 * currentStock menjadi sumber utama; stokSistem dipertahankan sebagai fallback.
 */
const mapStockRow = (row) => {
  const normalizedStatus = String(row.status || '').toLowerCase();

  return {
    id: row.sku,
    sku: row.sku,
    productId: row.productId,
    name: row.nama || row.sku,
    kategori: row.kategori || '-',
    unit: row.satuanStok || '-',
    isSellable: row.isSellable === true,
    isBundle: row.isBundle === true,
    isIndukPemecahan: row.isIndukPemecahan === true,
    // Metadata relasi SKU diperlukan untuk validasi Repack di Front-End.
    skuInduk: row.skuInduk ?? null,
    namaInduk: row.namaInduk ?? null,
    faktorKeInduk:
      row.faktorKeInduk === null || row.faktorKeInduk === undefined
        ? null
        : Number(row.faktorKeInduk),
    systemStock: Number(row.currentStock ?? row.stokSistem ?? 0),
    safetyStock: Number(row.safetyStock ?? 0),
    reorderPoint: Number(row.reorderPoint ?? 0),
    ambangBatas: Number(row.ambangBatas ?? row.reorderPoint ?? 0),
    physicalStock: row.stokFisik ?? '-',
    diff: row.selisih ?? '-',
    tanggalOpname: row.tanggalOpname ?? null,
    systemStockAtOpname: row.stokSistemOpname ?? null,
    daysLeft: row.stokCukupHari ?? null,
    status: STATUS_LABELS[normalizedStatus] || row.status || 'Aman',
  };
};

const validateStockListResponse = (payload) => {
  if (payload?.status !== 'success' || !Array.isArray(payload.data)) {
    throw new Error(
      payload?.message || 'Format response daftar stok dari server tidak sesuai.',
    );
  }

  return {
    data: payload.data.map(mapStockRow),
    meta: {
      limit: Number(payload.meta?.limit ?? 10),
      offset: Number(payload.meta?.offset ?? 0),
      total: Number(payload.meta?.total ?? payload.data.length),
    },
  };
};

/**
 * Mengambil semua SKU aktif.
 * Sengaja tidak mengirim parameter isSellable agar produk non-sellable
 * tetap termasuk dalam pemantauan persediaan gudang.
 */
export const fetchStocks = async ({
  search = '',
  status = 'all',
  limit = 10,
  offset = 0,
} = {}) => {
  const params = { limit, offset };

  if (status && status !== 'all') {
    params.status = status;
  }

  const normalizedSearch = search.trim();
  if (normalizedSearch) {
    params.search = normalizedSearch;
  }

  try {
    const response = await api.get('/stocks', { params });
    return validateStockListResponse(response.data);
  } catch (error) {
    throw new Error(extractError(error, error.message), { cause: error });
  }
};

/** Mengambil ringkasan untuk seluruh SKU aktif, sesuai cakupan daftar stok. */
export const fetchStockSummary = async () => {
  let payload;
  try {
    const response = await api.get('/stocks/summary');
    payload = response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat ringkasan stok.'), { cause: error });
  }

  if (payload?.status !== 'success' || !payload.data || typeof payload.data !== 'object') {
    throw new Error(
      payload?.message || 'Format response ringkasan stok dari server tidak sesuai.',
    );
  }

  return {
    totalSkuAktif: Number(payload.data.totalSkuAktif ?? 0),
    totalSkuKritis: Number(payload.data.totalSkuKritis ?? 0),
    prediksiRestock: Number(payload.data.prediksiRestock ?? 0),
    totalSelisihOpname: Number(payload.data.totalSelisihOpname ?? 0),
    lastUpdatedDate: payload.data.lastUpdatedDate || null,
  };
};

/**
 * Mengambil katalog SELURUH SKU aktif (semua halaman) untuk modal stok.
 * Tanpa isSellable, katalog mencakup semua SKU aktif.
 */
export const fetchStockCatalog = async () => {
  try {
    const rows = await fetchAllPages('/stocks');
    return rows.map(mapStockRow);
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat katalog produk.'), { cause: error });
  }
};
