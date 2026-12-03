/**
 * Shared helpers for the manual stock form.
 * Keep API payload mapping in stockImportService.js unchanged.
 */

export const hasValidParentRelation = (product) =>
  Boolean(product?.skuInduk) && Number(product?.faktorKeInduk) > 0;

export const getRepackChildren = (products, parentSku) =>
  products.filter(
    (product) =>
      product.skuInduk === parentSku && Number(product.faktorKeInduk) > 0,
  );

export const validateManualStockRows = ({ date, rows, products }) => {
  if (!date) return 'Tanggal pencatatan wajib diisi.';
  if (rows.length === 0) return 'Tambahkan minimal 1 produk.';

  const invalidQuantity = rows.some((row) => {
    const hasRepackChildren = (row.repacks?.length || 0) > 0;
    const isParentRepack = row.type === 'Repack' && hasRepackChildren;

    return !isParentRepack && !(Number(row.qty) > 0);
  });

  if (invalidQuantity) {
    return 'Qty setiap baris mutasi harus lebih dari 0.';
  }

  const findProduct = (sku) => products.find((product) => product.sku === sku);

  for (const row of rows) {
    if (row.type !== 'Repack') continue;

    const rowProduct = findProduct(row.sku);
    const repacks = row.repacks || [];

    if (repacks.length > 0) {
      const validChildren = getRepackChildren(products, row.sku);

      if (validChildren.length === 0) {
        return `SKU ${row.sku} tidak memiliki produk kemasan yang terhubung.`;
      }

      const invalidChild = repacks.some((child) => {
        const product = findProduct(child.sku);

        return (
          !product ||
          product.skuInduk !== row.sku ||
          !(Number(product.faktorKeInduk) > 0) ||
          !(Number(child.qty) > 0)
        );
      });

      if (invalidChild) {
        return `Periksa produk dan qty hasil Repack untuk SKU induk ${row.sku}.`;
      }
    } else if (!hasValidParentRelation(rowProduct)) {
      return `SKU ${row.sku} belum memiliki konfigurasi SKU induk untuk Repack. Pilih SKU kemasan yang sesuai atau tambahkan hasil kemasan dari SKU induk.`;
    }
  }

  return '';
};
