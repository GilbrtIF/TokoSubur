
import PropTypes from 'prop-types';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';

const STATUS_CONFIG = {
  aman: {
    label: 'Aman',
    color: '#84CC16',
  },
  waspada: {
    label: 'Waspada',
    color: '#F59E0B',
  },
  kritis: {
    label: 'Kritis',
    color: '#EF4444',
  },
  perlu_dicek: {
    label: 'Perlu Dicek',
    color: '#94A3B8',
  },
};

const STATUS_ORDER = ['aman', 'waspada', 'kritis', 'perlu_dicek'];

const formatNumber = (value) =>
  Number(value).toLocaleString('id-ID');

function StockConditionChart({ conditions, isLoading }) {
  const data = STATUS_ORDER.map((status) => {
    const item = conditions.find(
      (condition) => condition.status === status,
    );

    return {
      status,
      label: STATUS_CONFIG[status].label,
      jumlah: Math.max(0, Number(item?.jumlah) || 0),
      color: STATUS_CONFIG[status].color,
    };
  });

  const totalSku = data.reduce(
    (total, item) => total + item.jumlah,
    0,
  );

  return (
    <section className="h-full rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-3">
        <h3 className="font-bold text-gray-900">
          Kondisi Stok
        </h3>
        <p className="mt-1 text-xs text-gray-500">
          Distribusi SKU berdasarkan kondisi persediaan saat ini
        </p>
      </div>

      {isLoading ? (
        <div className="flex min-h-[280px] items-center justify-center">
          <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
        </div>
      ) : totalSku === 0 ? (
        <div className="flex min-h-[280px] items-center justify-center text-center text-sm text-gray-400">
          Data kondisi stok belum tersedia.
        </div>
      ) : (
        <>
          <div className="relative h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.filter((item) => item.jumlah > 0)}
                  dataKey="jumlah"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={82}
                  paddingAngle={3}
                  stroke="none"
                >
                  {data
                    .filter((item) => item.jumlah > 0)
                    .map((item) => (
                      <Cell
                        key={item.status}
                        fill={item.color}
                      />
                    ))}
                </Pie>

                <Tooltip
                  formatter={(value, name) => [
                    `${formatNumber(value)} SKU`,
                    name,
                  ]}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #E5E7EB',
                    boxShadow: '0 4px 12px rgb(0 0 0 / 0.06)',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold text-gray-900">
                {formatNumber(totalSku)}
              </span>
              <span className="text-[10px] font-medium text-gray-400">
                Total SKU
              </span>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4">
            {data.map((item) => {
              const percentage =
                totalSku > 0
                  ? (item.jumlah / totalSku) * 100
                  : 0;

              return (
                <div
                  key={item.status}
                  className="min-w-0"
                >
                  <div className="mb-1 flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate text-xs font-medium text-gray-600">
                      {item.label}
                    </span>
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-bold text-gray-900">
                      {formatNumber(item.jumlah)}
                    </span>
                    <span className="text-[10px] text-gray-400">
                      {percentage.toFixed(1).replace('.', ',')}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

StockConditionChart.propTypes = {
  conditions: PropTypes.arrayOf(
    PropTypes.shape({
      status: PropTypes.string.isRequired,
      jumlah: PropTypes.number.isRequired,
    }),
  ).isRequired,
  isLoading: PropTypes.bool,
};

export default StockConditionChart;
