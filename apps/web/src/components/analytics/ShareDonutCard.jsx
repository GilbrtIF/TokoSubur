import PropTypes from 'prop-types';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { formatPercent } from '../../utils/salesAnalyticsUtils';

// Kartu donat bergaya sama dengan "Proporsi Penjualan per Kanal" di Dashboard:
// cincin tipis, total di tengah, daftar titik warna + nilai di sebelahnya.
// Dipakai untuk proporsi kanal dan proporsi kategori.
function ShareDonutCard({ title, subtitle, items, pctDigits = 0, centerValue, centerCaption, action, testId }) {
  return (
    <section className="min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6" data-testid={testId}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-bold text-gray-900">{title}</h2>
          <p className="mt-1 max-w-md text-xs text-gray-500">{subtitle}</p>
        </div>
        {action}
      </div>

      <div className="mt-4 flex flex-col items-center gap-6 sm:flex-row sm:items-center">
        <div className="relative h-[200px] w-[200px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={items}
                dataKey="pct"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={80}
                paddingAngle={2}
                stroke="none"
                isAnimationActive={false}
              >
                {items.map((item) => (
                  <Cell key={item.name} fill={item.color} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-base font-bold text-gray-900" data-testid={testId ? `${testId}-center` : undefined}>
              {centerValue}
            </span>
            <span className="text-[10px] text-gray-400">{centerCaption}</span>
          </div>
        </div>

        <ul className="w-full min-w-0 flex-1 space-y-3">
          {items.map((item) => (
            <li key={item.name} className="flex items-center justify-between gap-3 text-xs">
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                <span className="truncate font-medium text-gray-700">{item.name}</span>
              </span>
              <span className="max-w-[55%] break-words text-right text-gray-500">
                <span className="font-semibold text-gray-700">{formatPercent(item.pct, pctDigits)}</span>
                {' · '}
                {item.valueLabel}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

ShareDonutCard.propTypes = {
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string.isRequired,
  items: PropTypes.arrayOf(
    PropTypes.shape({
      name: PropTypes.string.isRequired,
      color: PropTypes.string.isRequired,
      pct: PropTypes.number.isRequired,
      valueLabel: PropTypes.string.isRequired,
    }),
  ).isRequired,
  pctDigits: PropTypes.number,
  centerValue: PropTypes.string.isRequired,
  centerCaption: PropTypes.string.isRequired,
  action: PropTypes.node,
  testId: PropTypes.string,
};

export default ShareDonutCard;
