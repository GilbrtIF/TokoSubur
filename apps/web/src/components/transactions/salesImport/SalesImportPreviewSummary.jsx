import PropTypes from 'prop-types';
import { formatRupiah } from '../../../utils/transactionUtils';

function SalesImportPreviewSummary({ file, preview, channelFilter, onChannelFilterChange }) {
  const channelOptions = [...new Set((preview.rows || []).map((row) => row.kanal).filter((channel) => channel && channel !== '-'))];
  return (
    <div className="space-y-3">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <p className="min-w-0 break-words text-sm text-gray-600">
          <span className="font-mono font-bold text-gray-900">{file.name}</span>
          <span> · {preview.totalRead} baris dibaca ({preview.transactionCount} transaksi)</span>
        </p>

        <p className="shrink-0 text-sm font-semibold text-gray-900">
          Estimasi Omzet: {formatRupiah(preview.totalRevenue)}
        </p>
      </div>

      {channelOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 font-medium text-gray-500">Kanal</span>
          {['all', ...channelOptions].map((channel) => (
            <button
              key={channel}
              type="button"
              onClick={() => onChannelFilterChange(channel)}
              aria-pressed={channelFilter === channel}
              className={`min-h-8 rounded-full border px-3 font-medium transition-colors ${channelFilter === channel ? 'border-black bg-black text-white' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              {channel === 'all' ? 'Semua' : channel}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-green-50 px-3 py-1.5 text-green-700">
          ● {preview.newCount} baris baru
        </span>
        <span className="rounded-full bg-gray-100 px-3 py-1.5 text-gray-600">
          {preview.duplicateCount} duplikat dilewati
        </span>
        <span className="rounded-full bg-red-50 px-3 py-1.5 text-red-600">
          ● {preview.errorCount} baris error
        </span>
      </div>
    </div>
  );
}

SalesImportPreviewSummary.propTypes = {
  file: PropTypes.object.isRequired,
  preview: PropTypes.object.isRequired,
  channelFilter: PropTypes.string.isRequired,
  onChannelFilterChange: PropTypes.func.isRequired,
};

export default SalesImportPreviewSummary;
