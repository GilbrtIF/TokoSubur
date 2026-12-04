import api from './api';

const JENIS_LABEL = {
  RESTOCK_IN: 'Restok',
  RETURN_IN: 'Retur',
  DAMAGED_OUT: 'Rusak',
  ADJUSTMENT: 'Penyesuaian',
  REPACK_OUT: 'Repack',
};

const MANUAL_JENIS = {
  Restok: 'restok',
  Retur: 'retur',
  Rusak: 'rusak',
  Repack: 'repack',
};

export const getErrorMessage = (error) => {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ERR_NETWORK') return 'Tidak dapat terhubung ke server API.';
  return error?.message || 'Terjadi kesalahan.';
};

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
      status: 'duplicate',
      date: '-',
      name: r.rawText,
      sku: `Baris ${r.rowNumber}`,
      type: '-',
      qty: '-',
      message: r.reason,
    })),
    ...data.rejectedRows.map((r) => ({
      status: 'error',
      date: '-',
      name: r.rawText,
      sku: `Baris ${r.rowNumber}`,
      type: '-',
      qty: '-',
      message: r.reason,
    })),
  ],
  raw: data,
});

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

  return mapPreview(response.data.data);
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