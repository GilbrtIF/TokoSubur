import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { ArrowLeft, Check, ClipboardList, Layers, Search } from 'lucide-react';
import OpnameStepTable from './OpnameStepTable';
import { DEFAULT_BULK_ITEMS, getDiff } from '../../utils/opnameData';
import { todayString } from '../../utils/stockUtils';
import { saveOpname } from '../../services/opnameService';

const STEPS = [
  { key: 'sku', title: 'Produk Jual per SKU', desc: 'Hitung kemasan yang siap dijual di toko', searchLabel: 'Cari Produk / SKU', placeholder: 'Cari nama produk atau SKU', tableLabel: 'Produk' },
  { key: 'bulk', title: 'Bahan Induk di Gudang', desc: 'Hitung karung/jeriken utuh yang belum dipecah', searchLabel: 'Cari Bahan Induk / Kode', placeholder: 'Cari nama bahan induk atau kode', tableLabel: 'Bahan induk' },
];

function OpnameBody({ products, bulkItems, onClose, onSuccess }) {
  const [step, setStep] = useState('sku');
  const [date, setDate] = useState(todayString());
  const [search, setSearch] = useState('');
  const [values, setValues] = useState({ sku: {}, bulk: {} });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const lists = { sku: products, bulk: bulkItems };
  const current = STEPS.find((s) => s.key === step);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lists[step].filter((i) => `${i.name} ${i.sku}`.toLowerCase().includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, step, products, bulkItems]);

  const handleChange = (sku, field, value) => {
    setError('');
    setValues((prev) => ({ ...prev, [step]: { ...prev[step], [sku]: { physical: '', reason: '', note: '', ...prev[step][sku], [field]: value } } }));
  };

  const filled = (key) =>
    lists[key]
      .map((item) => ({ item, v: values[key][item.sku] }))
      .filter(({ v }) => v && v.physical !== '')
      .map(({ item, v }) => ({ sku: item.sku, system: item.stock, physical: Number(v.physical), diff: getDiff(item, v.physical), reason: v.reason, note: v.note.trim() }));

  const diffCount = filled(step).filter((r) => r.diff !== 0).length;

  const switchStep = (key) => { setStep(key); setSearch(''); setError(''); };

  const handleSave = async () => {
    const sku = filled('sku');
    const bulk = filled('bulk');
    if (sku.length + bulk.length === 0) return setError('Isi stok fisik minimal satu baris.');
    if ([...sku, ...bulk].some((r) => r.diff !== 0 && !r.reason)) return setError('Pilih alasan selisih untuk baris yang stok fisiknya berbeda.');
    setSaving(true);
    try {
      const result = await saveOpname({ date, sku, bulk });
      if (onSuccess) onSuccess(result, { date, sku, bulk });
      onClose();
    } catch (e) {
      setError(e.message || 'Gagal menyimpan opname.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div role="dialog" aria-modal="true" className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[24px] bg-white shadow-xl">
        <div className="flex items-start gap-3 border-b border-gray-100 p-6">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-white"><ClipboardList size={18} /></span>
          <div>
            <h2 className="text-lg font-bold text-gray-900">Stok Opname</h2>
            <p className="text-xs text-gray-500">Hitung stok fisik dalam dua langkah: produk jual per SKU, lalu bahan induk di gudang</p>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            {STEPS.map((s, i) => (
              <button key={s.key} type="button" onClick={() => switchStep(s.key)} className={`flex items-center gap-3 rounded-2xl p-3 text-left ${step === s.key ? 'border border-gray-300 bg-white shadow-sm' : 'bg-[#FAF9F6]'}`}>
                <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${step === s.key ? 'bg-black text-white' : 'bg-gray-200 text-gray-500'}`}>{i + 1}</span>
                <span>
                  <span className="block text-sm font-semibold text-gray-900">{s.title}</span>
                  <span className="block text-xs text-gray-500">{s.desc}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 rounded-2xl bg-[#FAF9F6] p-4 md:grid-cols-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
              Tanggal Hitung
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm font-normal normal-case" />
            </label>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
              {current.searchLabel}
              <div className="relative mt-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={current.placeholder} className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-8 pr-2 text-sm font-normal normal-case" />
              </div>
            </label>
          </div>

          <OpnameStepTable label={current.tableLabel} items={visible} values={values[step]} onChange={handleChange} />

          <div className="flex items-center gap-3 rounded-2xl bg-[#FAF9F6] p-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#C6F25E]/50"><Layers size={16} /></span>
            <div>
              <p className="text-sm font-semibold text-gray-900">{diffCount} {step === 'sku' ? 'Produk' : 'Bahan induk'} mempunyai selisih</p>
              <p className="text-xs text-gray-500">
                {step === 'sku'
                  ? 'Saat disimpan, stok sistem per SKU disesuaikan dengan stok fisik. Bahan induk yang belum dipecah dihitung di langkah 2.'
                  : 'Hitung dalam satuan beli (karung/jeriken) yang belum dipecah. Kemasan hasil pecahan sudah dihitung di langkah 1 per SKU.'}
              </p>
            </div>
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}
        </div>

        <div className="flex items-center justify-between border-t border-gray-100 p-4">
          <button type="button" onClick={onClose} className="flex items-center gap-2 rounded-full border border-gray-200 px-4 py-2 text-xs">
            <ArrowLeft size={14} /> Kembali ke Manajemen Stok
          </button>
          <button type="button" disabled={saving} onClick={handleSave} className="flex items-center gap-2 rounded-full bg-black px-5 py-2 text-xs font-medium text-white disabled:opacity-60">
            {saving ? 'Menyimpan...' : 'Simpan dan Sesuaikan Stok'} <Check size={14} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
          </button>
        </div>
      </div>
    </div>
  );
}

OpnameBody.propTypes = {
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  bulkItems: PropTypes.arrayOf(PropTypes.object).isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

// Data inventory memakai `id` sebagai SKU dan `systemStock` sebagai stok
const normalize = (p) => ({ sku: p.sku || p.id, name: p.name, stock: p.systemStock ?? p.stock ?? 0 });

function OpnameModal({ isOpen, onClose, products = [], bulkItems = DEFAULT_BULK_ITEMS, onSuccess }) {
  if (!isOpen) return null;
  return <OpnameBody products={products.map(normalize)} bulkItems={bulkItems} onClose={onClose} onSuccess={onSuccess} />;
}

OpnameModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  products: PropTypes.arrayOf(PropTypes.object),
  bulkItems: PropTypes.arrayOf(PropTypes.object),
  onSuccess: PropTypes.func,
};

export default OpnameModal;