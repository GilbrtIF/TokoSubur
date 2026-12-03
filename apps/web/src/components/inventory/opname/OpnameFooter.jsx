import PropTypes from 'prop-types';
import { ArrowLeft, Check } from 'lucide-react';

function OpnameFooter({ onClose, onSave, saving, isLoading }) {
  return (
    <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-gray-100 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
      <button
        type="button"
        onClick={onClose}
        disabled={saving}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-3 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:py-2.5"
      >
        <ArrowLeft size={15} />
        Kembali ke Manajemen Stok
      </button>

      <button
        type="button"
        disabled={saving || isLoading}
        onClick={onSave}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-black px-5 py-3 text-xs font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:py-2.5"
      >
        {saving ? 'Menyimpan...' : 'Simpan dan Sesuaikan Stok'}
        <Check size={15} className="rounded-full bg-[#C6F25E] p-0.5 text-black" />
      </button>
    </div>
  );
}

OpnameFooter.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
  saving: PropTypes.bool.isRequired,
  isLoading: PropTypes.bool.isRequired,
};

export default OpnameFooter;
