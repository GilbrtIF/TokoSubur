import { useState } from 'react';
import PropTypes from 'prop-types';
import { Check } from 'lucide-react';

const numClass = 'w-20 rounded-lg border border-gray-200 px-2 py-1.5 text-right text-sm';

const toInput = (value) => (value === null || value === undefined ? '' : String(value));

function ReorderRow({ item, onSave, isSaving, rowError }) {
  const [draft, setDraft] = useState({
    stokMinimumManual: toInput(item.stokMinimumManual),
    titikPesanUlang: toInput(item.titikPesanUlang),
    stokPengaman: toInput(item.stokPengaman),
    leadTimeHari: toInput(item.leadTimeHari),
  });

  const dirty = Object.keys(draft).some((key) => draft[key] !== toInput(item[key]));

  const setField = (field) => (e) => setDraft((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSave = () => {
    // Hanya kirim field yang berubah. Kosong pada stokMinimumManual = kembali otomatis (null).
    const fields = {};
    Object.keys(draft).forEach((key) => {
      if (draft[key] === toInput(item[key])) return;
      if (draft[key] === '') {
        fields[key] = key === 'stokMinimumManual' ? null : undefined;
      } else {
        fields[key] = Number(draft[key]);
      }
    });
    Object.keys(fields).forEach((k) => fields[k] === undefined && delete fields[k]);
    if (Object.keys(fields).length === 0) return;
    onSave(item.sku, fields);
  };

  return (
    <>
      <tr className="border-t border-gray-100">
        <td className="py-3 pr-2">
          <p className="font-medium text-gray-900">{item.nama}</p>
          <p className="font-mono text-[11px] text-gray-400">{item.sku}</p>
        </td>
        <td className="px-2 py-3 text-center text-gray-700">
          {item.stokSaatIni} {item.satuanStok}
        </td>
        <td className="px-2 py-3">
          <input type="number" min="0" placeholder="Otomatis" value={draft.stokMinimumManual} onChange={setField('stokMinimumManual')} className={numClass} aria-label={`Stok minimum manual ${item.sku}`} />
        </td>
        <td className="px-2 py-3">
          <input type="number" min="0" value={draft.titikPesanUlang} onChange={setField('titikPesanUlang')} className={numClass} aria-label={`Titik pesan ulang ${item.sku}`} />
        </td>
        <td className="px-2 py-3">
          <input type="number" min="0" value={draft.stokPengaman} onChange={setField('stokPengaman')} className={numClass} aria-label={`Stok pengaman ${item.sku}`} />
        </td>
        <td className="px-2 py-3">
          <input type="number" min="0" max="365" step="1" value={draft.leadTimeHari} onChange={setField('leadTimeHari')} className={numClass} aria-label={`Lead time ${item.sku}`} />
          {item.sumberLeadTime && (
            <p className="mt-0.5 text-right text-[10px] text-gray-400">{item.sumberLeadTime}</p>
          )}
        </td>
        <td className="px-2 py-3 text-center text-gray-700">{item.ambangEfektif}</td>
        <td className="py-3 pl-2 text-right">
          <button
            type="button"
            disabled={!dirty || isSaving}
            onClick={handleSave}
            className="inline-flex items-center gap-1 rounded-full bg-black px-3 py-1.5 text-xs font-medium text-white disabled:bg-gray-300"
          >
            {isSaving ? '...' : <Check size={12} />} Simpan
          </button>
        </td>
      </tr>
      {rowError && (
        <tr>
          <td colSpan={8} className="pb-2 text-right text-xs text-red-600" role="alert">
            {rowError}
          </td>
        </tr>
      )}
    </>
  );
}

ReorderRow.propTypes = {
  item: PropTypes.object.isRequired,
  onSave: PropTypes.func.isRequired,
  isSaving: PropTypes.bool,
  rowError: PropTypes.string,
};

export default ReorderRow;
