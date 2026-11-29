// alasan selisih stok (dropdown di tabel opname)
export const REASONS = ['Lengkap', 'Rusak', 'Hilang', 'Salah catat', 'Belum diketahui'];

// ganti dengan data bahan induk dari API
export const DEFAULT_BULK_ITEMS = [
  { sku: 'IND-URE-50', name: 'Pupuk Urea 50 kg (karung)', stock: 12 },
  { sku: 'IND-NPK-50', name: 'Pupuk NPK Phonska 50 kg (karung)', stock: 8 },
  { sku: 'IND-INR-5L', name: 'Insektisida Regent 5 L (jeriken)', stock: 4 },
  { sku: 'IND-PAD-25', name: 'Benih Padi Inpari-32 25 kg (karung)', stock: 6 },
];

// baris kosong dihitung "tidak diopname"; selisih = fisik - sistem
export const getDiff = (item, physical) => (physical === '' ? null : Number(physical) - item.stock);
