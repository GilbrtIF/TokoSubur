import api from './api';

const extractError = (error, fallback) =>
  error.response?.data?.message ||
  (error.code === 'ERR_NETWORK' ? 'Tidak dapat terhubung ke server API.' : fallback);

export async function previewSalesFile(file, { kanal, month } = {}) {
  try {
    const formData = new FormData();
    formData.append('file', file);
    if (kanal) formData.append('kanal', kanal);
    if (month) formData.append('month', month);

    const response = await api.post('/transactions/import/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });

    const data = response.data.data;
    const { summary } = data;

    return {
      totalRead: summary.totalRows,
      newCount: summary.readyCount,
      duplicateCount: summary.duplicateCount,
      errorCount: summary.errorCount,
      transactionCount: summary.transactionCount,
      totalRevenue: summary.totalRevenue,
      rows: [
        ...data.validRows.map((r) => ({
          rowKey: `valid-${r.rowNumber}`,
          date: r.tanggal,
          kanal: r.kanal,
          orderNo: r.noPesanan || '(Auto Nota Harian)',
          name: r.namaProduk,
          sku: r.sku,
          price: r.hargaSatuan,
          qty: r.qty,
          discount: r.diskonRp,
          total: r.revenue,
          status: 'baru',
          message: 'Siap disimpan',
        })),
        ...data.duplicateRows.map((r) => ({
          rowKey: `dup-${r.rowNumber}`,
          date: '-',
          kanal: '-',
          orderNo: `Baris ${r.rowNumber}`,
          name: r.rawText,
          sku: '-',
          price: 0,
          qty: 0,
          discount: 0,
          total: 0,
          status: 'duplikat',
          message: r.reason,
        })),
        ...data.rejectedRows.map((r) => ({
          rowKey: `err-${r.rowNumber}`,
          date: '-',
          kanal: '-',
          orderNo: `Baris ${r.rowNumber}`,
          name: r.rawText,
          sku: '-',
          price: 0,
          qty: 0,
          discount: 0,
          total: 0,
          status: 'error',
          message: r.reason,
        })),
      ],
      raw: data,
    };
  } catch (error) {
    throw new Error(extractError(error, 'Gagal membaca file laporan penjualan'), {
      cause: error,
    });
  }
}

export async function saveSalesImport({ file, preview }) {
  try {
    const { raw } = preview;
    const response = await api.post('/transactions/import/commit', {
      fileName: raw.fileName || file.name,
      duplicateCount: raw.duplicateRows.length,
      validRows: raw.validRows,
      rejectedRows: raw.rejectedRows,
    });
    return response.data;
  } catch (error) {
    throw new Error(extractError(error, 'Gagal menyimpan hasil import penjualan'), {
      cause: error,
    });
  }
}
