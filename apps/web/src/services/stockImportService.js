import api from './api';

const USE_MOCK = import.meta.env.VITE_USE_MOCK_STOCK !== 'false';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const JENIS_LABEL = {
  RESTOCK_IN: 'Restok',
  RETURN_IN: 'Retur',
  DAMAGED_OUT: 'Rusak',
  ADJUSTMENT: 'Penyesuaian',
};

// label di layar - nilai yang diterima backend
const MANUAL_JENIS = { Restok: 'restok', Retur: 'retur', Rusak: 'rusak', Repack: 'repack' };

export const getErrorMessage = (error) => {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ERR_NETWORK') return 'Tidak dapat terhubung ke server.';
  return error?.message || 'Terjadi kesalahan.';
};

// ubah respons backend (summary + validRows/duplicateRows/rejectedRows) jadi bentuk untuk layar
const mapPreview = (data) => ({
  totalRead: data.summary.totalRows,
  validCount: data.summary.readyCount,
  duplicateCount: data.summary.duplicateCount,
  errorCount: data.summary.errorCount,
  rows: [
    ...data.validRows.map((r) => ({
      status: 'valid',
      date: r.tanggal,
      name: r.namaProduk,
      sku: r.sku,
      type: JENIS_LABEL[r.jenis] || r.jenis,
      qty: r.qty,
      message: 'Siap disimpan',
    })),
    ...data.duplicateRows.map((r) => ({
      status: 'duplicate', date: '-', name: r.rawText, sku: `Baris ${r.rowNumber}`, type: '-', qty: '-', message: r.reason,
    })),
    ...data.rejectedRows.map((r) => ({
      status: 'error', date: '-', name: r.rawText, sku: `Baris ${r.rowNumber}`, type: '-', qty: '-', message: r.reason,
    })),
  ],
  raw: data, // dipakai lagi saat menyimpan (commit)
});

const MOCK_PREVIEW = {
  fileName: 'stok_bulan_oktober.csv',
  summary: { totalRows: 48, readyCount: 2, duplicateCount: 1, errorCount: 1 },
  validRows: [
    { rowNumber: 2, tanggal: '2026-10-01', sku: 'PUP-URE-001', namaProduk: 'Pupuk Urea 50 kg', jenis: 'RESTOCK_IN', qty: 96, catatan: null },
    { rowNumber: 3, tanggal: '2026-10-05', sku: 'PUP-KCL-004', namaProduk: 'Pupuk KCl 50 kg', jenis: 'DAMAGED_OUT', qty: -2, catatan: 'Kantong robek' },
  ],
  duplicateRows: [{ rowNumber: 4, rawText: '2026-10-01 | PUP-URE-001 | restok | 96', reason: 'Sudah pernah diimpor' }],
  rejectedRows: [{ rowNumber: 5, rawText: '2026-10-07 | XYZ-999 | restok | 5', reason: 'SKU "XYZ-999" tidak ditemukan di katalog' }],
};

// langkah 1: baca file - hasil cek
export async function previewStockFile(file) {
  if (USE_MOCK) {
    await wait(700);
    if (/salah|error/i.test(file.name)) {
      throw new Error('Kolom wajib tanggal, sku, jenis, atau qty tidak ditemukan.');
    }
    return mapPreview(MOCK_PREVIEW);
  }
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post('/stocks/import/preview', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
  });
  return mapPreview(response.data.data);
}

// langkah 2: simpan hasil import
export async function saveStockImport({ file, preview }) {
  if (USE_MOCK) {
    await wait(600);
    return { status: 'success', message: `Simulasi: ${preview.validCount} baris tersimpan.` };
  }
  const { raw } = preview;
  const response = await api.post('/stocks/import/commit', {
    fileName: raw.fileName || file.name,
    validRows: raw.validRows,
    rejectedRows: raw.rejectedRows,
    duplicateCount: raw.duplicateRows.length,
  });
  return response.data;
}

// input manual: simpan beberapa mutasi sekaligus
export async function saveManualStock({ date, items }) {
  if (USE_MOCK) {
    await wait(600);
    return { status: 'success', message: `Simulasi: ${items.length} mutasi tersimpan.` };
  }
  const response = await api.post('/stocks/movements/batch', {
    tanggal: date,
    items: items.map((r) => {
      const item = { sku: r.sku, jenis: MANUAL_JENIS[r.type], qty: Number(r.qty) };
      if (r.note.trim()) item.catatan = r.note.trim();
      if (r.type === 'Repack' && r.repacks.length > 0) {
        item.repackItems = r.repacks.map((c) => ({ skuKemasan: c.sku, qtyKemasan: Number(c.qty) }));
      }
      return item;
    }),
  });
  return response.data;
}
