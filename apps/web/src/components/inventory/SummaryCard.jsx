import PropTypes from 'prop-types';

function SummaryCard({ title, value, valueColor = 'text-gray-900' }) {
  return (
    <div className="min-w-0 flex-1 rounded-2xl border border-gray-100 bg-white p-3 shadow-[0_2px_10px_rgb(0,0,0,0.02)] sm:p-6">
      <p className="mb-2 break-words text-[10px] font-semibold uppercase tracking-wider text-gray-500 sm:text-xs">{title}</p>
      <p className={`break-words text-2xl font-bold sm:text-4xl ${valueColor}`}>{value}</p>
    </div>
  );
}

SummaryCard.propTypes = { 
  title: PropTypes.string.isRequired, 
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
  valueColor: PropTypes.string
};
export default SummaryCard;
