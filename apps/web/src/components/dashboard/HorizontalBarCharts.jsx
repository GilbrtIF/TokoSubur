import PropTypes from 'prop-types';
import { BarChart, Bar, XAxis, YAxis, Cell, LabelList, ResponsiveContainer } from 'recharts';
import { RANK_COLORS, truncate } from '../../utils/dashboardUtils';

const axisTick = { fontSize: 10, fill: '#4B5563', fontWeight: 600 };

function ChartBody({ isLoading, error, emptyText, isEmpty, children }) {
  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
      </div>
    );
  }
  if (error) {
    return (
      <p role="alert" className="flex h-full items-center justify-center text-center text-sm text-red-600">
        {error.message}
      </p>
    );
  }
  if (isEmpty) {
    return (
      <p className="flex h-full items-center justify-center text-center text-sm text-gray-400">
        {emptyText}
      </p>
    );
  }
  return children;
}

ChartBody.propTypes = {
  isLoading: PropTypes.bool,
  error: PropTypes.object,
  emptyText: PropTypes.string.isRequired,
  isEmpty: PropTypes.bool.isRequired,
  children: PropTypes.node,
};

// `products` = lists.produkTerlaris dari GET /api/dashboard/summary.
export function TopProductsChart({ products, isLoading }) {
  const data = products.map((p, index) => ({
    name: truncate(p.nama),
    qty: p.qty,
    color: RANK_COLORS[index % RANK_COLORS.length],
  }));

  return (
    <div className="h-full rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-6">
        <h3 className="font-bold text-gray-900">Produk Terlaris</h3>
        <p className="text-xs text-gray-500 mt-1">Produk dengan penjualan tertinggi pada periode terpilih</p>
      </div>

      <div className="h-[220px] w-full">
        <ChartBody isLoading={isLoading} isEmpty={data.length === 0} emptyText="Belum ada penjualan pada periode ini.">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart layout="vertical" data={data} margin={{ top: 0, right: 30, left: 0, bottom: 0 }}>
              <XAxis type="number" hide />
              <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={axisTick} width={100} />
              <Bar dataKey="qty" radius={[0, 4, 4, 0]} barSize={16}>
                {data.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
                <LabelList dataKey="qty" position="right" style={{ fontSize: '10px', fontWeight: 'bold', fill: '#111827' }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartBody>
      </div>
    </div>
  );
}

TopProductsChart.propTypes = {
  products: PropTypes.arrayOf(PropTypes.object).isRequired,
  isLoading: PropTypes.bool,
};

// `items` = data dari GET /api/forecasts/demand-changes (prediksi 30 hari vs aktual 30 hari).
export function DemandForecastChart({ items, isLoading, error }) {
  const data = items
    .filter((item) => item.persentasePerubahan !== null && item.persentasePerubahan !== undefined)
    .map((item) => ({
      name: truncate(item.nama),
      percent: Math.round(item.persentasePerubahan * 10) / 10,
      color: item.persentasePerubahan >= 0 ? '#6B8E23' : '#EF4444',
    }));

  return (
    <div className="h-full rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-6">
        <h3 className="font-bold text-gray-900">Prediksi Kebutuhan Produk</h3>
        <p className="text-xs text-gray-500 mt-1">5 SKU dengan estimasi kenaikan/penurunan tertinggi 30 hari ke depan</p>
      </div>

      <div className="h-[220px] w-full">
        <ChartBody
          isLoading={isLoading}
          error={error}
          isEmpty={data.length === 0}
          emptyText="Belum ada prediksi. Data muncul setelah model prediksi diaktifkan."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart layout="vertical" data={data} margin={{ top: 0, right: 30, left: 0, bottom: 0 }}>
              <XAxis type="number" hide />
              <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={axisTick} width={100} />
              <Bar dataKey="percent" radius={[0, 4, 4, 0]} barSize={16}>
                {data.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
                <LabelList
                  dataKey="percent"
                  position="right"
                  formatter={(val) => `${val > 0 ? '+' : ''}${val}%`}
                  style={{ fontSize: '10px', fontWeight: 'bold', fill: '#111827' }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartBody>
      </div>
    </div>
  );
}

DemandForecastChart.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
  isLoading: PropTypes.bool,
  error: PropTypes.object,
};
