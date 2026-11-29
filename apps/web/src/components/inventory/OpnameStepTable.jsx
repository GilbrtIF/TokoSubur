import PropTypes from 'prop-types';
import { REASONS, getDiff } from '../../utils/opnameData';

const inputClass = 'w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm';

function OpnameStepTable({ label, items, values, onChange }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-500">
            <th className="py-2 pr-2 font-medium">{label}</th>
            <th className="py-2 pr-2 font-medium">Stok sistem</th>
            <th className="w-28 py-2 pr-2 font-medium">Stok fisik</th>
            <th className="py-2 pr-2 font-medium">Selisih</th>
            <th className="w-44 py-2 pr-2 font-medium">Alasan selisih</th>
            <th className="py-2 font-medium">Keterangan</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && (
            <tr><td colSpan={6} className="py-8 text-center text-gray-400">Tidak ada data yang cocok.</td></tr>
          )}
          {items.map((item) => {
            const v = values[item.sku] || { physical: '', reason: '', note: '' };
            const diff = getDiff(item, v.physical);
            const hasDiff = diff !== null && diff !== 0;
            return (
              <tr key={item.sku} className="border-t border-gray-100">
                <td className="py-2 pr-2">
                  <p className="font-medium text-gray-900">{item.name}</p>
                  <p className="font-mono text-[11px] text-gray-400">{item.sku}</p>
                </td>
                <td className="py-2 pr-2 text-gray-700">{item.stock}</td>
                <td className="py-2 pr-2">
                  <input type="number" min="0" placeholder="Isi" value={v.physical} onChange={(e) => onChange(item.sku, 'physical', e.target.value)} className={inputClass} />
                </td>
                <td className={`py-2 pr-2 font-medium ${hasDiff ? 'text-red-500' : 'text-gray-500'}`}>{diff === null ? '-' : diff}</td>
                <td className="py-2 pr-2">
                  <select value={v.reason} onChange={(e) => onChange(item.sku, 'reason', e.target.value)} className={`${inputClass} ${hasDiff && !v.reason ? 'border-red-300' : ''}`}>
                    <option value="">Pilih alasan</option>
                    {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </td>
                <td className="py-2">
                  <input value={v.note} placeholder="Tulis keterangan" onChange={(e) => onChange(item.sku, 'note', e.target.value)} className={inputClass} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

OpnameStepTable.propTypes = {
  label: PropTypes.string.isRequired,
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
  values: PropTypes.object.isRequired,
  onChange: PropTypes.func.isRequired,
};

export default OpnameStepTable;