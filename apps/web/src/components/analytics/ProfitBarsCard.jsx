import PropTypes from 'prop-types';
import { formatPercent } from '../../utils/salesAnalyticsUtils';

// Daftar batang horizontal: lebar tiap batang dibandingkan dengan nilai tertinggi.
function ProfitBarsCard({ title, subtitle, items, note, testId }) {
  const max = Math.max(...items.map((i) => i.pct), 1);

  return (
    <section className="min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6" data-testid={testId}>
      <h2 className="font-bold text-gray-900">{title}</h2>
      <p className="mt-1 max-w-md text-xs text-gray-500">{subtitle}</p>

      <ul className="mt-5 space-y-4">
        {items.map((item) => (
          <li key={item.name}>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-800">{item.name}</span>
              <span className="font-bold text-gray-700">{formatPercent(item.pct, 1)}</span>
            </div>
            <div className="h-2.5 rounded-full bg-gray-100">
              <div
                className="h-2.5 rounded-full"
                style={{ width: `${(item.pct / max) * 100}%`, backgroundColor: item.color }}
              />
            </div>
          </li>
        ))}
      </ul>

      {note && <p className="mt-5 rounded-xl bg-gray-50 px-3 py-2 text-[10px] leading-4 text-gray-500">{note}</p>}
    </section>
  );
}

ProfitBarsCard.propTypes = {
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string.isRequired,
  items: PropTypes.arrayOf(
    PropTypes.shape({ name: PropTypes.string, pct: PropTypes.number, color: PropTypes.string }),
  ).isRequired,
  note: PropTypes.string,
  testId: PropTypes.string,
};

export default ProfitBarsCard;
