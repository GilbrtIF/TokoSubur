import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import SegmentedToggle from './SegmentedToggle';
import { formatAxisRupiah } from '../../utils/dashboardUtils';
import {
  formatDeltaPercent,
  formatNumberId,
  formatRupiahFull,
  formatRupiahJuta,
} from '../../utils/salesAnalyticsUtils';

const FILL_OPACITY = { offline: 0.3 }; // sama seperti Dashboard: area lime lebih tebal, lainnya tipis
const DEFAULT_FILL_OPACITY = 0.1;
const OMZET_TICKS = [0, 300000, 600000, 900000, 1200000, 1500000];

const METRICS = [
  { key: 'omzet', label: 'Omzet' },
  { key: 'unit', label: 'Unit terjual' },
];

// Teks dua baris di atas garis putus-putus penanda (kapan sebuah kanal mulai ada).
function MarkerLabel({ viewBox, title, subtitle, anchor = 'middle' }) {
  if (!viewBox) return null;
  const x = viewBox.x + (anchor === 'end' ? -4 : anchor === 'start' ? 4 : 0);
  const y = viewBox.y;
  return (
    <g>
      <text x={x} y={y - 22} textAnchor={anchor} fontSize={8} fontWeight={600} fill="#374151">
        {title}
      </text>
      <text x={x} y={y - 12} textAnchor={anchor} fontSize={8} fill="#9CA3AF">
        {subtitle}
      </text>
    </g>
  );
}

MarkerLabel.propTypes = {
  viewBox: PropTypes.object,
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string.isRequired,
  anchor: PropTypes.oneOf(['start', 'middle', 'end']),
};

// Layar sempit: label penanda dipisah kiri/kanan garis supaya tidak bertumpuk.
const useIsCompact = () => {
  const query = '(max-width: 639px)';
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const handler = (event) => setCompact(event.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);
  return compact;
};

function SalesTrendCard({ trend, channels }) {
  const [metric, setMetric] = useState('omzet');
  const compact = useIsCompact();
  const isOmzet = metric === 'omzet';
  const suffix = isOmzet ? '' : 'Unit';
  const names = Object.fromEntries(channels.map((c) => [`${c.key}${suffix}`, c.shortName]));

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-bold text-gray-900">Tren Omzet Penjualan per Kanal</h2>
          <p className="mt-1 text-xs text-gray-500">Perbandingan pendapatan offline vs. online</p>
        </div>
        <SegmentedToggle options={METRICS} value={metric} onChange={setMetric} label="Tampilkan tren sebagai" />
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <p className="text-2xl font-bold text-gray-900" data-testid="trend-total">
            {isOmzet ? formatRupiahJuta(trend.totalOmzetJuta) : `${formatNumberId(trend.totalUnit)} unit`}
          </p>
          <span className="rounded-md bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-green-600">
            {formatDeltaPercent(isOmzet ? trend.growthOmzet : trend.growthUnit)}
          </span>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] font-medium text-gray-500">
          {channels.map((c) => (
            <li key={c.key} className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded" style={{ backgroundColor: c.color }} />
              {c.shortName}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 h-[260px] w-full md:h-[280px]" data-testid="trend-chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={trend.points} margin={{ top: 34, right: 8, left: 0, bottom: 0 }}>
            <defs>
              {channels.map((c) => (
                <linearGradient key={c.key} id={`trendFill-${c.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={c.color} stopOpacity={FILL_OPACITY[c.key] ?? DEFAULT_FILL_OPACITY} />
                  <stop offset="95%" stopColor={c.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: '#9CA3AF' }}
              interval={trend.points.length > 12 ? (compact ? 5 : 3) : 0}
              dy={10}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 10, fill: '#9CA3AF' }}
              tickFormatter={isOmzet ? formatAxisRupiah : String}
              width={50}
              domain={isOmzet ? [0, 1500000] : [0, 'auto']}
              ticks={isOmzet ? OMZET_TICKS : undefined}
            />
            <Tooltip
              contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
              formatter={(value, name) => [isOmzet ? formatRupiahFull(value) : `${formatNumberId(value)} unit`, names[name] ?? name]}
            />
            {trend.markers.map((m, index) => (
              <ReferenceLine
                key={m.label}
                x={m.label}
                stroke="#9CA3AF"
                strokeDasharray="4 4"
                label={
                  <MarkerLabel
                    title={m.title}
                    subtitle={m.subtitle}
                    anchor={compact ? (index === 0 ? 'end' : 'start') : 'middle'}
                  />
                }
              />
            ))}
            {channels.map((c) => (
              <Area
                key={c.key}
                type="monotone"
                dataKey={`${c.key}${suffix}`}
                stroke={c.color}
                strokeWidth={2}
                fill={`url(#trendFill-${c.key})`}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

SalesTrendCard.propTypes = {
  trend: PropTypes.shape({
    points: PropTypes.arrayOf(PropTypes.object).isRequired,
    markers: PropTypes.arrayOf(PropTypes.object).isRequired,
    totalOmzetJuta: PropTypes.number.isRequired,
    totalUnit: PropTypes.number.isRequired,
    growthOmzet: PropTypes.number.isRequired,
    growthUnit: PropTypes.number.isRequired,
  }).isRequired,
  channels: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default SalesTrendCard;
