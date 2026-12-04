import { useState } from 'react';
import PropTypes from 'prop-types';

import ProductPicker from '../../inventory/ProductPicker';
import useManualNota from '../../../hooks/useManualNota';
import ManualNotaInformation from './ManualNotaInformation';
import ManualNotaProductList from './ManualNotaProductList';
import ManualNotaSummary from './ManualNotaSummary';
import ManualNotaFooter from './ManualNotaFooter';

function ManualNotaTab({ onClose, onSave }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const nota = useManualNota({ onSave });

  const handleOpenPicker = () => {
    nota.setError('');

    if (nota.productsError) {
      nota.setError(
        nota.productsErrorMessage?.message || 'Gagal memuat daftar produk.',
      );
      return;
    }

    if (!nota.loadingProducts && !nota.submitting) {
      setPickerOpen(true);
    }
  };

  const handlePickedProducts = (selectedProducts) => {
    nota.addSelectedProducts(selectedProducts);
    setPickerOpen(false);
  };

  if (pickerOpen) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <ProductPicker
          products={nota.products}
          onCancel={() => setPickerOpen(false)}
          onConfirm={handlePickedProducts}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto overscroll-contain p-3 sm:p-6">
        <ManualNotaInformation
          date={nota.date}
          onDateChange={nota.setDate}
          kanal={nota.kanal}
          channelOptions={nota.channelOptions}
          onKanalChange={nota.handleChannelChange}
          noNota={nota.noNota}
          onNoNotaChange={nota.setNoNota}
          loadingChannels={nota.loadingChannels}
          channelsError={nota.channelsError}
          channelsErrorMessage={nota.channelsErrorMessage}
          disabled={nota.submitting}
        />

        <ManualNotaProductList
          rows={nota.rows}
          onUpdate={nota.updateRow}
          onRemove={nota.removeRow}
          onAddProduct={handleOpenPicker}
          loadingProducts={nota.loadingProducts}
          productsError={nota.productsError}
          disabled={nota.submitting}
        />

        <ManualNotaSummary
          skuCount={nota.skuCount}
          grandTotal={nota.grandTotal}
        />

        {nota.error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"
          >
            {nota.error}
          </p>
        )}
      </div>

      <ManualNotaFooter
        onClose={onClose}
        onSave={nota.handleConfirm}
        submitting={nota.submitting}
        loadingProducts={nota.loadingProducts}
        loadingChannels={nota.loadingChannels}
      />
    </div>
  );
}

ManualNotaTab.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default ManualNotaTab;
