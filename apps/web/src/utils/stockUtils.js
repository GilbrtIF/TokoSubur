// tanggal lokal (WIB) format YYYY-MM-DD
export const todayString = () => new Date().toLocaleDateString('en-CA');

// kenis mutasi yang diterima backend untuk input manual
export const JENIS_OPTIONS = ['Restok', 'Retur', 'Rusak', 'Repack'];
// nnti ganti dengan daftar produk dari API (GET /api/stocks)
export const DEFAULT_PRODUCTS = [
  { id: 1, name: 'Pupuk Urea 50 kg', sku: 'PUP-URE-001', stock: 48 },
  { id: 2, name: 'NPK Phonska 50 kg', sku: 'PUP-NPK-002', stock: 18 },
  { id: 3, name: 'Pupuk SP-36 50 kg', sku: 'PUP-SP36-003', stock: 22 },
  { id: 4, name: 'Pupuk KCl 50 kg', sku: 'PUP-KCL-004', stock: 15 },
  { id: 5, name: 'Benih Padi Inpari-32 5 kg', sku: 'BNH-PAD-001', stock: 30 },
  { id: 6, name: 'Benih Jagung Pioneer P32', sku: 'BNH-JAG-002', stock: 12 },
];

export const newRow = (product, index = 0) => ({
  rowId: `row-${Date.now()}-${index}`,
  productId: product.id,
  name: product.name,
  sku: product.sku,
  type: 'Restok',
  qty: 1,
  note: '',
  repacks: [],
});