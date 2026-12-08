import PropTypes from 'prop-types';
import {
  formatDeltaPercent,
  formatNumberId,
  formatPercentSpaced,
  formatPoin,
  formatRupiahShort,
} from '../../utils/salesAnalyticsUtils';

function Badge({ children, positive }) {
  return (
    <span
      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
        positive ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'
      }`}
    >
      {children}
    </span>
  );
}

Badge.propTypes = { children: PropTypes.node.isRequired, positive: PropTypes.bool.isRequired };

function KpiCard({ label, labelClass, value, badge, caption }) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <p className={`text-[10px] font-bold uppercase tracking-wider ${labelClass}`}>{label}</p>
      <div className="mt-2 flex flex-wrap items-end gap-x-2 gap-y-1">
        <h3 className="text-2xl font-bold text-gray-900">{value}</h3>
        {badge}
      </div>
      <p className="mt-2 text-[10px] text-gray-400">{caption}</p>
    </div>
  );
}

KpiCard.propTypes = {
  label: PropTypes.string.isRequired,
  labelClass: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  badge: PropTypes.node,
  caption: PropTypes.string.isRequired,
};

function AnalyticsKpiCards({ kpi }) {
  const { marginBersih, rataRataTransaksi, skuTerjual, porsiOnline } = kpi;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        label="Margin bersih"
        labelClass="text-green-700"
        value={formatPercentSpaced(marginBersih.value)}
        badge={<Badge positive={marginBersih.delta >= 0}>{formatPoin(marginBersih.delta)}</Badge>}
        caption="vs. Previous Period"
      />
      <KpiCard
        label="Rata rata nilai per transaksi"
        labelClass="text-teal-700"
        value={formatRupiahShort(rataRataTransaksi.value)}
        badge={<Badge positive={rataRataTransaksi.delta >= 0}>{formatDeltaPercent(rataRataTransaksi.delta)}</Badge>}
        caption="vs. Previous Period"
      />
      <KpiCard
        label="SKU yang terjual"
        labelClass="text-teal-800"
        value={`${formatNumberId(skuTerjual.value)} SKU`}
        caption={`dari ${formatNumberId(skuTerjual.total)} SKU yang dijual`}
      />
      <KpiCard
        label="Porsi omzet online"
        labelClass="text-violet-600"
        value={formatPercentSpaced(porsiOnline.value)}
        badge={<Badge positive={porsiOnline.delta >= 0}>{formatPoin(porsiOnline.delta)}</Badge>}
        caption="vs. Previous Period"
      />
    </div>
  );
}

AnalyticsKpiCards.propTypes = {
  kpi: PropTypes.shape({
    marginBersih: PropTypes.object.isRequired,
    rataRataTransaksi: PropTypes.object.isRequired,
    skuTerjual: PropTypes.object.isRequired,
    porsiOnline: PropTypes.object.isRequired,
  }).isRequired,
};

export default AnalyticsKpiCards;