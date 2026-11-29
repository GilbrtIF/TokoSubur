import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { FileSpreadsheet, PackagePlus } from 'lucide-react';
import ManualStockForm from './ManualStockForm';
import ProductPicker from './ProductPicker';
import StockImportTab from './StockImportTab';
import { DEFAULT_PRODUCTS, newRow, todayString } from '../../utils/stockUtils';

const HEADINGS = {
  manual: { title: 'Catat Stok Manual', desc: 'Tambahkan atau sesuaikan jumlah stok secara manual tanpa perlu mengunggah file' },
  picker: { title: 'Pilih Produk', desc: 'Pilih SKU yang ingin ditambahkan, lalu klik Okey untuk kembali ke Input Manual' },
  import: { title: 'Catat Stok (Unggah Berkas)', desc: 'Unggah berkas catatan stok dalam format CSV atau Excel' },
};

function ManualStockBody({ products, initialTab, onClose, onSuccess }) {
  const [tab, setTab] = useState(initialTab);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [date, setDate] = useState(todayString());
  const [rows, setRows] = useState([]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const view = tab === 'import' ? 'import' : pickerOpen ? 'picker' : 'manual';
  const heading = HEADINGS[view];

  const switchTab = (next) => {
    setTab(next);
    setPickerOpen(false);
  };

  const handlePicked = (picked) => {
    setRows((prev) => [...prev, ...picked.map((p, i) => newRow(p, i))]);
    setPickerOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div role="dialog" aria-modal="true" className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[24px] bg-white shadow-xl">
        <div className="flex flex-col gap-4 border-b border-gray-100 p-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-white"><PackagePlus size={18} /></span>
            <div>
              <h2 className="text-lg font-bold text-gray-900">{heading.title}</h2>
              <p className="text-xs text-gray-500">{heading.desc}</p>
            </div>
          </div>
          <div className="flex shrink-0 rounded-full bg-gray-100 p-1">
            {[{ key: 'manual', label: 'Input Manual', Icon: PackagePlus }, { key: 'import', label: 'Import File', Icon: FileSpreadsheet }].map(({ key, label, Icon }) => (
              <button key={key} type="button" onClick={() => switchTab(key)} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${tab === key ? 'bg-black text-white' : 'text-gray-500'}`}>
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
        </div>

        {view === 'manual' && (
          <ManualStockForm date={date} onDateChange={setDate} rows={rows} setRows={setRows} products={products}
            onAddProduct={() => setPickerOpen(true)} onClose={onClose} onSuccess={onSuccess} />
        )}
        {view === 'picker' && <ProductPicker products={products} onCancel={() => setPickerOpen(false)} onConfirm={handlePicked} />}
        {view === 'import' && <StockImportTab onClose={onClose} onSuccess={onSuccess} />}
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

const normalizeProduct = (p) => ({
  id: p.id,
  name: p.name,
  sku: p.sku || p.id,
  stock: p.systemStock ?? p.stock ?? 0,
});

function ManualStockModal({ isOpen, onClose, products = DEFAULT_PRODUCTS, initialTab = 'manual', onSuccess }) {
  if (!isOpen) return null;
  return <ManualStockBody products={products.map(normalizeProduct)} initialTab={initialTab} onClose={onClose} onSuccess={onSuccess} />;
}

ManualStockModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  products: PropTypes.arrayOf(PropTypes.object),
  initialTab: PropTypes.oneOf(['manual', 'import']),
  onSuccess: PropTypes.func,
};

export default ManualStockModal;