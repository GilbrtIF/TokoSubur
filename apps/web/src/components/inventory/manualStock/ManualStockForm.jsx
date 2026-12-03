import PropTypes from 'prop-types';
import useManualStockForm from '../../../hooks/useManualStockForm';
import ManualStockInformation from './ManualStockInformation';
import ManualStockProductList from './ManualStockProductList';
import ManualStockSummary from './ManualStockSummary';
import ManualStockFooter from './ManualStockFooter';

function ManualStockForm({
  date,
  onDateChange,
  rows,
  setRows,
  products,
  onAddProduct,
  onClose,
  onSuccess,
}) {
  const form = useManualStockForm({
    date,
    rows,
    setRows,
    products,
    onClose,
    onSuccess,
  });

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      {/* Only the main content area scrolls. */}
      <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto overscroll-contain p-3 sm:p-6">
        <ManualStockInformation
          date={date}
          onDateChange={onDateChange}
          search={form.search}
          onSearchChange={form.setSearch}
        />

        <ManualStockProductList
          rows={form.visible}
          allRowsCount={rows.length}
          products={products}
          submitting={form.submitting}
          onAddProduct={onAddProduct}
          onUpdate={form.updateRow}
          onAddRepack={form.addRepack}
          onUpdateRepack={form.updateRepack}
          onRemoveRepack={form.removeRepack}
          onRemove={form.removeRow}
        />

        <ManualStockSummary
          skuCount={form.skuCount}
          repackCount={form.repackCount}
        />

        {form.error && (
          <p
            role="alert"
            className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm font-medium text-red-500"
          >
            {form.error}
          </p>
        )}
      </div>

      <ManualStockFooter
        onClose={onClose}
        onConfirm={form.handleConfirm}
        submitting={form.submitting}
      />
    </div>
  );
}

const rowShape = PropTypes.shape({
  rowId: PropTypes.string.isRequired,
  repacks: PropTypes.array,
});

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
