import PropTypes from 'prop-types';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { formatRupiah } from '../../utils/transactionUtils';
import { formatAxisRupiah } from '../../utils/dashboardUtils';

function SalesTrendChart({ data, isLoading, error }) {
  const hasSales = data.some((point) => point.online > 0 || point.offline > 0);

  return (
    <div className="h-full rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="font-bold text-gray-900">Tren Omzet Penjualan per Kanal</h3>
          <p className="text-xs text-gray-500 mt-1">Perbandingan pendapatan offline vs. online</p>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-[10px] font-medium text-gray-500">
          <div className="flex items-center gap-1"><span className="w-4 h-0.5 bg-gray-800"></span> Online Revenue</div>
          <div className="flex items-center gap-1"><span className="w-4 h-0.5 bg-[#C6F25E]"></span> Offline Revenue</div>
        </div>
      </div>

      <div className="h-[250px] w-full">
        {isLoading ? (
          <div className="flex h-full items-center justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
          </div>
        ) : error ? (
          <p role="alert" className="flex h-full items-center justify-center text-center text-sm text-red-600">
            {error.message}
          </p>
        ) : !hasSales ? (
          <p className="flex h-full items-center justify-center text-sm text-gray-400">
            Belum ada penjualan pada periode ini.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 0, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="colorOnline" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#111827" stopOpacity={0.1}/>
                  <stop offset="95%" stopColor="#111827" stopOpacity={0}/>
                </linearGradient>
                <linearGradient id="colorOffline" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#C6F25E" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="#C6F25E" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#9CA3AF' }} dy={10} interval="preserveStartEnd" />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#9CA3AF' }} tickFormatter={formatAxisRupiah} />
              <Tooltip
                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                formatter={(value, name) => [formatRupiah(value), name]}
              />
              <Area type="monotone" name="Online" dataKey="online" stroke="#111827" strokeWidth={2} fillOpacity={1} fill="url(#colorOnline)" />
              <Area type="monotone" name="Offline" dataKey="offline" stroke="#C6F25E" strokeWidth={2} fillOpacity={1} fill="url(#colorOffline)" />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

SalesTrendChart.propTypes = {
  data: PropTypes.arrayOf(
    PropTypes.shape({
      name: PropTypes.string.isRequired,
      online: PropTypes.number.isRequired,
      offline: PropTypes.number.isRequired,
    }),
  ).isRequired,
  isLoading: PropTypes.bool,
  error: PropTypes.object,
};

export default SalesTrendChart;
