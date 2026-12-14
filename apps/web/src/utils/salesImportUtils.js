import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export const MAX_FILE_SIZE_MB = 10;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
export const ALLOWED_FILE_EXTENSIONS = ['.csv', '.xlsx', '.xls'];

export const COLUMN_GUIDE = [
  { name: 'Penjualan Offline', note: 'Tanggal, No. Nota, Nama Produk di Nota, Qty, Harga Satuan, Diskon, Subtotal, Catatan. Semua header wajib ada.', required: true },
  { name: 'Penjualan Online', note: 'Semua 27 header template wajib ada. Pilih marketplace; bulan penjualan otomatis mengikuti TANGGAL PESANAN MASUK pada setiap baris.', required: true },
];

export const IMPORT_STATUS_STYLES = {
  baru: {
    className: 'bg-green-50 text-green-700',
    Icon: CheckCircle2,
    label: 'Baru',
  },
  duplikat: {
    className: 'bg-gray-100 text-gray-600',
    Icon: Info,
    label: 'Duplikat',
  },
  error: {
    className: 'bg-red-100 text-red-700',
    Icon: AlertCircle,
    label: 'Error',
  },
};

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Ukuran tidak diketahui';

  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function validateSalesImportFile(file) {
  if (!file) return 'Pilih file terlebih dahulu.';

  const extensionIndex = file.name.lastIndexOf('.');
  const extension = extensionIndex >= 0
    ? file.name.slice(extensionIndex).toLowerCase()
    : '';

  if (!ALLOWED_FILE_EXTENSIONS.includes(extension)) {
    return 'Format file harus CSV atau Excel (.csv, .xlsx, .xls).';
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `Ukuran file maksimal ${MAX_FILE_SIZE_MB} MB.`;
  }

  return '';
}
