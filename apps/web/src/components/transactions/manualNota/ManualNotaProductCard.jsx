import PropTypes from 'prop-types';
import { X } from 'lucide-react';
import { formatRupiah } from '../../../utils/transactionUtils';
import { lineTotal } from '../../../utils/manualNotaUtils';

const inputClass =
  'min-h-10 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none transition focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20 disabled:cursor-not-allowed disabled:bg-gray-100';

function ManualNotaProductCard({ row, index, onUpdate, onRemove, disabled }) {
  return (
    <article className="w-full min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      <div className="flex min-w-0 items-start justify-between gap-2 border-b border-gray-100 pb-3">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
            Produk {index + 1}
          </p>
          <p className="mt-1 break-words text-sm font-semibold text-gray-900">
            {row.name}
          </p>
          <p className="mt-1 break-all font-mono text-[11px] text-gray-400">
            {row.sku}
          </p>
        </div>

        <button
          type="button"
          aria-label={`Hapus ${row.name}`}
          disabled={disabled}
          onClick={() => onRemove(row.key)}
          className="shrink-0 rounded-lg p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <X size={17} />
        </button>
      </div>

      <div className="mt-3 grid min-w-0 grid-cols-2 gap-3">
        <label className="block min-w-0">
          <span className="mb-1 block text-[11px] font-semibold text-gray-500">
            Jumlah
          </span>
          <input
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={row.qty}
            disabled={disabled}
            onChange={(event) =>
              onUpdate(row.key, 'qty', event.target.value)
            }
            className={inputClass}
          />
        </label>

        <label className="block min-w-0">
          <span className="mb-1 block text-[11px] font-semibold text-gray-500">
            Harga Satuan (Rp)
          </span>
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={row.hargaSatuan}
            disabled={disabled}
            onChange={(event) =>
              onUpdate(row.key, 'hargaSatuan', event.target.value)
            }
            className={inputClass}
          />
        </label>

        <label className="col-span-2 block min-w-0">
          <span className="mb-1 block text-[11px] font-semibold text-gray-500">
            Diskon (Rp)
          </span>
          <input
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={row.diskonRp}
            disabled={disabled}
            onChange={(event) =>
              onUpdate(row.key, 'diskonRp', event.target.value)
            }
            className={inputClass}
          />
        </label>
      </div>

      <div className="mt-3 flex min-w-0 items-center justify-between gap-2 rounded-lg bg-[#FAF9F6] p-3">
        <span className="text-xs font-medium text-gray-500">Total Produk</span>
        <span className="break-words text-right text-sm font-bold text-gray-900">
          {formatRupiah(lineTotal(row))}
        </span>
      </div>
    </article>
  );
}

ManualNotaProductCard.propTypes = {
  row: PropTypes.shape({
    key: PropTypes.string.isRequired,
    sku: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    qty: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    hargaSatuan: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    diskonRp: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
  }).isRequired,
  index: PropTypes.number.isRequired,
  onUpdate: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
};

export default ManualNotaProductCard;
