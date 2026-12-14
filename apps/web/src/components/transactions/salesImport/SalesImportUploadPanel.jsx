import PropTypes from 'prop-types';
import { FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import {
  ALLOWED_FILE_EXTENSIONS,
  MAX_FILE_SIZE_MB,
  formatFileSize,
} from '../../../utils/salesImportUtils';

function SalesImportUploadPanel({
  inputRef,
  file,
  loading,
  dragging,
  onDraggingChange,
  onChooseFile,
  onRemoveFile,
  channels,
  kanal,
  onKanalChange,
}) {
  const accept = ALLOWED_FILE_EXTENSIONS.join(',');

  return (
    <div className="min-w-0 space-y-3 md:col-span-7">
      {!file ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            onDraggingChange(true);
          }}
          onDragLeave={() => onDraggingChange(false)}
          onDrop={(event) => {
            event.preventDefault();
            onDraggingChange(false);
            onChooseFile(event.dataTransfer.files?.[0]);
          }}
          className={`flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-[#FAF9F6] p-5 text-center transition-colors ${
            dragging ? 'border-black bg-gray-50' : 'border-gray-300'
          }`}
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-black shadow-sm">
            <Upload size={20} />
          </span>

          <p className="max-w-xs text-sm font-medium text-gray-800">
            Tarik &amp; lepas file di sini, atau klik untuk memilih file
          </p>

          <p className="text-xs text-gray-400">
            Mendukung .CSV, .XLSX, .XLS hingga {MAX_FILE_SIZE_MB} MB
          </p>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={loading}
            className="mt-2 flex min-h-9 items-center justify-center gap-2 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload size={14} className="text-[#C6F25E]" />
            Pilih File dari Komputer
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-[#FAF9F6] p-3 sm:p-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F4F9E8] text-[#6B8E23]">
              <FileSpreadsheet size={20} />
            </span>

            <div className="min-w-0 flex-1">
              <p className="break-all text-sm font-semibold text-gray-900">
                {file.name}
              </p>
              <p className="mt-1 text-xs text-gray-400">
                {formatFileSize(file.size)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={loading}
              className="shrink-0 rounded-full border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Ganti File
            </button>

            <button
              type="button"
              onClick={onRemoveFile}
              disabled={loading}
              aria-label="Hapus file"
              className="shrink-0 rounded-lg p-2 text-red-500 hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 size={16} />
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 text-xs text-gray-500">
            <span>{loading ? 'Memeriksa berkas di server...' : 'Siap dianalisis'}</span>
            <span className="shrink-0 font-semibold">{loading ? 'Memproses...' : '100% Siap'}</span>
          </div>

          <div className="mt-2 h-1 overflow-hidden rounded-full bg-gray-200">
            <div className={`h-full rounded-full bg-black ${loading ? 'w-2/3 animate-pulse' : 'w-full'}`} />
          </div>
        </div>
      )}

      {file && (
        <div className="w-full min-w-0 rounded-xl border border-gray-100 bg-white p-3 sm:p-4">
          <label className="block w-full min-w-0 text-xs font-medium text-gray-700">
            Marketplace (untuk template online)

            <select
              value={kanal}
              onChange={(event) => onKanalChange(event.target.value)}
              disabled={loading}
              className="mt-2 block w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 outline-none transition-colors focus:border-black focus:ring-1 focus:ring-black disabled:cursor-not-allowed disabled:bg-gray-50"
            >
              <option value="">Pilih marketplace</option>

              {channels
                .filter(
                  (channel) =>
                    !['offline', 'toko fisik'].includes(
                      String(channel.jenis).toLowerCase()
                    )
                )
                .map((channel) => (
                  <option key={channel.kanal} value={channel.kanal}>
                    {channel.kanal}
                  </option>
                ))}
            </select>
          </label>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          onChooseFile(event.target.files?.[0]);
          // Mengizinkan memilih ulang file yang sama setelah validasi gagal.
          event.target.value = '';
        }}
      />
    </div>
  );
}

SalesImportUploadPanel.propTypes = {
  channels: PropTypes.arrayOf(PropTypes.object).isRequired,
  kanal: PropTypes.string.isRequired,
  onKanalChange: PropTypes.func.isRequired,
  inputRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  file: PropTypes.object,
  loading: PropTypes.bool.isRequired,
  dragging: PropTypes.bool.isRequired,
  onDraggingChange: PropTypes.func.isRequired,
  onChooseFile: PropTypes.func.isRequired,
  onRemoveFile: PropTypes.func.isRequired,
};

export default SalesImportUploadPanel;
