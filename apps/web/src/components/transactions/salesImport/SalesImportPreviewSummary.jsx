import PropTypes from 'prop-types';
import { formatRupiah } from '../../../utils/transactionUtils';

function SalesImportPreviewSummary({ file, preview }) {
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

      <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-semibold sm:flex sm:flex-wrap sm:text-xs">
        <span className="rounded-lg bg-green-100 px-2 py-2 text-green-700 sm:px-3 sm:py-1">
          {preview.newCount} baru
        </span>
        <span className="rounded-lg bg-gray-100 px-2 py-2 text-gray-600 sm:px-3 sm:py-1">
          {preview.duplicateCount} duplikat
        </span>
        <span className="rounded-lg bg-red-100 px-2 py-2 text-red-600 sm:px-3 sm:py-1">
          {preview.errorCount} error
        </span>
      </div>
    </div>
  );
}

SalesImportPreviewSummary.propTypes = {
  file: PropTypes.object.isRequired,
  preview: PropTypes.object.isRequired,
};

export default SalesImportPreviewSummary;
