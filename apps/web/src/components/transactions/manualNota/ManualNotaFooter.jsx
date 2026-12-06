import PropTypes from 'prop-types';
import { ArrowLeft, Check, Loader2 } from 'lucide-react';

function ManualNotaFooter({
  onClose,
  onSave,
  submitting,
  loadingProducts,
  loadingChannels,
}) {
  const disabled = submitting || loadingProducts || loadingChannels;

  return (
    <div className="flex shrink-0 flex-col-reverse items-stretch gap-2 border-t border-gray-100 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
      <button
        type="button"
        onClick={onClose}
        disabled={submitting}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-3 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:py-2.5"
      >
        <ArrowLeft size={14} />
        Kembali ke Transaksi
      </button>

      <button
        type="button"
        onClick={onSave}
        disabled={disabled}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black px-5 py-3 text-xs font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-400 sm:w-auto sm:py-2.5"
      >
        {submitting ? (
          <>
            <Loader2 size={14} className="animate-spin" />
            Menyimpan...
          </>
        ) : (
          <>
            Simpan Nota Penjualan
            <Check size={14} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
          </>
        )}
      </button>
    </div>
  );
}

ManualNotaFooter.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
  submitting: PropTypes.bool.isRequired,
  loadingProducts: PropTypes.bool.isRequired,
  loadingChannels: PropTypes.bool.isRequired,
};

export default ManualNotaFooter;
