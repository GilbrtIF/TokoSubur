import PropTypes from 'prop-types';
import { ArrowLeft, Check } from 'lucide-react';

function ManualStockFooter({ onClose, onConfirm, submitting }) {
  return (
    <div className="flex shrink-0 flex-col-reverse items-stretch gap-2 border-t border-gray-100 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
      <button
        type="button"
        onClick={onClose}
        disabled={submitting}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-gray-200 px-5 py-3 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:py-2.5"
      >
        <ArrowLeft size={16} /> Kembali ke Manajemen Stok
      </button>

      <button
        type="button"
        onClick={onConfirm}
        disabled={submitting}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-400 sm:w-auto sm:py-2.5"
      >
        {submitting ? 'Menyimpan...' : 'Konfirmasi dan Perbarui Stok'}
        <Check size={16} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
      </button>
    </div>
  );
}

ManualStockFooter.propTypes = {
  onClose: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
  submitting: PropTypes.bool.isRequired,
};

export default ManualStockFooter;
