
import PropTypes from 'prop-types';
import { REASONS, getDiff } from '../../utils/opnameData';

const inputClass =
  'w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20';

function formatDiff(diff) {
  if (diff === null) return '-';
  return diff > 0 ? `+${diff}` : String(diff);
}

function diffColor(diff) {
  if (diff === null) return 'bg-gray-100 text-gray-500';
  if (diff < 0) return 'bg-red-50 text-red-600';
  if (diff > 0) return 'bg-green-50 text-green-700';
  return 'bg-gray-100 text-gray-600';
}

function OpnameStepTable({ label, items, values, onChange }) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-gray-100 bg-white p-8 text-center text-sm text-gray-400">
        Tidak ada {label.toLowerCase()} yang cocok.
      </div>
    );
  }

  return (
    <div className="w-full min-w-0">

      {/* MOBILE & TABLET: CARD VIEW */}
      <div className="grid grid-cols-1 gap-3 lg:hidden">
        {items.map((item) => {
          const value = values[item.sku] || {
            physical: '',
            reason: '',
            note: '',
          };

          const diff = getDiff(item, value.physical);
          const hasDiff = diff !== null && diff !== 0;

          return (
            <article
              key={item.sku}
              className="w-full min-w-0 overflow-hidden rounded-xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4"
            >
              {/* PRODUCT INFORMATION */}
              <div className="min-w-0 border-b border-gray-100 pb-3">
                <h3 className="break-words text-sm font-semibold text-gray-900">
                  {item.name}
                </h3>

                <p className="mt-1 break-all font-mono text-[11px] text-gray-400">
                  {item.sku}
                </p>
              </div>

              {/* SYSTEM STOCK & DISCREPANCY */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="min-w-0 rounded-lg bg-gray-50 p-3">
                  <p className="text-[10px] font-medium uppercase text-gray-500">
                    Stok Sistem
                  </p>

                  <p className="mt-1 break-words text-sm font-semibold text-gray-800">
                    {item.stock ?? 0} {item.unit || ''}
                  </p>
                </div>

                <div className="min-w-0 rounded-lg bg-gray-50 p-3">
                  <p className="text-[10px] font-medium uppercase text-gray-500">
                    Selisih
                  </p>

                  <span
                    className={`mt-1 inline-flex rounded-md px-2 py-1 text-xs font-semibold ${diffColor(diff)}`}
                  >
                    {formatDiff(diff)}
                  </span>
                </div>
              </div>

              {/* PHYSICAL STOCK INPUT */}
              <div className="mt-3 min-w-0">
                <label
                  htmlFor={`physical-${item.sku}`}
                  className="mb-1 block text-xs font-semibold text-gray-700"
                >
                  Stok Fisik {item.unit ? `(${item.unit})` : ''}
                </label>

                <input
                  id={`physical-${item.sku}`}
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  placeholder="Masukkan stok fisik"
                  value={value.physical}
                  onChange={(e) =>
                    onChange(item.sku, 'physical', e.target.value)
                  }
                  className={inputClass}
                />
              </div>

              {/* REASON */}
              <div className="mt-3 min-w-0">
                <label
                  htmlFor={`reason-${item.sku}`}
                  className="mb-1 block text-xs font-semibold text-gray-700"
                >
                  Alasan Selisih
                </label>

                <select
                  id={`reason-${item.sku}`}
                  value={value.reason}
                  disabled={!hasDiff}
                  onChange={(e) =>
                    onChange(item.sku, 'reason', e.target.value)
                  }
                  className={`${inputClass} disabled:bg-gray-50 disabled:text-gray-400 ${
                    hasDiff && !value.reason ? 'border-red-300' : ''
                  }`}
                >
                  <option value="">
                    {hasDiff ? 'Pilih alasan selisih' : 'Tidak ada selisih'}
                  </option>

                  {REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              </div>

              {/* NOTES */}
              <div className="mt-3 min-w-0">
                <label
                  htmlFor={`note-${item.sku}`}
                  className="mb-1 block text-xs font-semibold text-gray-700"
                >
                  Keterangan
                </label>

                <input
                  id={`note-${item.sku}`}
                  type="text"
                  placeholder="Keterangan tambahan (opsional)"
                  value={value.note}
                  onChange={(e) =>
                    onChange(item.sku, 'note', e.target.value)
                  }
                  className={inputClass}
                />
              </div>
            </article>
          );
        })}
      </div>

      {/* DESKTOP: TABLE VIEW */}
      <div className="hidden lg:block w-full overflow-x-auto rounded-xl border border-gray-100 bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-gray-50">
            <tr className="text-left text-xs text-gray-500">
              <th className="px-3 py-3 font-medium">{label}</th>
              <th className="px-3 py-3 font-medium">Stok Sistem</th>
              <th className="px-3 py-3 font-medium">Stok Fisik</th>
              <th className="px-3 py-3 font-medium">Selisih</th>
              <th className="px-3 py-3 font-medium">Alasan Selisih</th>
              <th className="px-3 py-3 font-medium">Keterangan</th>
            </tr>
          </thead>

          <tbody>
            {items.map((item) => {
              const value = values[item.sku] || {
                physical: '',
                reason: '',
                note: '',
              };

              const diff = getDiff(item, value.physical);
              const hasDiff = diff !== null && diff !== 0;

              return (
                <tr key={item.sku} className="border-t border-gray-100">
                  <td className="px-3 py-3">
                    <p className="font-medium text-gray-900">
                      {item.name}
                    </p>
                    <p className="font-mono text-[11px] text-gray-400">
                      {item.sku}
                    </p>
                  </td>

                  <td className="px-3 py-3">
                    {item.stock} {item.unit || ''}
                  </td>

                  <td className="px-3 py-3">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={value.physical}
                      onChange={(e) =>
                        onChange(item.sku, 'physical', e.target.value)
                      }
                      className={inputClass}
                    />
                  </td>

                  <td className="px-3 py-3 font-semibold">
                    {formatDiff(diff)}
                  </td>

                  <td className="px-3 py-3">
                    <select
                      value={value.reason}
                      disabled={!hasDiff}
                      onChange={(e) =>
                        onChange(item.sku, 'reason', e.target.value)
                      }
                      className={inputClass}
                    >
                      <option value="">Pilih alasan</option>
                      {REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td className="px-3 py-3">
                    <input
                      type="text"
                      value={value.note}
                      placeholder="Keterangan"
                      onChange={(e) =>
                        onChange(item.sku, 'note', e.target.value)
                      }
                      className={inputClass}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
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
