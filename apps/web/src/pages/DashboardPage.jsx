import { useState } from 'react';
import { Download } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useDashboardData } from '../hooks/useDashboardData';
import { downloadSalesExport } from '../services/analyticsService';
import StatCard from '../components/dashboard/StatCard';
import SalesTrendChart from '../components/dashboard/SalesTrendChart';
import ChannelProportionChart from '../components/dashboard/ChannelProportionChart';
import { TopProductsChart, DemandForecastChart } from '../components/dashboard/HorizontalBarCharts';
import { toDisplayDate } from '../utils/transactionUtils';
import {
  DEFAULT_PERIOD_KEY,
  PERIODS,
  formatCompactRupiah,
  formatGrowthBadge,
  growthBadgeType,
} from '../utils/dashboardUtils';
import StreamlitEmbed from '../components/dashboard/StreamlitEmbed';

const todayLabel = () =>
  new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());

function DashboardPage() {
  const { user } = useAuth();
  const [periodKey, setPeriodKey] = useState(DEFAULT_PERIOD_KEY);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const {
    summary,
    summaryLoading,
    summaryError,
    trend,
    trendLoading,
    trendError,
    demand,
    demandLoading,
    demandError,
  } = useDashboardData(periodKey);

  const cards = summary?.cards;
  const periode = summary?.periode;
  const placeholder = '...';

  const handleExport = async () => {
    if (!periode) return;
    setExportError('');
    setExporting(true);
    try {
      await downloadSalesExport({ from: periode.from, to: periode.to });
    } catch (error) {
      setExportError(error.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto pb-10">

      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">
            {todayLabel()}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900">
            Welcome Back, {user?.name?.split(' ')[0] || 'Pengguna'}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Pantau kondisi persediaan toko hari ini dan pantau stok kebutuhan stok tetap terpenuhi.
          </p>
        </div>

        <div className="flex w-full flex-col items-start gap-2 md:w-auto md:items-end">
          <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:flex-nowrap">
            <div className="flex max-w-full min-w-0 overflow-x-auto bg-gray-200/60 p-1 rounded-full text-xs font-medium text-gray-600">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPeriodKey(p.key)}
                  className={`shrink-0 whitespace-nowrap px-4 py-1.5 rounded-full transition-colors ${
                    periodKey === p.key ? 'bg-black text-white shadow-sm' : 'hover:bg-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExport}
              disabled={!periode || exporting}
              className="ml-auto flex shrink-0 items-center gap-2 rounded-full bg-black px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-gray-800 disabled:opacity-50 md:ml-0"
            >
              <Download size={14} className="text-[#C6F25E]" /> {exporting ? 'Mengunduh...' : 'Export'}
            </button>
          </div>
          {periode && (
            <p className="text-[11px] text-gray-400">
              Periode: {toDisplayDate(periode.from)} s/d {toDisplayDate(periode.to)}
            </p>
          )}
          {exportError && (
            <p role="alert" className="text-[11px] text-red-600">{exportError}</p>
          )}
        </div>
      </div>

      {summaryError && (
        <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-600">
          Gagal memuat ringkasan dashboard: {summaryError.message}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Total Omzet"
          value={cards ? formatCompactRupiah(cards.omzet.value) : placeholder}
          badge={cards ? formatGrowthBadge(cards.omzet.growthPercent) : undefined}
          badgeType={cards ? growthBadgeType(cards.omzet.growthPercent) : 'success'}
        />
        <StatCard
          title="Unit Terjual"
          value={cards ? cards.qtyTerjual.value.toLocaleString('id-ID') : placeholder}
          badge={cards ? formatGrowthBadge(cards.qtyTerjual.growthPercent) : undefined}
          badgeType={cards ? growthBadgeType(cards.qtyTerjual.growthPercent) : 'success'}
        />
        <StatCard
          title="Total Transaksi"
          value={cards ? cards.jumlahTransaksi.value.toLocaleString('id-ID') : placeholder}
          badge={cards ? formatGrowthBadge(cards.jumlahTransaksi.growthPercent) : undefined}
          badgeType={cards ? growthBadgeType(cards.jumlahTransaksi.growthPercent) : 'success'}
        />
        <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-[0_2px_10px_rgb(0,0,0,0.02)] flex flex-col justify-between">
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">SKU Kritis</p>
          <h3 className="text-2xl font-bold text-red-500">
            {cards ? cards.skuKritis.value.toLocaleString('id-ID') : placeholder}
          </h3>
          <p className="text-[10px] text-gray-400 mt-2">Perlu Tindakan Segera</p>
        </div>
      </div>

      {/* Main Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <div className="lg:col-span-2">
          <SalesTrendChart data={trend} isLoading={trendLoading} error={trendError} />
        </div>
        <div className="lg:col-span-1">
          <ChannelProportionChart
            channels={summary?.charts?.penjualanPerKanal ?? []}
            isLoading={summaryLoading && !summary}
          />
        </div>
      </div>

      {/* Bottom Charts Section */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DemandForecastChart items={demand} isLoading={demandLoading} error={demandError} />
        <TopProductsChart
          products={summary?.lists?.produkTerlaris ?? []}
          isLoading={summaryLoading && !summary}
        />
      </div>
                  <StreamlitEmbed />


    </div>
  );
}

export default DashboardPage;
