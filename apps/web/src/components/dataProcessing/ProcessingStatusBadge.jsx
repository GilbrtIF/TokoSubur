import PropTypes from 'prop-types';

const STATUS_CONFIG = {
  processing: {
    label: 'Sedang Diproses',
    className: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  },
  needs_review: {
    label: 'Menunggu Review',
    className: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  },
  approved: {
    label: 'Disetujui',
    className: 'bg-green-50 text-green-700 ring-green-600/20',
  },
  rejected: {
    label: 'Ditolak',
    className: 'bg-red-50 text-red-700 ring-red-600/20',
  },
  importing: {
    label: 'Sedang Diimpor',
    className: 'bg-purple-50 text-purple-700 ring-purple-600/20',
  },
  completed: {
    label: 'Selesai',
    className: 'bg-green-50 text-green-700 ring-green-600/20',
  },
  failed: {
    label: 'Gagal',
    className: 'bg-red-50 text-red-700 ring-red-600/20',
  },
  expired: {
    label: 'Kedaluwarsa',
    className: 'bg-gray-100 text-gray-600 ring-gray-500/20',
  },
};

function ProcessingStatusBadge({ status }) {
  const config = STATUS_CONFIG[status] ?? {
    label: status || 'Tidak Diketahui',
    className: 'bg-gray-100 text-gray-600 ring-gray-500/20',
  };

  return (
    <span
      className={`inline-flex whitespace-nowrap items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${config.className}`}
    >
      {config.label}
    </span>
  );
}

ProcessingStatusBadge.propTypes = {
  status: PropTypes.string,
};

ProcessingStatusBadge.defaultProps = {
  status: '',
};

export default ProcessingStatusBadge;