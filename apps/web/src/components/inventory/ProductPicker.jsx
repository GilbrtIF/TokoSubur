import { useState } from 'react';
import PropTypes from 'prop-types';
import { ArrowLeft, Check, Search } from 'lucide-react';

const getProductKey = (product) => product.id ?? product.sku;

function ProductPicker({ products, onCancel, onConfirm }) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState([]);

  const keyword = search.trim().toLowerCase();
  const list = products.filter((product) =>
    `${product.name ?? ''} ${product.sku ?? ''}`
      .toLowerCase()
      .includes(keyword),
  );

  const toggle = (key) => {
    setPicked((previous) =>
      previous.includes(key)
        ? previous.filter((item) => item !== key)
        : [...previous, key],
    );
  };

  const handleConfirm = () => {
    onConfirm(
      products.filter((product) => picked.includes(getProductKey(product))),
    );
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain p-3 sm:p-6">
        <div className="rounded-xl bg-[#FAF9F6] p-3 sm:p-4">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Cari Produk / SKU
            <div className="relative mt-2">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama produk atau SKU"
                className="h-11 w-full rounded-lg border border-gray-200 bg-white py-2 pl-10 pr-3 text-sm font-normal normal-case outline-none focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20"
              />
            </div>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-gray-900">Daftar Produk</p>
          <span className="shrink-0 rounded-full bg-[#F4F9E8] px-3 py-1 text-xs font-semibold text-[#6B8E23]">
            {picked.length} dipilih
          </span>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {list.map((product) => {
            const key = getProductKey(product);
            const isPicked = picked.includes(key);
            const unit = product.unit || product.satuan;
            const hasStock = product.stock !== undefined && product.stock !== null;

            return (
              <article
                key={key}
                className={`flex min-w-0 flex-col rounded-xl border bg-white p-3 transition-all sm:p-4 ${
                  isPicked
                    ? 'border-green-600 ring-1 ring-green-600'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-sm font-semibold text-gray-900">
                    {product.name}
                  </h3>
                  <p className="mt-1 break-all font-mono text-[11px] text-gray-400">
                    {product.sku}
                  </p>

                  {hasStock && (
                    <p className="mt-3 text-[11px] text-gray-500">
                      Stok: {product.stock} {unit || ''}
                    </p>
                  )}
                  {!hasStock && unit && (
                    <p className="mt-3 text-[11px] text-gray-500">
                      Satuan: {unit}
                    </p>
                  )}

                  {product.priceOffline !== undefined && (
                    <p className="mt-2 text-[11px] text-gray-500">
                      Offline: Rp{Number(product.priceOffline).toLocaleString('id-ID')}
                    </p>
                  )}
                  {product.priceOnline !== undefined && (
                    <p className="mt-1 text-[11px] text-gray-500">
                      Online: Rp{Number(product.priceOnline).toLocaleString('id-ID')}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => toggle(key)}
                  aria-pressed={isPicked}
                  className={`mt-4 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition-colors ${
                    isPicked
                      ? 'bg-[#C6F25E] text-black'
                      : 'bg-black text-white hover:bg-gray-800'
                  }`}
                >
                  {isPicked && <Check size={14} />}
                  {isPicked ? 'Dipilih' : 'Pilih Produk'}
                </button>
              </article>
            );
          })}

          {list.length === 0 && (
            <div className="col-span-full rounded-xl border border-dashed border-gray-200 bg-white py-10 text-center text-sm text-gray-400">
              Produk tidak ditemukan.
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-gray-100 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
        <button
          type="button"
          onClick={onCancel}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-gray-200 px-4 py-3 text-xs font-medium text-gray-700 hover:bg-gray-50 sm:w-auto sm:py-2.5"
        >
          <ArrowLeft size={14} /> Batal
        </button>
        <button
          type="button"
          disabled={picked.length === 0}
          onClick={handleConfirm}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black px-5 py-3 text-xs font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-300 sm:w-auto sm:py-2.5"
        >
          Okey ({picked.length})
          <Check size={14} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
        </button>
      </div>
    </div>
  );
}

ProductPicker.propTypes = {
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  onCancel: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
};

export default ProductPicker;
