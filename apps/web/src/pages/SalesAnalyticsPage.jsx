import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import PropTypes from 'prop-types';
import AnalyticsHeader from '../components/analytics/AnalyticsHeader';
import SalesTrendCard from '../components/analytics/SalesTrendCard';
import ChannelShareCard from '../components/analytics/ChannelShareCard';
import ShareDonutCard from '../components/analytics/ShareDonutCard';
import ProfitBarsCard from '../components/analytics/ProfitBarsCard';
import ProductRankingCard from '../components/analytics/ProductRankingCard';
import MarketplacePerformanceCard from '../components/analytics/MarketplacePerformanceCard';
import LowConversionCard from '../components/analytics/LowConversionCard';
import MarketplaceMetricsImportModal from '../components/analytics/MarketplaceMetricsImportModal';
import { useSalesAnalytics } from '../hooks/useSalesAnalytics';
import { currentMonth, monthBounds, shiftMonth } from '../utils/monthPeriod';
import { formatRupiahJuta, formatRupiahShort, formatNumberId } from '../utils/salesAnalyticsUtils';

function UnavailableCard({ title }) {
  return <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6"><h2 className="font-bold text-gray-900">{title}</h2><p className="mt-3 text-xs text-gray-500">Data untuk rentang bulan ini belum tersedia dari API.</p></section>;
}
UnavailableCard.propTypes = { title: PropTypes.string.isRequired };

function SalesAnalyticsPage() {
  const queryClient = useQueryClient();
  const [months, setMonths] = useState(() => ({ from: shiftMonth(currentMonth(), -2), to: currentMonth() }));
  const range = useMemo(() => monthBounds(months.from, months.to), [months.from, months.to]);
  const { data, isLoading, error, refetch } = useSalesAnalytics(range);
  const [importOpen, setImportOpen] = useState(false);
  const [importResult, setImportResult] = useState(null);

  const breadcrumb = <div className="mb-8 -mx-4 -mt-4 hidden border-b border-[#EBEAE6] px-6 py-5 text-xs text-[#888780] md:-mx-6 md:flex md:px-6">
    Workspace <span className="px-2 text-[#C2C0B9]">/</span> <span className="font-medium text-[#292821]">Sales Analytics</span>
  </div>;
  const header = <AnalyticsHeader range={months} onPeriodChange={(value) => { setMonths(value); setImportResult(null); }} onImport={() => setImportOpen(true)} />;
  const importDialog = importOpen && <MarketplaceMetricsImportModal onClose={() => setImportOpen(false)} onImported={(result) => {
    setImportResult(result);
    queryClient.invalidateQueries({ queryKey: ['sales-analytics'] });
  }} />;

  if (isLoading || error || !data) return <div className="mx-auto w-full max-w-7xl space-y-5 pb-10">
    {breadcrumb}
    {header}
    {importDialog}
    {error ? <div role="alert" className="rounded-2xl border border-red-100 bg-white p-6 text-center text-sm text-red-600">{error.message} <button type="button" onClick={() => refetch()} className="font-semibold underline">Coba lagi</button></div>
      : <div className="flex h-64 items-center justify-center rounded-2xl border border-gray-100 bg-white text-sm text-gray-500">Memuat Sales Analytics...</div>}
  </div>;

  const totalCategory = data.categories.reduce((sum, item) => sum + item.revenueJuta, 0);
  const categoryShare = data.categories.map((item) => ({ name: item.name, color: item.color, pct: item.pct, valueLabel: formatRupiahJuta(item.revenueJuta) }));
  const cards = [
    { label: 'Total omzet', value: formatRupiahJuta(data.kpi.revenue / 1e6) },
    { label: 'Unit terjual', value: formatNumberId(data.kpi.qty) },
    { label: 'Total transaksi', value: formatNumberId(data.kpi.transaksi) },
    { label: 'Rata-rata transaksi', value: formatRupiahShort(data.kpi.rataRataPerTransaksi) },
  ];

  return <div className="mx-auto w-full max-w-7xl space-y-5 pb-10">
    {breadcrumb}
    {header}
    {importDialog}
    {importResult && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-3 text-xs text-green-800">Import selesai: {importResult.inserted} baris disimpan, {importResult.duplicate} duplikat dilewati, {importResult.invalid} tidak valid.</p>}
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">{cards.map((card) => <div key={card.label} className="min-w-0 rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4"><p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">{card.label}</p><p className="mt-2 break-words text-base font-bold text-gray-900 sm:text-xl">{card.value}</p></div>)}</div>
    {data.trend.points.length === 0 ? <div className="rounded-2xl border border-gray-100 bg-white p-6 text-center text-sm text-gray-500">Belum ada penjualan pada rentang ini.</div> : <SalesTrendCard key={`${range.from}-${range.to}`} trend={data.trend} channels={data.channels} />}
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <ChannelShareCard channels={data.channels} />
      {data.channelProfits ? (
        <ProfitBarsCard
          testId="channel-profit-card"
          title="Keuntungan Bersih per Kanal"
          subtitle="Persentase margin keuntungan dan laba bersih di tiap kanal. Persentase tertinggi menandakan kanal paling menguntungkan."
          items={data.channelProfits.items}
          note={data.channelProfits.note}
        />
      ) : (
        <UnavailableCard title="Keuntungan Bersih per Kanal" />
      )}
    </div>
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <ShareDonutCard title="Proporsi Omzet per Kategori" subtitle="Total omzet tiap kategori pada rentang terpilih." items={categoryShare} pctDigits={1} centerValue={formatRupiahJuta(totalCategory)} centerCaption="Total Omzet" />
      {data.categoryProfits ? (
        <ProfitBarsCard
          testId="category-profit-card"
          title="Keuntungan Bersih per Kategori"
          subtitle="Persentase margin keuntungan dan laba bersih setelah dikurangi modal barang serta biaya platform."
          items={data.categoryProfits.items}
          note={data.categoryProfits.note}
        />
      ) : (
        <UnavailableCard title="Keuntungan Bersih per Kategori" />
      )}
    </div>
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <MarketplacePerformanceCard marketplace={data.marketplace} />
      <LowConversionCard key={`conversion-${range.from}-${range.to}`} median={data.lowConversion.median} rows={data.lowConversion.rows} />
    </div>
    <ProductRankingCard key={`ranking-${range.from}-${range.to}`} ranking={data.ranking} />
  </div>;
}

export default SalesAnalyticsPage;
