import { useState } from 'react';
import PropTypes from 'prop-types';
import SegmentedToggle from './SegmentedToggle';
import ShareDonutCard from './ShareDonutCard';
import { formatNumberId, formatRupiahJuta } from '../../utils/salesAnalyticsUtils';

const METRICS = [
  { key: 'omzet', label: 'Omzet' },
  { key: 'unit', label: 'Unit terjual' },
];

// Proporsi penjualan per kanal, bisa dilihat dari omzet (rupiah) atau jumlah barang terjual.
function ChannelShareCard({ channels }) {
  const [metric, setMetric] = useState('omzet');
  const isOmzet = metric === 'omzet';

  const totalRevenueJuta = channels.reduce((sum, c) => sum + c.revenueJuta, 0);
  const totalUnits = channels.reduce((sum, c) => sum + c.units, 0);

  const items = channels.map((c) => ({
    name: c.name,
    color: c.color,
    pct: isOmzet ? c.revenuePct : c.unitsPct,
    valueLabel: isOmzet ? formatRupiahJuta(c.revenueJuta) : `${formatNumberId(c.units)} unit`,
  }));

  return (
    <ShareDonutCard
      testId="channel-share-card"
      title="Proporsi Penjualan per Kanal"
      subtitle="Berapa bagian dari total penjualan yang datang dari tiap kanal. Bisa dilihat dari omzet (rupiah) atau dari jumlah barang terjual."
      items={items}
      pctDigits={0}
      centerValue={isOmzet ? formatRupiahJuta(totalRevenueJuta) : formatNumberId(totalUnits)}
      centerCaption={isOmzet ? 'Total Omzet' : 'Total Unit'}
      action={<SegmentedToggle options={METRICS} value={metric} onChange={setMetric} label="Tampilkan proporsi sebagai" />}
    />
  );
}

ChannelShareCard.propTypes = {
  channels: PropTypes.arrayOf(PropTypes.object).isRequired,
};

export default ChannelShareCard;