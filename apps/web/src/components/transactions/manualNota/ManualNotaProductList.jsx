import PropTypes from 'prop-types';
import { Plus, X } from 'lucide-react';
import { formatRupiah } from '../../../utils/transactionUtils';
import { lineTotal } from '../../../utils/manualNotaUtils';
import ManualNotaProductCard from './ManualNotaProductCard';

const inputClass =
  'w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm text-gray-800 outline-none transition focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20 disabled:cursor-not-allowed disabled:bg-gray-100';

function ManualNotaProductList({
  rows,
  onUpdate,
  onRemove,
  onAddProduct,
  loadingProducts,
  productsError,
  disabled,
}) {
  return (
    <section className="w-full min-w-0 space-y-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-gray-900">Produk Penjualan</h3>
          <p className="mt-0.5 text-xs text-gray-500">
            {rows.length} baris produk dalam nota
          </p>
        </div>
      </div>

      {/* Desktop table */}
      <div className="hidden w-full min-w-0 overflow-x-auto md:block">
        <table className="w-full min-w-[680px] text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="py-2 pr-2 font-medium">Nama Barang</th>
              <th className="w-20 py-2 pr-2 font-medium">Jml</th>
              <th className="w-32 py-2 pr-2 text-right font-medium">Harga (Rp)</th>
              <th className="w-28 py-2 pr-2 text-right font-medium">Disc (Rp)</th>
              <th className="py-2 pr-2 text-right font-medium">Total</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-8 text-center text-gray-400">
                  Belum ada produk. Klik Tambah Produk.
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-gray-100">
                <td className="py-3 pr-2">
                  <p className="font-medium text-gray-900">{row.name}</p>
                  <p className="font-mono text-[11px] text-gray-400">{row.sku}</p>
                </td>
                <td className="py-3 pr-2">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={row.qty}
                    disabled={disabled}
                    onChange={(event) => onUpdate(row.key, 'qty', event.target.value)}
                    className={inputClass}
                  />
                </td>
                <td className="py-3 pr-2">
                  <input
                    type="number"
                    min="0"
                    value={row.hargaSatuan}
                    disabled={disabled}
                    onChange={(event) => onUpdate(row.key, 'hargaSatuan', event.target.value)}
                    className={`${inputClass} text-right`}
                  />
                </td>
                <td className="py-3 pr-2">
                  <input
                    type="number"
                    min="0"
                    value={row.diskonRp}
                    disabled={disabled}
                    onChange={(event) => onUpdate(row.key, 'diskonRp', event.target.value)}
                    className={`${inputClass} text-right`}
                  />
                </td>
                <td className="py-3 pr-2 text-right font-semibold text-gray-900">
                  {formatRupiah(lineTotal(row))}
                </td>
                <td className="py-3">
                  <button
                    type="button"
                    aria-label={`Hapus ${row.name}`}
                    disabled={disabled}
                    onClick={() => onRemove(row.key)}
                    className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-40"
                  >
                    <X size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile card list */}
      <div className="grid min-w-0 grid-cols-1 gap-3 md:hidden">
        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-400">
            Belum ada produk.
            <p className="mt-1 text-xs">
              Tekan Tambah Produk untuk memilih produk penjualan.
            </p>
          </div>
        ) : (
          rows.map((row, index) => (
            <ManualNotaProductCard
              key={row.key}
              row={row}
              index={index}
              onUpdate={onUpdate}
              onRemove={onRemove}
              disabled={disabled}
            />
          ))
        )}
      </div>

      <button
        type="button"
        disabled={disabled || loadingProducts || productsError}
        onClick={onAddProduct}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 py-3 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus size={15} />
        {loadingProducts ? 'Memuat Produk...' : 'Tambah Produk'}
      </button>

      {productsError && (
        <p role="alert" className="text-xs text-red-600">
          Daftar produk gagal dimuat. Periksa koneksi API, lalu coba kembali.
        </p>
      )}
    </section>
  );
}

ManualNotaProductList.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  onUpdate: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  onAddProduct: PropTypes.func.isRequired,
  loadingProducts: PropTypes.bool.isRequired,
  productsError: PropTypes.bool.isRequired,
  disabled: PropTypes.bool,
};

export default ManualNotaProductList;
