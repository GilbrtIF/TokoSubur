const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// langkah 1 - baca file, kembalikan hasil bacaan (preview)
export async function previewSalesFile(file) {
  await wait(800);
  if (/salah|error/i.test(file.name)) {
    throw new Error('Kolom wajib TANGGAL PESANAN MASUK atau NO ORDER tidak ditemukan.');
  }
  // nanti ganti dengan api.post('/transactions/import/preview', formData)
  return {
    totalRead: 48,
    newCount: 42,
    duplicateCount: 3,
    errorCount: 1,
    rows: [
      { date: '2026-10-01', orderNo: 'SHP-261001-001', name: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', price: 310000, qty: 100, status: 'baru' },
      { date: '2026-10-15', orderNo: 'SHP-261015-002', name: 'Benih Padi Inpari-32 5 kg', sku: 'BNH-PAD-001', price: 160000, qty: 5, status: 'baru' },
      { date: '2026-10-15', orderNo: 'SHP-261015-004', name: 'Sprayer Elektrik 16 L', sku: 'ALT-SPR-001', price: 100000, qty: -3, status: 'error' },
      { date: '2026-10-01', orderNo: 'SHP-261001-005', name: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', price: 310000, qty: 100, status: 'duplikat' },
    ],
  };
}

// Langkah 2 - simpan
export async function saveSalesImport({ file, channel }) {
  await wait(600);
  // nanti ganti dengan api.post('/transactions/import', formData) memakai file + channel
  return { status: 'success', file: file.name, channel };
}
