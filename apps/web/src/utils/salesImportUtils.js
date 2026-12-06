import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export const MAX_FILE_SIZE_MB = 10;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
export const ALLOWED_FILE_EXTENSIONS = ['.csv', '.xlsx', '.xls'];

export const COLUMN_GUIDE = [
  {
    name: 'tanggal',
    note: 'Format YYYY-MM-DD (Contoh: 2026-10-15)',
    required: true,
  },
  {
    name: 'kanal',
    note: 'Offline, Shopee, Tokopedia, atau TikTok Shop',
    required: true,
  },
  {
    name: 'sku',
    note: 'Kode SKU terdaftar atau nama produk di mapping',
    required: true,
  },
  {
    name: 'qty',
    note: 'Jumlah barang terjual (bilangan bulat > 0)',
    required: true,
  },
  {
    name: 'harga_satuan',
    note: 'Harga jual per unit (Contoh: 310000)',
    required: true,
  },
  {
    name: 'no_pesanan',
    note: 'Nomor order / nota (otomatis jika kosong)',
    required: false,
  },
  {
    name: 'diskon',
    note: 'Potongan harga dalam Rupiah (default 0)',
    required: false,
  },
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
