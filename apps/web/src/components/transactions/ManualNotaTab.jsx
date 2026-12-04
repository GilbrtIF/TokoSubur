import { useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { ArrowLeft, Check, Layers, Plus, Search, X } from 'lucide-react';
import { formatRupiah, todayString } from '../../utils/transactionUtils';

// TODO: ganti dengan daftar produk dari inventory/API
const PRODUCTS = [
  { sku: 'PUP-URE-001', name: 'Pupuk Urea 50 kg', price: 310000 },
  { sku: 'PUP-SP36-003', name: 'Pupuk SP-36 50 kg', price: 250000 },
  { sku: 'PES-INR-001', name: 'Insektisida Regent 100 mL', price: 185000 },
  { sku: 'BNH-PAD-001', name: 'Benih Padi Inpari-32 5 kg', price: 160000 },
];

const lineTotal = (r) => Math.max(0, r.qty * r.price - r.discount);
const inputClass = 'w-full rounded-lg border border-gray-200 px-2 py-1.5 text-sm';

function ManualNotaTab({ onClose, onSave }) {
  const searchRef = useRef(null);
  const [date, setDate] = useState(todayString());
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return PRODUCTS;
    return PRODUCTS.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(q));
  }, [search]);

  const addProduct = (p) => {
    setRows((prev) => [...prev, { key: `${p.sku}-${Date.now()}`, ...p, qty: 1, discount: 0, notaNo: 'NOTA-001', note: '' }]);
    setSearch('');
    setOpen(false);
    setError('');
  };

  // Baris kosong: produk dipilih lewat dropdown di dalam tabel
  const addEmptyRow = () => {
    setRows((prev) => [...prev, { key: `new-${Date.now()}`, sku: '', name: '', price: 0, qty: 1, discount: 0, notaNo: 'NOTA-001', note: '' }]);
    setError('');
  };

  const pickForRow = (key, sku) => {
    const p = PRODUCTS.find((x) => x.sku === sku);
    if (!p) return;
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };

  const updateRow = (key, field, value) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)));

  const skuCount = new Set(rows.map((r) => r.sku)).size;

  const handleConfirm = () => {
    if (rows.length === 0) return setError('Tambahkan minimal satu produk.');
    if (rows.some((r) => !r.sku)) return setError('Pilih produk di setiap baris.');
    if (rows.some((r) => !r.notaNo.trim())) return setError('No Nota wajib diisi di setiap baris.');
    if (rows.some((r) => !(r.qty > 0))) return setError('Jumlah (Jml) harus lebih dari 0.');
    onSave(
      rows.map((r, i) => ({
        id: `${Date.now()}-${i}`,
        date,
        orderNo: r.notaNo.trim(),
        channel: 'Offline',
        type: 'Offline',
        name: r.name,
        sku: r.sku,
        price: r.price,
        qty: r.qty,
        total: lineTotal(r),
        source: 'Input Nota',
      })),
    );
  };

  return (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto p-6">
        <div className="grid gap-4 rounded-2xl bg-[#FAF9F6] p-4 md:grid-cols-2">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Tanggal Pencatatan
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} mt-1 bg-white font-normal normal-case`} />
          </label>
          <div className="relative text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Cari Produk / SKU
            <div className="relative mt-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                placeholder="Cari nama produk atau SKU"
                className={`${inputClass} bg-white py-2 pl-8 font-normal normal-case`}
              />
            </div>
            {open && results.length > 0 && (
              <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-gray-100 bg-white shadow-lg">
                {results.map((p) => (
                  <li key={p.sku}>
                    <button type="button" onClick={() => addProduct(p)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm normal-case hover:bg-gray-50">
                      <span className="font-medium text-gray-900">{p.name} <span className="font-mono text-[11px] text-gray-400">{p.sku}</span></span>
                      <span className="text-xs text-gray-500">{formatRupiah(p.price)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="py-2 pr-2 font-medium">No Nota</th>
                <th className="py-2 pr-2 font-medium">Nama Barang</th>
                <th className="w-20 py-2 pr-2 font-medium">Jml</th>
                <th className="py-2 pr-2 text-right font-medium">Harga</th>
                <th className="w-28 py-2 pr-2 font-medium">Disc (Rp)</th>
                <th className="py-2 pr-2 text-right font-medium">Total</th>
                <th className="py-2 pr-2 font-medium">Ket</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={8} className="py-8 text-center text-gray-400">Belum ada produk. Klik kolom pencarian atau tombol Tambah Produk.</td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-gray-100">
                  <td className="py-2 pr-2"><input value={r.notaNo} onChange={(e) => updateRow(r.key, 'notaNo', e.target.value)} className={inputClass} /></td>
                  <td className="py-2 pr-2">
                    {r.sku ? (
                      <>
                        <p className="font-medium text-gray-900">{r.name}</p>
                        <p className="font-mono text-[11px] text-gray-400">{r.sku}</p>
                      </>
                    ) : (
                      <select value="" onChange={(e) => pickForRow(r.key, e.target.value)} className={inputClass}>
                        <option value="">Pilih produk...</option>
                        {PRODUCTS.map((p) => <option key={p.sku} value={p.sku}>{p.name} ({p.sku})</option>)}
                      </select>
                    )}
                  </td>
                  <td className="py-2 pr-2"><input type="number" min="1" value={r.qty} onChange={(e) => updateRow(r.key, 'qty', Number(e.target.value))} className={inputClass} /></td>
                  <td className="py-2 pr-2 text-right text-gray-700">{formatRupiah(r.price)}</td>
                  <td className="py-2 pr-2"><input type="number" min="0" value={r.discount} onChange={(e) => updateRow(r.key, 'discount', Number(e.target.value))} className={inputClass} /></td>
                  <td className="py-2 pr-2 text-right font-medium text-gray-900">{formatRupiah(lineTotal(r))}</td>
                  <td className="py-2 pr-2"><input value={r.note} onChange={(e) => updateRow(r.key, 'note', e.target.value)} placeholder="-" className={inputClass} /></td>
                  <td className="py-2">
                    <button type="button" aria-label="Hapus baris" onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))} className="text-gray-400 hover:text-red-500"><X size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button type="button" onClick={addEmptyRow} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 py-2 text-xs text-gray-600 hover:bg-gray-50">
          <Plus size={14} /> Tambah Produk
        </button>

        <div className="flex items-center gap-3 rounded-2xl bg-[#FAF9F6] p-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#C6F25E]/50"><Layers size={16} /></span>
          <div>
            <p className="text-sm font-semibold text-gray-900">Stok dari {skuCount} SKU akan diperbarui</p>
            <p className="text-xs text-gray-500">Baris yang disimpan akan langsung memperbarui stok dan mencatat riwayat mutasi.</p>
          </div>
        </div>

        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>

      <div className="flex items-center justify-between border-t border-gray-100 p-4">
        <button type="button" onClick={onClose} className="flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-xs">
          <ArrowLeft size={14} /> Kembali ke Manajemen Stok
        </button>
        <button type="button" onClick={handleConfirm} className="flex items-center gap-2 rounded-full bg-black px-5 py-2 text-xs font-medium text-white">
          Konfirmasi dan Perbarui Stok <Check size={14} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
        </button>
      </div>
    </>
  );
}

ManualNotaTab.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default ManualNotaTab;