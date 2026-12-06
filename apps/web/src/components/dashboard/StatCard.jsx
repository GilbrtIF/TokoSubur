import PropTypes from 'prop-types';

function StatCard({ title, value, badge, badgeType = 'success' }) {
  return (
    <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-[0_2px_10px_rgb(0,0,0,0.02)] flex flex-col justify-between">
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">{title}</p>
      <div className="flex items-end justify-between">
        <h3 className="text-2xl font-bold text-gray-900">{value}</h3>
        {badge && (
          <span className={`text-xs font-semibold px-2 py-1 rounded-md ${
            badgeType === 'success' ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'
          }`}>
            {badge}
          </span>
        )}
      </div>
      <p className="text-[10px] text-gray-400 mt-2">vs Previous Period</p>
    </div>
  );
}

StatCard.propTypes = {
  title: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  badge: PropTypes.string,
  badgeType: PropTypes.oneOf(['success', 'danger']),
};

export default StatCard;