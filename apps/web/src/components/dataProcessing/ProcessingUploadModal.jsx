import { useState } from 'react';
import PropTypes from 'prop-types';
import { FileArchive, Upload, X } from 'lucide-react';

const MAX_FILE_SIZE = 50 * 1024 * 1024;

function ProcessingUploadModal({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting,
  progress,
  error,
}) {
  const [file, setFile] = useState(null);
  const [validationError, setValidationError] = useState('');

  if (!isOpen) return null;

  const handleFileChange = (event) => {
    const selectedFile = event.target.files?.[0] ?? null;

    setValidationError('');
    setFile(null);

    if (!selectedFile) return;

    if (!selectedFile.name.toLowerCase().endsWith('.zip')) {
      setValidationError('Format berkas harus ZIP.');
      event.target.value = '';
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setValidationError('Ukuran berkas maksimal 50 MiB.');
      event.target.value = '';
      return;
    }

    setFile(selectedFile);
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    if (!file) {
      setValidationError('Silakan pilih berkas ZIP terlebih dahulu.');
      return;
    }

    onSubmit(file);
  };

  const handleClose = () => {
    if (!isSubmitting) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="processing-upload-title"
        className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:p-6"
      >
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h2
              id="processing-upload-title"
              className="text-lg font-bold text-gray-900"
            >
              Upload Dataset
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Unggah arsip ZIP untuk memulai Data Processing.
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            aria-label="Tutup modal"
            className="rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <label
            htmlFor="processing-zip-file"
            className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-gray-200 px-5 py-8 text-center transition hover:border-gray-400 hover:bg-gray-50"
          >
            <FileArchive className="mb-3 text-gray-400" size={36} />

            <span className="text-sm font-semibold text-gray-700">
              Pilih berkas ZIP
            </span>

            <span className="mt-1 text-xs text-gray-400">
              Format ZIP, ukuran maksimal 50 MiB
            </span>

            <input
              id="processing-zip-file"
              type="file"
              accept=".zip,application/zip"
              onChange={handleFileChange}
              disabled={isSubmitting}
              className="sr-only"
            />
          </label>

          {file && (
            <div className="mt-4 rounded-lg bg-gray-50 p-3">
              <p className="truncate text-sm font-medium text-gray-800">
                {file.name}
              </p>
              <p className="mt-1 text-xs text-gray-500">
                {(file.size / (1024 * 1024)).toFixed(2)} MiB
              </p>
            </div>
          )}

          {(validationError || error) && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {validationError || error}
            </p>
          )}

          {isSubmitting && (
            <div className="mt-5">
              <div className="mb-2 flex justify-between text-xs text-gray-500">
                <span>Mengunggah berkas...</span>
                <span>{progress}%</span>
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                <div
                  className="h-full rounded-full bg-black transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="rounded-full border border-gray-200 px-5 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            >
              Batal
            </button>

            <button
              type="submit"
              disabled={!file || isSubmitting}
              className="flex items-center gap-2 rounded-full bg-black px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Upload size={15} />
              {isSubmitting ? 'Mengunggah...' : 'Mulai Upload'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

ProcessingUploadModal.propTypes = {
  isOpen: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onSubmit: PropTypes.func.isRequired,
  isSubmitting: PropTypes.bool,
  progress: PropTypes.number,
  error: PropTypes.string,
};

ProcessingUploadModal.defaultProps = {
  isOpen: false,
  isSubmitting: false,
  progress: 0,
  error: '',
};

export default ProcessingUploadModal;
