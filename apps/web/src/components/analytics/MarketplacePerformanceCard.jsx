import PropTypes from 'prop-types';
import { formatNumberId, formatPercent } from '../../utils/salesAnalyticsUtils';

function StatBox({ label, value, caption }) {
  return (
    <div className="rounded-xl bg-gray-50 p-3">
      <p className="text-[9px] font-bold uppercase tracking-wider text-gray-400">{label}</p>
      <p className="mt-1 text-lg font-bold text-gray-900">{value}</p>
      {caption && <p className="mt-0.5 text-[10px] font-semibold text-teal-600">{caption}</p>}
    </div>
  );
}

StatBox.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  caption: PropTypes.string,
};

function MarketplacePerformanceCard({ marketplace }) {
  const { impresi, klik, pesanan, ctr, konversi, rows } = marketplace;

  return (
    <section className="min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6" data-testid="marketplace-card">
      <h2 className="font-bold text-gray-900">Performa Marketplace</h2>
      <p className="mt-1 max-w-md text-xs text-gray-500">
        Perbandingan efektivitas traffic tiap marketplace. Semakin tinggi persentase CTR dan konversi, semakin optimal
        performa kanalnya.
      </p>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <StatBox label="Impresi" value={formatNumberId(impresi)} />
        <StatBox label="Klik" value={formatNumberId(klik)} caption={`CTR ${formatPercent(ctr, 2)}`} />
        <StatBox label="Pesanan" value={formatNumberId(pesanan)} caption={`Konversi ${formatPercent(konversi, 2)}`} />
      </div>

      {rows.length === 0 ? <p className="mt-4 rounded-xl bg-gray-50 p-4 text-xs text-gray-500">Belum ada metrik marketplace pada periode ini.</p> : <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[420px] text-left text-xs">
          <thead>
            <tr className="text-[9px] font-bold uppercase tracking-wider text-gray-400">
              <th className="py-2 pr-2 font-bold">Kanal</th>
              <th className="px-2 py-2 text-right font-bold">Impresi</th>
              <th className="px-2 py-2 text-right font-bold">Klik</th>
              <th className="px-2 py-2 text-right font-bold">Pesanan</th>
              <th className="px-2 py-2 text-right font-bold">CTR</th>
              <th className="py-2 pl-2 text-right font-bold">Konversi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((row) => (
              <tr key={row.name}>
                <td className="py-2.5 pr-2 font-semibold text-gray-900">{row.name}</td>
                <td className="px-2 py-2.5 text-right text-gray-600">{formatNumberId(row.impresi)}</td>
                <td className="px-2 py-2.5 text-right text-gray-600">{formatNumberId(row.klik)}</td>
                <td className="px-2 py-2.5 text-right text-gray-600">{formatNumberId(row.pesanan)}</td>
                <td className="px-2 py-2.5 text-right text-gray-600">{formatPercent(row.ctr, 2)}</td>
                <td
                  className={`py-2.5 pl-2 text-right font-bold ${row.konversi >= konversi ? 'text-green-600' : 'text-gray-700'}`}
                >
                  {formatPercent(row.konversi, 2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}

      <p className="mt-3 text-[10px] text-gray-400">CTR = klik / impresi · Konversi = pesanan / klik</p>
    </section>
  );
}

MarketplacePerformanceCard.propTypes = {
  marketplace: PropTypes.shape({
    impresi: PropTypes.number.isRequired,
    klik: PropTypes.number.isRequired,
    pesanan: PropTypes.number.isRequired,
    ctr: PropTypes.number.isRequired,
    konversi: PropTypes.number.isRequired,
    rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  }).isRequired,
};

export default MarketplacePerformanceCard;
