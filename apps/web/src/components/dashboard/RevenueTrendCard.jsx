import { useState } from 'react';
import PropTypes from 'prop-types';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDelta, formatJt } from '../../utils/dashboardUtils';

const axisJt = (v) => (v === 0 ? '0' : `${Math.round(v / 1e6)}M`);

function RevenueTrendCard({ trend, channels }) {
  const nameOf = (key) => (key === 'online' ? 'Online' : channels.find((c) => c.key === key)?.name || key);
  const maxRevenue = Math.max(...channels.map((c) => c.revenue), 1);
  const best = channels.reduce((a, b) => (b.growth > a.growth ? b : a), channels[0]);
  // null = tampilan umum (online vs offline). Klik kartu kanal untuk melihat satu kanal saja.
  const [selectedKey, setSelectedKey] = useState(null);
  const selected = channels.find((c) => c.key === selectedKey) || null;
  const activeKey = selected ? selected.key : best.key;
  const toggle = (key) => setSelectedKey((prev) => (prev === key ? null : key));

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-gray-900">Tren Omzet Penjualan per Kanal</h2>
          <p className="text-[11px] text-gray-400">Perbandingan pendapatan offline vs. online</p>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-gray-500">
          {selected ? (
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-4" style={{ backgroundColor: selected.key === 'offline' ? '#84cc16' : selected.color }} />
              {selected.name}
              <button type="button" onClick={() => setSelectedKey(null)} className="ml-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600 hover:bg-gray-200">
                Semua kanal
              </button>
            </span>
          ) : (
            <>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-black" /> Online Revenue</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[#84cc16]" /> Offline Revenue</span>
            </>
          )}
        </div>
      </div>

      <div className="mt-4 h-52 md:h-64" data-testid="trend-chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={trend} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="onlineFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#C6F25E" stopOpacity={0.55} />
                <stop offset="100%" stopColor="#C6F25E" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#F1F1EC" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#9CA3AF' }} />
            <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#D1D5DB' }} tickFormatter={axisJt} width={44} />
            <Tooltip formatter={(v, name) => [formatJt(v), nameOf(name)]} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
            {selected ? (
              <Area
                key={selected.key}
                type="monotone"
                dataKey={selected.key}
                stroke={selected.key === 'offline' ? '#84cc16' : selected.color}
                strokeWidth={2}
                fill="url(#onlineFill)"
              />
            ) : (
              <>
                <Area type="monotone" dataKey="online" stroke="#111111" strokeWidth={2} fill="url(#onlineFill)" />
                <Area type="monotone" dataKey="offline" stroke="#84cc16" strokeWidth={2} fill="none" />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {channels.map((c) => {
          const highlight = c.key === activeKey;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => toggle(c.key)}
              aria-pressed={selectedKey === c.key}
              data-testid={`channel-${c.key}`}
              className={`rounded-xl p-3 text-left transition hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F25E] ${highlight ? 'bg-black text-white' : 'bg-[#FAF9F6] text-gray-900'}`}
            >
              <p className={`flex items-center gap-1.5 text-[11px] ${highlight ? 'text-gray-300' : 'text-gray-500'}`}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: highlight ? '#C6F25E' : c.color }} />
                {c.name}
              </p>
              <p className="mt-1 text-sm font-bold">
                {formatJt(c.revenue)}{' '}
                <span className={`text-[10px] font-semibold ${highlight ? 'text-[#C6F25E]' : 'text-emerald-600'}`}>{formatDelta(c.growth)}</span>
              </p>
              <div className={`mt-2 h-1 rounded-full ${highlight ? 'bg-white/20' : 'bg-gray-200'}`}>
                <div className="h-1 rounded-full" style={{ width: `${(c.revenue / maxRevenue) * 100}%`, backgroundColor: highlight ? '#C6F25E' : '#111111' }} />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

RevenueTrendCard.propTypes = {
  trend: PropTypes.arrayOf(PropTypes.object).isRequired,
  channels: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default RevenueTrendCard;
