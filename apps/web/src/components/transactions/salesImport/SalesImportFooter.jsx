import PropTypes from 'prop-types';
import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react';

function SalesImportFooter({
  step,
  file,
  preview,
  loading,
  onClose,
  onBackToUpload,
  onGoPreview,
  onSave,
}) {
  return (
    <div className="flex shrink-0 flex-col-reverse items-stretch gap-2 border-t border-gray-100 bg-[#FAF9F6] p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5">
      {step === 1 ? (
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-3 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 sm:w-auto sm:py-2.5"
        >
          <ArrowLeft size={14} />
          Kembali ke Transaksi
        </button>
      ) : (
        <button
          type="button"
          onClick={onBackToUpload}
          disabled={loading}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-3 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 sm:w-auto sm:py-2.5"
        >
          <ArrowLeft size={14} />
          Ganti File
        </button>
      )}

      {step === 1 ? (
        <button
          type="button"
          onClick={onGoPreview}
          disabled={!file || loading}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black px-5 py-3 text-xs font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-300 sm:w-auto sm:py-2.5"
        >
          {loading && <Loader2 size={14} className="animate-spin" />}
          Lanjut ke Cek Hasil Baca
          {!loading && <ArrowRight size={15} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />}
        </button>
      ) : (
        <button
          type="button"
          onClick={onSave}
          disabled={loading || !preview || preview.newCount === 0}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black px-5 py-3 text-xs font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-300 sm:w-auto sm:py-2.5"
        >
          Simpan {preview?.newCount ?? 0} Baris Transaksi
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Check size={15} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />}
        </button>
      )}
    </div>
  );
}

SalesImportFooter.propTypes = {
  step: PropTypes.number.isRequired,
  file: PropTypes.object,
  preview: PropTypes.object,
  loading: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onBackToUpload: PropTypes.func.isRequired,
  onGoPreview: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default SalesImportFooter;
