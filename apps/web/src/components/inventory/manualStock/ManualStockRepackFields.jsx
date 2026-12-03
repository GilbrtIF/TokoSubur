import PropTypes from 'prop-types';
import { Trash2 } from 'lucide-react';
import { getRepackChildren } from '../../../utils/manualStockUtils';

const field =
  'w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-800 outline-none focus:border-[#A3CC45] focus:ring-2 focus:ring-[#A3CC45]/20';

function ManualStockRepackFields({
  row,
  products,
  onUpdateRepack,
  onRemoveRepack,
  variant = 'card',
}) {
  const eligibleProducts = getRepackChildren(products, row.sku);
  const repacks = row.repacks || [];

  if (repacks.length === 0) return null;

  if (variant === 'table') {
    return repacks.map((child) => (
      <tr
        key={child.repackId}
        className="border-t border-green-100 bg-green-50/40"
      >
        <td className="py-2 pl-6 pr-2">
          <select
            value={child.sku}
            onChange={(event) => {
              const product = eligibleProducts.find(
                (item) => item.sku === event.target.value,
              );
              onUpdateRepack(row.rowId, child.repackId, {
                sku: product?.sku || '',
                name: product?.name || '',
              });
            }}
            className={field}
          >
            <option value="">Pilih produk kemasan</option>
            {eligibleProducts.map((product) => (
              <option key={product.sku} value={product.sku}>
                {product.name} ({product.sku}) · Faktor {product.faktorKeInduk}
              </option>
            ))}
          </select>
        </td>
        <td className="px-2 py-2 text-xs text-gray-600">Hasil Repack</td>
        <td className="px-2 py-2">
          <input
            type="number"
            min="1"
            value={child.qty}
            onChange={(event) =>
              onUpdateRepack(row.rowId, child.repackId, {
                qty: event.target.value,
              })
            }
            className={field}
          />
        </td>
        <td className="px-2 py-2 text-xs text-gray-400">
          Kemasan hasil repack
        </td>
        <td className="px-2 py-2">
          <button
            type="button"
            aria-label="Hapus repack"
            onClick={() => onRemoveRepack(row.rowId, child.repackId)}
            className="p-1 text-red-400 transition-colors hover:text-red-600"
          >
            <Trash2 size={14} />
          </button>
        </td>
      </tr>
    ));
  }

  return (
    <div className="mt-3 space-y-2 border-t border-green-100 pt-3">
      {repacks.map((child, index) => (
        <div
          key={child.repackId}
          className="min-w-0 rounded-lg border border-green-100 bg-green-50/50 p-3"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-green-800">
              Produk Repack {index + 1}
            </p>
            <button
              type="button"
              aria-label="Hapus produk repack"
              onClick={() => onRemoveRepack(row.rowId, child.repackId)}
              className="rounded-lg p-1.5 text-red-400 hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 size={15} />
            </button>
          </div>

          <label className="block min-w-0">
            <span className="mb-1 block text-[11px] font-medium text-gray-600">
              Pilih Produk Kemasan
            </span>
            <select
              value={child.sku}
              onChange={(event) => {
                const product = eligibleProducts.find(
                  (item) => item.sku === event.target.value,
                );
                onUpdateRepack(row.rowId, child.repackId, {
                  sku: product?.sku || '',
                  name: product?.name || '',
                });
              }}
              className={field}
            >
              <option value="">Pilih produk kemasan</option>
              {eligibleProducts.map((product) => (
                <option key={product.sku} value={product.sku}>
                  {product.name} ({product.sku}) · Faktor {product.faktorKeInduk}
                </option>
              ))}
            </select>
          </label>

          <label className="mt-3 block min-w-0">
            <span className="mb-1 block text-[11px] font-medium text-gray-600">
              Jumlah Kemasan
            </span>
            <input
              type="number"
              min="1"
              value={child.qty}
              onChange={(event) =>
                onUpdateRepack(row.rowId, child.repackId, {
                  qty: event.target.value,
                })
              }
              className={field}
            />
          </label>

          <p className="mt-2 text-[10px] leading-relaxed text-green-700">
            Kemasan hasil repack dari SKU induk.
          </p>
        </div>
      ))}
    </div>
  );
}

ManualStockRepackFields.propTypes = {
  row: PropTypes.object.isRequired,
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  onUpdateRepack: PropTypes.func.isRequired,
  onRemoveRepack: PropTypes.func.isRequired,
  variant: PropTypes.oneOf(['table', 'card']),
};

export default ManualStockRepackFields;
