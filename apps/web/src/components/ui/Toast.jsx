import { useEffect } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import PropTypes from 'prop-types';

function Toast({ isOpen, message, onClose }) {
  useEffect(() => {
    if (!isOpen) return undefined;

    const timer = setTimeout(() => {
      onClose?.();
    }, 3000);

    return () => clearTimeout(timer);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed left-4 right-4 top-[calc(1rem+env(safe-area-inset-top))] z-[100] animate-in slide-in-from-top-2 fade-in duration-300 sm:left-auto sm:right-4 sm:w-max sm:min-w-[300px]">
      <div role="status" aria-live="polite" className="flex min-w-0 items-center gap-3 rounded-xl border border-green-200 bg-white p-4 shadow-lg">
        <div className="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center shrink-0">
          <CheckCircle2 className="text-green-600" size={20} />
        </div>
        <p className="text-sm font-medium text-gray-800 flex-1">{message}</p>
        <button type="button" onClick={onClose} aria-label="Tutup notifikasi" className="shrink-0 text-gray-400 hover:text-gray-600">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

Toast.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  message: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default Toast;