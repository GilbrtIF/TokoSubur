import PropTypes from 'prop-types';
import { formatPercent } from '../../utils/salesAnalyticsUtils';

// Daftar batang horizontal: lebar tiap batang dibandingkan dengan nilai tertinggi.
function ProfitBarsCard({ title, subtitle, items, note, testId }) {
  const max = Math.max(...items.map((i) => Number(i.pct) || 0), 1);

  return (
    <section
      className="min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6"
      data-testid={testId}
    >
      <h2 className="font-bold text-gray-900">{title}</h2>
      <p className="mt-1 max-w-md text-xs text-gray-500">{subtitle}</p>

      {items.length === 0 ? (
        <p className="mt-5 text-xs text-gray-500">
          Belum ada data keuntungan bersih pada rentang bulan ini.
        </p>
      ) : (
        <ul className="mt-5 space-y-4">
          {items.map((item) => {
            const widthPct = Math.max(0, Math.min(100, ((Number(item.pct) || 0) / max) * 100));
            return (
              <li key={item.name}>
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-gray-800">{item.name}</span>
                  <span className="shrink-0 text-right text-gray-500">
                    {item.valueLabel ? (
                      <>
                        <span>{item.valueLabel}</span>
                        {' · '}
                      </>
                    ) : null}
                    <span className="font-bold text-gray-800">
                      {formatPercent(item.pct, 1)}
                    </span>
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-gray-100">
                  <div
                    className="h-2.5 rounded-full transition-all"
                    style={{ width: `${widthPct}%`, backgroundColor: item.color }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {note && (
        <p className="mt-5 rounded-xl bg-gray-50 px-3 py-2 text-[10px] leading-4 text-gray-500">
          {note}
        </p>
      )}
    </section>
  );
}

ProfitBarsCard.propTypes = {
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string.isRequired,
  items: PropTypes.arrayOf(
    PropTypes.shape({
      name: PropTypes.string.isRequired,
      pct: PropTypes.number.isRequired,
      color: PropTypes.string.isRequired,
      valueLabel: PropTypes.string,
    }),
  ).isRequired,
  note: PropTypes.string,
  testId: PropTypes.string,
};

export default ProfitBarsCard;
