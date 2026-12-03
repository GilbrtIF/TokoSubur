import PropTypes from 'prop-types';

function TopProductsCard({ items }) {
  const max = Math.max(...items.map((i) => i.units), 1);
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_2px_10px_rgb(0,0,0,0.02)] md:p-5">
      <h2 className="text-sm font-bold text-gray-900">Produk Terlaris Bulan Ini</h2>
      <p className="text-[11px] text-gray-400">{items.length} produk teratas dengan penjualan tertinggi</p>

      <ul className="mt-4 space-y-3">
        {items.map((item, index) => (
          <li key={item.name}>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium text-gray-800">{item.name}</span>
              <span className="font-semibold text-gray-900">{item.units} unit</span>
            </div>
            <div className="h-2.5 rounded-full bg-gray-100">
              <div className="h-2.5 rounded-full" style={{ width: `${Math.max(6, (item.units / max) * 100)}%`, backgroundColor: index === 0 ? '#C6F25E' : '#111111' }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

TopProductsCard.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default TopProductsCard;
