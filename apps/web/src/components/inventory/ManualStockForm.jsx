import { useState } from 'react';
import PropTypes from 'prop-types';
import { ArrowLeft, Calendar, Check, FileText, Plus, Search, Trash2 } from 'lucide-react';
import { saveManualStock, getErrorMessage } from '../../services/stockImportService';
import { JENIS_OPTIONS } from '../../utils/stockUtils';

const field = 'w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-800';

function ManualStockForm({ date, onDateChange, rows, setRows, products, onAddProduct, onClose, onSuccess }) {
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const q = search.trim().toLowerCase();
  const visible = rows.filter((r) => `${r.name} ${r.sku}`.toLowerCase().includes(q));

  const updateRow = (rowId, key, value) =>
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, [key]: value } : r)));

  const addRepack = (rowId) =>
    setRows((prev) =>
      prev.map((r) =>
        r.rowId === rowId
          ? { ...r, repacks: [...r.repacks, { repackId: `rep-${Date.now()}`, sku: '', name: '', qty: 1 }] }
          : r,
      ),
    );

  const updateRepack = (rowId, repackId, patch) =>
    setRows((prev) =>
      prev.map((r) =>
        r.rowId === rowId
          ? { ...r, repacks: r.repacks.map((c) => (c.repackId === repackId ? { ...c, ...patch } : c)) }
          : r,
      ),
    );

  const removeRepack = (rowId, repackId) =>
    setRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, repacks: r.repacks.filter((c) => c.repackId !== repackId) } : r)),
    );

  const skuCount = new Set(rows.map((r) => r.sku)).size;
  const repackCount = rows.reduce((sum, r) => sum + r.repacks.length, 0);

  const handleConfirm = async () => {
    if (rows.length === 0) return setError('Tambahkan minimal 1 produk.');
    if (rows.some((r) => !(Number(r.qty) > 0))) return setError('Qty setiap baris harus lebih dari 0.');
    if (rows.some((r) => r.repacks.some((c) => !c.sku || !(Number(c.qty) > 0)))) {
      return setError('Setiap baris repack harus punya produk kemasan dan qty lebih dari 0.');
    }
    setError('');
    setSubmitting(true);
    try {
      const result = await saveManualStock({ date, items: rows });
      onSuccess?.(result);
      return onClose();
    } catch (err) {
      setError(getErrorMessage(err));
      return setSubmitting(false);
    }
  };

  return (
    <>
      <div className="flex-1 space-y-5 overflow-y-auto p-6">
        <div className="grid gap-4 rounded-2xl bg-[#FAF9F6] p-4 sm:grid-cols-2">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Tanggal Pencatatan
            <div className="relative mt-1">
              <Calendar size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input type="date" value={date} onChange={(e) => onDateChange(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-sm font-normal normal-case" />
            </div>
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Cari Produk / SKU
            <div className="relative mt-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama produk atau SKU" className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-8 pr-3 text-sm font-normal normal-case" />
            </div>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="text-xs text-gray-500">
                <th className="py-2 pr-2 font-medium">Produk</th>
                <th className="w-40 py-2 pr-2 font-medium">Jenis</th>
                <th className="w-28 py-2 pr-2 font-medium">Qty</th>
                <th className="py-2 pr-2 font-medium">Keterangan</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr><td colSpan={5} className="py-8 text-center text-gray-400">{rows.length === 0 ? 'Belum ada produk. Klik Tambah Produk.' : 'Tidak ada produk yang cocok.'}</td></tr>
              )}
              {visible.map((r) => (
                <FormRows key={r.rowId} row={r} products={products} onUpdate={updateRow} onAddRepack={addRepack} onUpdateRepack={updateRepack} onRemoveRepack={removeRepack}
                  onRemove={() => setRows((prev) => prev.filter((x) => x.rowId !== r.rowId))} />
              ))}
            </tbody>
          </table>
          <button type="button" onClick={onAddProduct} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 py-2 text-xs text-gray-700 hover:bg-gray-50">
            <Plus size={14} /> Tambah Produk
          </button>
        </div>

        <div className="flex items-center gap-3 rounded-2xl bg-[#FAF9F6] p-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#C6F25E]/50"><FileText size={16} /></span>
          <div>
            <p className="text-sm font-semibold text-gray-900">
              {repackCount > 0 ? `${skuCount} SKU induk + ${repackCount} turunan repack akan diperbarui` : `Stok dari ${skuCount} SKU akan diperbarui`}
            </p>
            <p className="text-xs text-gray-500">Baris yang disimpan akan langsung memperbarui stok dan mencatat riwayat mutasi.</p>
          </div>
        </div>

        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>

      <div className="flex items-center justify-between border-t border-gray-100 p-4">
        <button type="button" onClick={onClose} className="flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-xs">
          <ArrowLeft size={14} /> Kembali ke Manajemen Stok
        </button>
        <button type="button" onClick={handleConfirm} disabled={submitting} className="flex items-center gap-2 rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:bg-gray-400">
          {submitting ? 'Menyimpan...' : 'Konfirmasi dan Perbarui Stok'} <Check size={14} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
        </button>
      </div>
    </>
  );
}

