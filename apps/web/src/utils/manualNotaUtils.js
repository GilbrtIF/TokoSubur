export const lineTotal = (row) => {
  const qty = Number(row.qty) || 0;
  const price = Number(row.hargaSatuan) || 0;
  const discount = Number(row.diskonRp) || 0;

  return Math.max(0, qty * price - discount);
};

export function validateManualNota({ rows, kanal }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return 'Tambahkan minimal satu produk.';
  }

  if (rows.some((row) => !row.sku)) {
    return 'Pilih produk di setiap baris.';
  }

  if (
    rows.some(
      (row) =>
        !Number.isInteger(Number(row.qty)) || Number(row.qty) <= 0,
    )
  ) {
    return 'Jumlah (Qty) harus bilangan bulat lebih dari 0.';
  }

  if (
    rows.some(
      (row) =>
        !Number.isFinite(Number(row.hargaSatuan)) ||
        Number(row.hargaSatuan) < 0 ||
        !Number.isFinite(Number(row.diskonRp || 0)) ||
        Number(row.diskonRp || 0) < 0,
    )
  ) {
    return 'Harga dan diskon harus berupa angka minimal 0.';
  }

  if (
    rows.some(
      (row) =>
        Number(row.diskonRp || 0) >
        Number(row.qty) * Number(row.hargaSatuan),
    )
  ) {
    return 'Diskon tidak boleh melebihi subtotal baris.';
  }

  if (!kanal) {
    return 'Pilih kanal penjualan terlebih dahulu.';
  }

  return '';
}
