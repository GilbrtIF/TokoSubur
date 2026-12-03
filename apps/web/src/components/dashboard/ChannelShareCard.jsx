import PropTypes from 'prop-types';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { formatNumber } from '../../utils/dashboardUtils';

// Urutan sesuai desain: Tokopedia, Shopee, TikTok Shop, Offline Retail
const ORDER = ['tokopedia', 'shopee', 'tiktok', 'offline'];

function ChannelShareCard({ channels }) {
  const sorted = ORDER.map((k) => channels.find((c) => c.key === k)).filter(Boolean);
  const total = sorted.reduce((s, c) => s + c.orders, 0);
  const withPct = sorted.map((c) => ({ ...c, pct: total ? Math.round((c.orders / total) * 100) : 0 }));

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:p-5">
      <h2 className="text-sm font-bold text-gray-900">Proporsi Penjualan per Kanal</h2>
      <p className="text-[11px] text-gray-400">Distribusi pesanan di berbagai saluran</p>

      <div className="relative mx-auto mt-4 h-48 w-48" data-testid="share-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={withPct} dataKey="orders" nameKey="name" innerRadius={52} outerRadius={88} paddingAngle={2} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>
              {withPct.map((c) => <Cell key={c.key} fill={c.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>

      <ul className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[10px] font-semibold text-gray-500">
        {withPct.map((c) => (
          <li key={c.key}>{c.name} {c.pct}%</li>
        ))}
      </ul>

      <ul className="mt-4 space-y-2">
        {withPct.map((c) => (
          <li key={c.key} className="flex items-center justify-between rounded-lg bg-[#FAF9F6] px-3 py-2 text-xs">
            <span className="flex items-center gap-2 font-medium text-gray-800">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
              {c.name === 'Offline' ? 'Offline Retail' : c.name}
            </span>
            <span className="text-gray-400">{formatNumber(c.orders)} orders</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

ChannelShareCard.propTypes = {
  channels: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default ChannelShareCard;
