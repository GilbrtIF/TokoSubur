import PropTypes from 'prop-types';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { channelColor, formatCompactNumber } from '../../utils/dashboardUtils';

// `channels` = charts.penjualanPerKanal dari GET /api/dashboard/summary.
function ChannelProportionChart({ channels, isLoading }) {
  const items = channels.map((c, index) => ({
    name: c.kanal,
    value: c.transaksi,
    color: channelColor(c.kanal, index),
  }));
  const totalOrders = items.reduce((sum, item) => sum + item.value, 0);

  return (
    <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm h-full flex flex-col">
      <div className="mb-2">
        <h3 className="font-bold text-gray-900">Proporsi Penjualan per Kanal</h3>
        <p className="text-xs text-gray-500 mt-1">Distribusi pesanan di berbagai saluran</p>
      </div>

      {isLoading ? (
        <div className="flex flex-1 min-h-[200px] items-center justify-center">
          <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
        </div>
      ) : totalOrders === 0 ? (
        <p className="flex flex-1 min-h-[200px] items-center justify-center text-sm text-gray-400">
          Belum ada pesanan pada periode ini.
        </p>
      ) : (
        <>
          <div className="flex-1 min-h-[200px] relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={items}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={2}
                  dataKey="value"
                  stroke="none"
                >
                  {items.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>

            {/* Label di tengah donat */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-lg font-bold text-gray-900">{formatCompactNumber(totalOrders)}</span>
              <span className="text-[10px] text-gray-400">Total Orders</span>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {items.map((item) => (
              <div key={item.name} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }}></span>
                  <span className="font-medium text-gray-700">{item.name}</span>
                </div>
                <span className="text-gray-500">{item.value.toLocaleString('id-ID')} orders</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

ChannelProportionChart.propTypes = {
  channels: PropTypes.arrayOf(
    PropTypes.shape({ kanal: PropTypes.string.isRequired, transaksi: PropTypes.number.isRequired }),
  ).isRequired,
  isLoading: PropTypes.bool,
};

export default ChannelProportionChart;
