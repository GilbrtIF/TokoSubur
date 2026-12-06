import PropTypes from 'prop-types';
import { Plus } from 'lucide-react';
import ManualStockProductTable from './ManualStockProductTable';
import ManualStockProductCard from './ManualStockProductCard';

function ManualStockProductList({
  rows,
  allRowsCount,
  products,
  submitting,
  onAddProduct,
  onUpdate,
  onAddRepack,
  onUpdateRepack,
  onRemoveRepack,
  onRemove,
}) {
  const sharedProps = {
    rows,
    allRowsCount,
    products,
    onUpdate,
    onAddRepack,
    onUpdateRepack,
    onRemoveRepack,
    onRemove,
  };

  return (
    <div className="w-full min-w-0 space-y-3">
      <div className="hidden min-w-0 md:block">
        <ManualStockProductTable {...sharedProps} />
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 md:hidden">
        {rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-400">
            {allRowsCount === 0
              ? 'Belum ada produk. Klik Tambah Produk.'
              : 'Tidak ada produk yang cocok.'}
          </div>
        ) : (
          rows.map((row) => (
            <ManualStockProductCard
              key={row.rowId}
              row={row}
              products={products}
              onUpdate={onUpdate}
              onAddRepack={onAddRepack}
              onUpdateRepack={onUpdateRepack}
              onRemoveRepack={onRemoveRepack}
              onRemove={() => onRemove(row.rowId)}
            />
          ))
        )}
      </div>

      <button
        type="button"
        onClick={onAddProduct}
        disabled={submitting}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 bg-white py-3 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus size={14} /> Tambah Produk
      </button>
    </div>
  );
}

ManualStockProductList.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  allRowsCount: PropTypes.number.isRequired,
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  submitting: PropTypes.bool.isRequired,
  onAddProduct: PropTypes.func.isRequired,
  onUpdate: PropTypes.func.isRequired,
  onAddRepack: PropTypes.func.isRequired,
  onUpdateRepack: PropTypes.func.isRequired,
  onRemoveRepack: PropTypes.func.isRequired,
  onRemove: PropTypes.func.isRequired,
};

export default ManualStockProductList;
