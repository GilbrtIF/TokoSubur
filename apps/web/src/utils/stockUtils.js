// tanggal lokal (WIB) format YYYY-MM-DD
export const todayString = () => new Date().toLocaleDateString('en-CA');

// kenis mutasi yang diterima backend untuk input manual
export const JENIS_OPTIONS = ['Restok', 'Retur', 'Rusak', 'Repack'];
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