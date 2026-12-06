import { Fragment } from 'react';
import PropTypes from 'prop-types';
import { Plus, Trash2 } from 'lucide-react';
import { JENIS_OPTIONS } from '../../../utils/stockUtils';
import { getRepackChildren, hasValidParentRelation } from '../../../utils/manualStockUtils';
import ManualStockRepackFields from './ManualStockRepackFields';

const field =
  'w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-800 outline-none focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20';

function ManualStockProductTable({
  rows,
  allRowsCount,
  products,
  onUpdate,
  onAddRepack,
  onUpdateRepack,
  onRemoveRepack,
  onRemove,
}) {
  return (
    <div className="w-full min-w-0 overflow-x-auto rounded-xl border border-gray-100 bg-white">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-gray-50">
          <tr className="text-xs text-gray-500">
            <th className="px-3 py-3 font-medium">Produk</th>
            <th className="w-40 px-3 py-3 font-medium">Jenis</th>
            <th className="w-28 px-3 py-3 font-medium">Qty</th>
            <th className="px-3 py-3 font-medium">Keterangan</th>
            <th className="w-10 px-3 py-3" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={5} className="py-8 text-center text-gray-400">
                {allRowsCount === 0
                  ? 'Belum ada produk. Klik Tambah Produk.'
                  : 'Tidak ada produk yang cocok.'}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const rowProduct = products.find(
                (product) => product.sku === row.sku,
              );
              const eligibleRepackProducts = getRepackChildren(products, row.sku);
              const canUseRepack =
                hasValidParentRelation(rowProduct) ||
                eligibleRepackProducts.length > 0;
              const hasRepackChildren = (row.repacks?.length || 0) > 0;

              return (
                <Fragment key={row.rowId}>
                  <tr className="border-t border-gray-100 align-top">
                    <td className="px-3 py-3">
                      <p className="text-sm font-medium text-gray-900">{row.name}</p>
                      <p className="font-mono text-[11px] text-gray-400">
                        {row.sku}
                      </p>
                      {row.type === 'Repack' && eligibleRepackProducts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onAddRepack(row.rowId)}
                          className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-green-700 hover:text-green-800"
                        >
                          <Plus size={13} /> Tambah Repack
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-3">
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
                    </td>
                    <td className="px-3 py-3">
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
                    </td>
                    <td className="px-3 py-3">
                      <input
                        value={row.note}
                        onChange={(event) =>
                          onUpdate(row.rowId, 'note', event.target.value)
                        }
                        placeholder="-"
                        className={field}
                      />
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        aria-label="Hapus baris"
                        onClick={() => onRemove(row.rowId)}
                        className="p-1 text-red-400 transition-colors hover:text-red-600"
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                  <ManualStockRepackFields
                    key={`${row.rowId}-repacks`}
                    variant="table"
                    row={row}
                    products={products}
                    onUpdateRepack={onUpdateRepack}
                    onRemoveRepack={onRemoveRepack}
                  />
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

ManualStockProductTable.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  allRowsCount: PropTypes.number.isRequired,
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  onUpdate: PropTypes.func.isRequired,
  onAddRepack: PropTypes.func.isRequired,
  onUpdateRepack: PropTypes.func.isRequired,
  onRemoveRepack: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
};

export default ManualStockProductTable;
