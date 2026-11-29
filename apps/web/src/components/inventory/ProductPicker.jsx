import { useState } from 'react';
import PropTypes from 'prop-types';
import { ArrowLeft, Check, Search } from 'lucide-react';

function ProductPicker({ products, onCancel, onConfirm }) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState([]);

  const q = search.trim().toLowerCase();
  const list = products.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(q));

  const toggle = (id) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto p-6">
        <div className="rounded-2xl bg-[#FAF9F6] p-4">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Cari Produk / SKU
            <div className="relative mt-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama produk atau SKU"
                className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-sm font-normal normal-case"
              />
            </div>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          {list.map((p) => {
            const isPicked = picked.includes(p.id);
            return (
              <div key={p.id} className={`rounded-xl border p-4 ${isPicked ? 'border-green-600 ring-1 ring-green-600' : 'border-gray-200'}`}>
                <p className="text-sm font-semibold text-gray-900">{p.name}</p>
                <p className="mb-3 font-mono text-[11px] text-gray-400">{p.sku}</p>
                <button
                  type="button"
                  onClick={() => toggle(p.id)}
                  className={`flex w-full items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold ${isPicked ? 'bg-[#C6F25E] text-black' : 'bg-black text-white'}`}
                >
                  {isPicked && <Check size={13} />} {isPicked ? 'Dipilih' : 'Pilih'}
                </button>
              </div>
            );
          })}
          {list.length === 0 && <p className="col-span-full py-6 text-center text-sm text-gray-400">Produk tidak ditemukan.</p>}
        </div>

        <div className="rounded-2xl bg-[#FAF9F6] p-4">
          <p className="text-sm font-semibold text-gray-900">{picked.length} produk dipilih</p>
          <p className="text-xs text-gray-500">Klik Okey untuk menambahkan SKU terpilih ke daftar Input Manual.</p>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-gray-100 p-4">
        <button type="button" onClick={onCancel} className="flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-xs">
          <ArrowLeft size={14} /> Batal
        </button>
        <button
          type="button"
          disabled={picked.length === 0}
          onClick={() => onConfirm(products.filter((p) => picked.includes(p.id)))}
          className="flex items-center gap-2 rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:bg-gray-300"
        >
          Okey <Check size={14} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
        </button>
      </div>
    </>
  );
}

ProductPicker.propTypes = {
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  onCancel: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
};

export default ProductPicker;
