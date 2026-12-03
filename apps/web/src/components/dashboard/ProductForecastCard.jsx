import PropTypes from 'prop-types';

// Persentase perubahan kebutuhan; batang lime = naik, oranye = turun
function ProductForecastCard({ items }) {
  const max = Math.max(...items.map((i) => Math.abs(i.pct)), 1);
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:p-5">
      <h2 className="text-sm font-bold text-gray-900">Prediksi Kebutuhan Produk</h2>
      <p className="text-[11px] text-gray-400">{items.length} SKU dengan estimasi kebutuhan tertinggi bulan depan</p>

      <ul className="mt-4 space-y-3">
        {items.map((item) => {
          const up = item.pct >= 0;
          return (
            <li key={item.name}>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-medium text-gray-800">{item.name}</span>
                <span className={`font-semibold ${up ? 'text-emerald-600' : 'text-red-500'}`}>{up ? '+' : ''}{item.pct}%</span>
              </div>
              <div className="h-2.5 rounded-full bg-gray-100">
                <div
                  className="h-2.5 rounded-full"
                  style={{ width: `${Math.max(10, (Math.abs(item.pct) / max) * 100)}%`, backgroundColor: up ? '#D4F55A' : '#EA580C' }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

ProductForecastCard.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default ProductForecastCard;
