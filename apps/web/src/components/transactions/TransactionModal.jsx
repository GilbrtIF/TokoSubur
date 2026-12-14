import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { FileSpreadsheet, PenLine } from 'lucide-react';
import ManualNotaTab from './manualNota/ManualNotaTab';
import SalesImportTab from './salesImport/SalesImportTab';

const TABS = [
  { key: 'manual', label: 'Input Manual', icon: PenLine },
  { key: 'import', label: 'Import File', icon: FileSpreadsheet },
];

const HEADINGS = {
  manual: {
    title: 'Input Nota Manual',
    desc: 'Catat transaksi penjualan secara manual berdasarkan produk dan kanal penjualan.',
  },
  import: {
    title: 'Import Sales (Unggah Berkas)',
    desc: 'Unggah laporan penjualan marketplace atau offline untuk dicatat sebagai transaksi.',
  },
};

function TransactionModal({ initialTab, onClose, onSave }) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const heading = HEADINGS[tab];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-black/40 p-3 backdrop-blur-[2px] sm:p-4">
      <button
        type="button"
        aria-label="Tutup modal transaksi"
        onClick={onClose}
        className="absolute inset-0 z-0 h-full w-full cursor-default bg-transparent"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="transaction-modal-title"
        className="relative z-10 flex min-h-0 min-w-0 max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl sm:max-h-[90dvh]"
      >
        <div className="flex shrink-0 flex-col gap-3 border-b border-gray-100 bg-white p-4 sm:px-5 sm:py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black text-[#C6F25E]">
              {tab === 'manual' ? <PenLine size={18} /> : <FileSpreadsheet size={18} />}
            </span>
            <div className="min-w-0">
              <h2 id="transaction-modal-title" className="text-sm font-bold text-gray-900 sm:text-base">
                {heading.title}
              </h2>
              <p className="mt-0.5 max-w-xl text-[11px] leading-relaxed text-gray-500 sm:text-xs">
                {heading.desc}
              </p>
            </div>
          </div>

          <div className="flex w-full shrink-0 items-center rounded-full bg-gray-100 p-1 sm:w-auto">
            {TABS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 text-[11px] font-semibold transition-all sm:flex-none sm:px-4 sm:text-xs ${
                  tab === key
                    ? 'bg-black text-[#C6F25E] shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                <Icon size={14} className="shrink-0" />
                <span className="whitespace-nowrap">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {tab === 'manual' ? (
            <ManualNotaTab onClose={onClose} onSave={onSave} />
          ) : (
            <SalesImportTab onClose={onClose} onSave={onSave} />
          )}
        </div>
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
