// nanti ganti dengan data dari API (GET /transactions)
export const mockTransactions = [
  {
    id: 1, date: '2026-11-08', orderNo: 'SHP-251108-001', channel: 'Shopee', type: 'Online',
    name: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', price: 310000, qty: 2, total: 620000, source: 'Import',
  },
  {
    id: 2, date: '2026-11-07', orderNo: 'OFF-251107-001', channel: 'Offline', type: 'Offline',
    name: 'Pupuk SP-36 50 kg', sku: 'PUP-SP36-003', price: 250000, qty: 5, total: 1250000, source: 'Input Nota',
  },
];