// Satu baris produk + baris turunan repack di bawahnya
function FormRows({ row, products, onUpdate, onAddRepack, onUpdateRepack, onRemoveRepack, onRemove }) {
  const choices = products.filter((p) => p.sku !== row.sku);
  return (
    <>
      <tr className="border-t border-gray-100 align-top">
        <td className="py-3 pr-2">
          <p className="text-sm font-medium text-gray-900">{row.name}</p>
          <p className="font-mono text-[11px] text-gray-400">{row.sku}</p>
          {row.type === 'Repack' && (
            <button type="button" onClick={() => onAddRepack(row.rowId)} className="mt-1 flex items-center gap-1 text-xs font-semibold text-green-700">
              <Plus size={13} /> Tambah Repack
            </button>
          )}
        </td>
        <td className="py-3 pr-2">
          <select value={row.type} onChange={(e) => onUpdate(row.rowId, 'type', e.target.value)} className={field}>
            {JENIS_OPTIONS.map((j) => <option key={j} value={j}>{j}</option>)}
          </select>
        </td>
        <td className="py-3 pr-2"><input type="number" min="1" value={row.qty} onChange={(e) => onUpdate(row.rowId, 'qty', e.target.value)} className={field} /></td>
        <td className="py-3 pr-2"><input value={row.note} onChange={(e) => onUpdate(row.rowId, 'note', e.target.value)} placeholder="-" className={field} /></td>
        <td className="py-3">
          <button type="button" aria-label="Hapus baris" onClick={onRemove} className="text-red-500"><Trash2 size={16} /></button>
        </td>
      </tr>
      {row.type === 'Repack' && row.repacks.map((c) => (
        <tr key={c.repackId} className="bg-green-50/40">
          <td className="py-2 pl-6 pr-2">
            <select
              value={c.sku}
              onChange={(e) => {
                const p = products.find((x) => x.sku === e.target.value);
                onUpdateRepack(row.rowId, c.repackId, { sku: p ? p.sku : '', name: p ? p.name : '' });
              }}
              className={field}
            >
              <option value="">Pilih produk kemasan</option>
              {choices.map((p) => <option key={p.id} value={p.sku}>{p.name} ({p.sku})</option>)}
            </select>
          </td>
          <td className="py-2 pr-2 text-xs text-gray-600">Hasil Repack</td>
          <td className="py-2 pr-2"><input type="number" min="1" value={c.qty} onChange={(e) => onUpdateRepack(row.rowId, c.repackId, { qty: e.target.value })} className={field} /></td>
          <td className="py-2 pr-2 text-xs text-gray-400">Kemasan hasil repack</td>
          <td className="py-2"><button type="button" aria-label="Hapus repack" onClick={() => onRemoveRepack(row.rowId, c.repackId)} className="text-gray-400 hover:text-red-500"><Trash2 size={14} /></button></td>
        </tr>
      ))}
    </>
  );
}

const rowShape = PropTypes.shape({ rowId: PropTypes.string.isRequired, repacks: PropTypes.array.isRequired });

FormRows.propTypes = {
  row: rowShape.isRequired,
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  onUpdate: PropTypes.func.isRequired,
  onAddRepack: PropTypes.func.isRequired,
  onUpdateRepack: PropTypes.func.isRequired,
  onRemoveRepack: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
};

ManualStockForm.propTypes = {
  date: PropTypes.string.isRequired,
  onDateChange: PropTypes.func.isRequired,
  rows: PropTypes.arrayOf(rowShape).isRequired,
  setRows: PropTypes.func.isRequired,
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  onAddProduct: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

export default ManualStockForm;
