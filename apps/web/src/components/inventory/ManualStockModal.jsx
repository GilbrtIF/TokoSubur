import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { FileEdit, FileUp } from 'lucide-react';
import ManualStockForm from './manualStock/ManualStockForm';
import ProductPicker from './ProductPicker';
import StockImportTab from './StockImportTab';
import { newRow, todayString } from '../../utils/stockUtils';

const HEADINGS = {
  manual: {
    title: 'Catat Stok Manual',
    desc: 'Tambahkan atau sesuaikan jumlah stok secara manual tanpa perlu mengunggah file',
  },
  picker: {
    title: 'Pilih Produk',
    desc: 'Pilih SKU yang ingin ditambahkan, lalu klik Okey untuk kembali ke Input Manual',
  },
  import: {
    title: 'Catat Stok',
    desc: 'Unggah berkas catatan stok dalam format CSV atau Excel',
  },
};

function ManualStockBody({ products, initialTab, onClose, onSuccess }) {
  const [tab, setTab] = useState(initialTab);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [date, setDate] = useState(todayString());
  const [rows, setRows] = useState([]);
  const [importBusy, setImportBusy] = useState(false);

  const handleClose = useCallback(() => {
    if (!importBusy) onClose();
  }, [importBusy, onClose]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') handleClose();
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  const view = tab === 'import' ? 'import' : pickerOpen ? 'picker' : 'manual';
  const heading = HEADINGS[view];

  const switchTab = (next) => {
    if (importBusy) return;
    setTab(next);
    setPickerOpen(false);
  };

  const handlePicked = (picked) => {
    setRows((previous) => [
      ...previous,
      ...picked.map((product, index) => newRow(product, index)),
    ]);
    setPickerOpen(false);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-stock-title"
        className="relative z-10 flex max-h-[90dvh] min-h-0 w-full max-w-4xl flex-col overflow-hidden rounded-[24px] bg-white shadow-xl"
      >
        {/* Header */}
        <div className="flex shrink-0 flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-[#C6F25E] sm:h-12 sm:w-12 sm:rounded-2xl">
              <FileEdit size={20} className="sm:h-6 sm:w-6" />
            </span>
            <div className="min-w-0">
              <h2 id="manual-stock-title" className="text-lg font-bold text-gray-900 sm:text-xl">
                {heading.title}
              </h2>
              <p className="line-clamp-2 text-xs text-gray-500 sm:text-sm">
                {heading.desc}
              </p>
            </div>
          </div>

          {/* Tab navigation */}
          <div className="flex w-full shrink-0 rounded-full bg-gray-100 p-1 sm:w-auto">
            <button
              type="button"
              disabled={importBusy}
              onClick={() => switchTab('manual')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-4 ${
                tab === 'manual'
                  ? 'bg-black text-[#C6F25E]'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <FileEdit size={14} /> Input Manual
            </button>
            <button
              type="button"
              disabled={importBusy}
              onClick={() => switchTab('import')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-4 ${
                tab === 'import'
                  ? 'bg-black text-[#C6F25E]'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <FileUp size={14} /> Import File
            </button>
          </div>
        </div>

        {/* Tab content */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {view === 'manual' && (
            <ManualStockForm
              date={date}
              onDateChange={setDate}
              rows={rows}
              setRows={setRows}
              products={products}
              onAddProduct={() => setPickerOpen(true)}
              onClose={handleClose}
              onSuccess={onSuccess}
            />
          )}

          {view === 'picker' && (
            <ProductPicker
              products={products}
              onCancel={() => setPickerOpen(false)}
              onConfirm={handlePicked}
            />
          )}

          {view === 'import' && (
            <StockImportTab onClose={handleClose} onSuccess={onSuccess} onBusyChange={setImportBusy} />
          )}
        </div>
      </div>
    </div>
  );
}

ManualStockBody.propTypes = {
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  initialTab: PropTypes.oneOf(['manual', 'import']).isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

function ManualStockModal({ isOpen, products, initialTab, onClose, onSuccess }) {
  if (!isOpen) return null;

  return (
    <ManualStockBody
      products={products}
      initialTab={initialTab}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}

ManualStockModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  initialTab: PropTypes.oneOf(['manual', 'import']).isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

export default ManualStockModal;
