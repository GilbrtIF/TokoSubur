import PropTypes from 'prop-types';
import { Plus, Trash2 } from 'lucide-react';
import { JENIS_OPTIONS } from '../../../utils/stockUtils';
import { getRepackChildren, hasValidParentRelation } from '../../../utils/manualStockUtils';
import ManualStockRepackFields from './ManualStockRepackFields';

const field =
  'w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-800 outline-none focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20';

function ManualStockProductCard({
  row,
  products,
  onUpdate,
  onAddRepack,
  onUpdateRepack,
  onRemoveRepack,
  onRemove,
}) {
  const rowProduct = products.find((product) => product.sku === row.sku);
  const eligibleRepackProducts = getRepackChildren(products, row.sku);
  const canUseRepack =
    hasValidParentRelation(rowProduct) || eligibleRepackProducts.length > 0;
  const hasRepackChildren = (row.repacks?.length || 0) > 0;

  return (
    <article className="w-full min-w-0 overflow-hidden rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      <div className="flex min-w-0 items-start justify-between gap-2 border-b border-gray-100 pb-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold text-gray-900">
            {row.name}
          </p>
          <p className="mt-1 break-all font-mono text-[11px] text-gray-400">
            {row.sku}
          </p>
        </div>
        <button
          type="button"
          aria-label="Hapus produk"
          onClick={onRemove}
          className="shrink-0 rounded-lg p-2 text-red-400 transition-colors hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 size={17} />
        </button>
      </div>

      <div className="mt-3 grid min-w-0 grid-cols-2 gap-3">
        <label className="block min-w-0">
          <span className="mb-1 block text-[11px] font-semibold text-gray-500">
            Jenis Mutasi
          </span>
          <select
            value={row.type}
            onChange={(event) =>
              onUpdate(row.rowId, 'type', event.target.value)
            }
            className={field}
          >
            {JENIS_OPTIONS.map((jenis) => (
              <option
                key={jenis}
                value={jenis}
                disabled={jenis === 'Repack' && !canUseRepack}
              >
                {jenis}
                {jenis === 'Repack' && !canUseRepack
                  ? ' (Belum tersedia)'
                  : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="block min-w-0">
          <span className="mb-1 block text-[11px] font-semibold text-gray-500">
            Qty
          </span>
          <input
            type="number"
            min="1"
            value={row.qty}
            disabled={row.type === 'Repack' && hasRepackChildren}
            onChange={(event) =>
              onUpdate(row.rowId, 'qty', event.target.value)
            }
            className={`${field} disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400`}
          />
        </label>
      </div>

      <label className="mt-3 block min-w-0">
        <span className="mb-1 block text-[11px] font-semibold text-gray-500">
          Keterangan
        </span>
        <input
          value={row.note}
          onChange={(event) =>
            onUpdate(row.rowId, 'note', event.target.value)
          }
          placeholder="Keterangan (opsional)"
          className={field}
        />
      </label>

      {row.type === 'Repack' && eligibleRepackProducts.length > 0 && (
        <button
          type="button"
          onClick={() => onAddRepack(row.rowId)}
          className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-green-300 bg-green-50/50 px-3 py-2 text-xs font-semibold text-green-700 hover:bg-green-50"
        >
          <Plus size={14} /> Tambah Produk Repack
        </button>
      )}

      {row.type === 'Repack' && (
        <ManualStockRepackFields
          variant="card"
          row={row}
          products={products}
          onUpdateRepack={onUpdateRepack}
          onRemoveRepack={onRemoveRepack}
        />
      )}
    </article>
  );
}

ManualStockProductCard.propTypes = {
  row: PropTypes.object.isRequired,
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  onUpdate: PropTypes.func.isRequired,
  onAddRepack: PropTypes.func.isRequired,
  onUpdateRepack: PropTypes.func.isRequired,
  onRemoveRepack: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
};

export default ManualStockProductCard;
