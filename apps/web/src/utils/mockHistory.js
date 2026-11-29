export const ACTIVITY_TYPES = ['Stok Opname', 'Import File Stok', 'Catat Stok Manual'];

// data contoh riwayat stok. TODO: ganti dengan GET /api/stocks/history
// isoDate = YYYY-MM-DD
export const mockHistoryData = [
  {
    id: 'hist-1', isoDate: '2026-10-28', date: '28 / 10 / 2026', time: '16:30 WIB', type: 'Stok Opname',
    items: [
      { id: '1', name: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', systemStock: 98, physicalStock: 96, diff: -2, reason: 'Rusak', notes: 'Kadaluwarsa' },
      { id: '2', name: 'Insektisida Regent 100 mL', sku: 'PES-INR-001', systemStock: 32, physicalStock: 31, diff: -1, reason: 'Retur', notes: 'Retur pembeli' },
      { id: '3', name: 'Sprayer Elektrik 16 L', sku: 'ALT-SPR-001', systemStock: 9, physicalStock: 10, diff: 1, reason: 'Restok', notes: 'Unit display dialihkan ke stok operasional' },
      { id: '4', name: 'Benih Padi Inpari-32 5 kg', sku: 'BNH-PAD-001', systemStock: 23, physicalStock: 23, diff: 0, reason: 'Lengkap', notes: '-' },
    ],
  },
  {
    id: 'hist-2', isoDate: '2026-10-15', date: '15 / 10 / 2026', time: '11:15 WIB', type: 'Import File Stok',
    items: [
      { id: '5', name: 'Pupuk NPK Phonska 50 kg', sku: 'NPK-PHO-002', systemStock: 20, physicalStock: 120, diff: 100, reason: 'Restok', notes: 'Import dari supplier' },
      { id: '6', name: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', systemStock: 2, physicalStock: 98, diff: 96, reason: 'Restok', notes: 'Import dari supplier' },
    ],
  },
  {
    id: 'hist-3', isoDate: '2026-09-30', date: '30 / 09 / 2026', time: '17:00 WIB', type: 'Catat Stok Manual',
    items: [
      { id: '7', name: 'Pupuk KCl 50 kg', sku: 'PUP-KCL-004', systemStock: 30, physicalStock: 28, diff: -2, reason: 'Rusak', notes: 'Kemasan sobek' },
    ],
  },
  {
    id: 'hist-4', isoDate: '2026-09-15', date: '15 / 09 / 2026', time: '15:15 WIB', type: 'Import File Stok',
    items: [
      { id: '8', name: 'Benih Jagung Pioneer P32', sku: 'BNH-JAG-006', systemStock: 6, physicalStock: 18, diff: 12, reason: 'Restok', notes: 'Kiriman distributor' },
      { id: '9', name: 'Insektisida Regent 100 mL', sku: 'PES-INR-001', systemStock: 13, physicalStock: 32, diff: 19, reason: 'Restok', notes: '-' },
    ],
  },
  {
    id: 'hist-5', isoDate: '2026-09-15', date: '15 / 09 / 2026', time: '14:15 WIB', type: 'Stok Opname',
    items: [
      { id: '10', name: 'Pupuk SP-36 50 kg', sku: 'PUP-SP-003', systemStock: 70, physicalStock: 68, diff: -2, reason: 'Belum diketahui', notes: 'Perlu dicek ulang' },
      { id: '11', name: 'Pupuk KCl 50 kg', sku: 'PUP-KCL-004', systemStock: 30, physicalStock: 30, diff: 0, reason: 'Lengkap', notes: '-' },
    ],
  },
  {
    id: 'hist-6', isoDate: '2026-08-20', date: '20 / 08 / 2026', time: '09:40 WIB', type: 'Catat Stok Manual',
    items: [
      { id: '12', name: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', systemStock: 90, physicalStock: 92, diff: 2, reason: 'Retur', notes: 'Retur dari pelanggan' },
    ],
  },
];