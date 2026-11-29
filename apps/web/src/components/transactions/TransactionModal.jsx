import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { FileSpreadsheet, PenLine } from 'lucide-react';
import ManualNotaTab from './ManualNotaTab';
import SalesImportTab from './SalesImportTab';

const TABS = [
  { key: 'manual', label: 'Input Manual', icon: PenLine },
  { key: 'import', label: 'Import File', icon: FileSpreadsheet },
];

const HEADINGS = {
  manual: {
    title: 'Input Nota Manual',
    desc: 'Tambahkan atau sesuaikan jumlah produk yang terjual secara manual tanpa perlu mengunggah file',
  },
  import: {
    title: 'Import Sales (Unggah Berkas)',
    desc: 'Unggah berkas laporan penjualan marketplace atau offline untuk dicatat sebagai transaksi',
  },
};

// Dipasang hanya saat dibuka, jadi isinya otomatis kosong lagi setiap dibuka.
function TransactionModal({ initialTab, onClose, onSave }) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const heading = HEADINGS[tab];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[24px] bg-white shadow-xl"
      >
        <div className="flex flex-col gap-4 border-b border-gray-100 p-6 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{heading.title}</h2>
            <p className="text-xs text-gray-500">{heading.desc}</p>
          </div>
          <div className="flex shrink-0 rounded-full bg-gray-100 p-1">
            {TABS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                  tab === key ? 'bg-black text-white' : 'text-gray-500'
                }`}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
        </div>

        {tab === 'manual' ? (
          <ManualNotaTab onClose={onClose} onSave={onSave} />
        ) : (
          <SalesImportTab onClose={onClose} onSave={onSave} />
        )}
      </div>
    </div>
  );
}

TransactionModal.propTypes = {
  initialTab: PropTypes.oneOf(['manual', 'import']).isRequired,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default TransactionModal;
