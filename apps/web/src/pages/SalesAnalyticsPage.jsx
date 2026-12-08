import { useState } from 'react';
import AnalyticsHeader from '../components/analytics/AnalyticsHeader';
import AnalyticsKpiCards from '../components/analytics/AnalyticsKpiCards';
import SalesTrendCard from '../components/analytics/SalesTrendCard';
import ChannelShareCard from '../components/analytics/ChannelShareCard';
import ShareDonutCard from '../components/analytics/ShareDonutCard';
import ProfitBarsCard from '../components/analytics/ProfitBarsCard';
import MarketplacePerformanceCard from '../components/analytics/MarketplacePerformanceCard';
import LowConversionCard from '../components/analytics/LowConversionCard';
import ProductRankingCard from '../components/analytics/ProductRankingCard';
import { useSalesAnalytics } from '../hooks/useSalesAnalytics';
import { ANALYTICS_PERIODS, DEFAULT_ANALYTICS_PERIOD } from '../utils/mockSalesAnalytics';
import { downloadRankingCsv, formatRupiahJuta } from '../utils/salesAnalyticsUtils';

const LIME = '#C6F25E';
const BLACK = '#111111';

function SalesAnalyticsPage() {
  const [periodKey, setPeriodKey] = useState(DEFAULT_ANALYTICS_PERIOD);
  const { data, isLoading, error, refetch } = useSalesAnalytics(periodKey);

  const header = (
    <AnalyticsHeader
      periods={ANALYTICS_PERIODS}
      periodKey={periodKey}
      onPeriodChange={setPeriodKey}
      onExport={() => data && downloadRankingCsv(data.ranking, `peringkat-produk-${periodKey}.csv`)}
    />
  );

  if (isLoading || !data) {
    return (
      <div className="mx-auto w-full max-w-7xl space-y-5 pb-10">
        {header}
        {error ? (
          <div role="alert" className="rounded-2xl border border-red-100 bg-white p-6 text-center text-sm text-red-600">
            Gagal memuat data Sales Analytics.{' '}
            <button type="button" onClick={() => refetch()} className="font-semibold underline">
              Coba lagi
            </button>
          </div>
        ) : (
          <div className="flex h-64 items-center justify-center rounded-2xl border border-gray-100 bg-white">
            <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-gray-900" />
          </div>
        )}
      </div>
    );
  }

  const channelMargins = data.channels.map((c) => ({ name: c.name, pct: c.margin, color: c.color }));
  const maxCategoryMargin = Math.max(...data.categories.map((c) => c.margin));
  const categoryMargins = data.categories.map((c) => ({
    name: c.name,
    pct: c.margin,
    color: c.margin === maxCategoryMargin ? LIME : BLACK,
  }));
  const categoryTotalJuta = data.categories.reduce((sum, c) => sum + c.revenueJuta, 0);
  const categoryShare = data.categories.map((c) => ({
    name: c.name,
    color: c.color,
    pct: c.pct,
    valueLabel: formatRupiahJuta(c.revenueJuta),
  }));

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 pb-10">
      {header}

      <AnalyticsKpiCards kpi={data.kpi} />

      <SalesTrendCard key={`trend-${periodKey}`} trend={data.trend} channels={data.channels} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChannelShareCard channels={data.channels} />
        <ProfitBarsCard
          testId="channel-profit-card"
          title="Keuntungan Bersih per Kanal"
          subtitle="Persentase margin keuntungan di tiap kanal. Persentase tertinggi menandakan kanal paling menguntungkan."
          items={channelMargins}
          note="Margin offline belum dikurangi biaya operasional toko; margin online sudah dikurangi komisi platform dan ongkir."
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ShareDonutCard
          testId="category-share-card"
          title="Proporsi Omzet per Kategori"
          subtitle="Total omzet tiap kategori beserta persentasenya dari seluruh omzet."
          items={categoryShare}
          pctDigits={1}
          centerValue={formatRupiahJuta(categoryTotalJuta)}
          centerCaption="Total Omzet"
        />
        <ProfitBarsCard
          testId="category-profit-card"
          title="Keuntungan Bersih per Kategori"
          subtitle="Persentase margin keuntungan setelah dikurangi modal barang dan biaya platform."
          items={categoryMargins}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <MarketplacePerformanceCard marketplace={data.marketplace} />
        <LowConversionCard key={`lowconv-${periodKey}`} median={data.lowConversion.median} rows={data.lowConversion.rows} />
      </div>

      <ProductRankingCard key={`ranking-${periodKey}`} ranking={data.ranking} />
    </div>
  );
}

export default SalesAnalyticsPage;
