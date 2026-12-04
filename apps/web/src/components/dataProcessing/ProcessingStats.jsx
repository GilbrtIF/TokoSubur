import PropTypes from 'prop-types';
import SummaryCard from '../inventory/SummaryCard';

function ProcessingStats({ counts, isLoading }) {
  const placeholder = isLoading ? '...' : 0;

  return (
    <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
      <SummaryCard
        title="Total Processing Runs"
        value={isLoading ? '...' : counts.total}
      />

      <SummaryCard
        title="Menunggu Review"
        value={isLoading ? '...' : counts.needsReview}
        valueColor="text-amber-600"
      />

      <SummaryCard
        title="Disetujui"
        value={isLoading ? '...' : counts.approved}
        valueColor="text-green-600"
      />

      <SummaryCard
        title="Processing Gagal"
        value={isLoading ? placeholder : counts.failed}
        valueColor="text-red-600"
      />
    </div>
  );
}

ProcessingStats.propTypes = {
  counts: PropTypes.shape({
    total: PropTypes.number,
    needsReview: PropTypes.number,
    approved: PropTypes.number,
    failed: PropTypes.number,
  }),
  isLoading: PropTypes.bool,
};

ProcessingStats.defaultProps = {
  counts: {
    total: 0,
    needsReview: 0,
    approved: 0,
    failed: 0,
  },
  isLoading: false,
};

export default ProcessingStats;