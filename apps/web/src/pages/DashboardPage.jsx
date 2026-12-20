import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft, ChevronRight, RefreshCw, Search,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, Cell, Line, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { useAuth } from '../hooks/useAuth';
import { useDashboardData } from '../hooks/useDashboardData';
import { syncActiveForecasts } from '../services/forecastService';
import { formatCompactRupiah, formatGrowthBadge, growthBadgeType } from '../utils/dashboardUtils';
import { buildDashboardChannels } from '../utils/dashboardChannels';
import { currentMonth, formatMonth } from '../utils/monthPeriod';
import MonthCalendarPicker from '../components/ui/MonthCalendarPicker';

const fallbackStocks = [
  { name: 'Aman', count: 0, color: '#84CC16', note: 'Stok masih cukup' },
  { name: 'Waspada', count: 0, color: '#FACC15', note: 'Mulai menipis, siapkan pesanan' },
  { name: 'Kritis', count: 0, color: '#F97316', note: 'Di batas minimum, pesan sekarang' },
  { name: 'Perlu dicek', count: 0, color: '#171717', note: 'Angka di sistem minus, hitung ulang fisiknya' },
];
const money = (n) => formatCompactRupiah(n);
const todayLabel = () => new Intl.DateTimeFormat('en-US', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta',
}).format(new Date()).toUpperCase();

function Card({ children, className = '' }) {
  return <section className={`rounded-[22px] border border-[#E9E8E4] bg-white p-5 shadow-[0_4px_16px_rgba(0,0,0,0.035)] sm:rounded-2xl sm:p-6 sm:shadow-none ${className}`}>{children}</section>;
}

function DashboardPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [periodKey, setPeriodKey] = useState(currentMonth);
  const [search, setSearch] = useState('');
  const [forecastPage, setForecastPage] = useState(1);
  const [syncingForecast, setSyncingForecast] = useState(false);
  const [syncNotice, setSyncNotice] = useState(null);
  const { summary, summaryLoading, summaryError, previousChannels, previousChannelsLoading, previousChannelsError, trend, previousTrend, trendLoading, forecast, forecastStocks, forecastTotal, forecastMonth, forecastLoading, forecastError, stockProjection, stockLeadTimes, stockProjectionLoading, stockProjectionError } = useDashboardData(periodKey, forecastPage, search);

  const canSyncForecast = user?.role === 'admin';
  const displayedForecastMonth = forecast?.resolvedMonth || forecastMonth;

  const handleSyncForecast = async () => {
    if (syncingForecast) return;
    setSyncingForecast(true);
    setSyncNotice(null);
    try {
      const result = await syncActiveForecasts();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['forecast-monthly-active'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-stock-projection'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['stocks'] }),
      ]);
      const rangeInfo = result.forecast_start && result.forecast_end
        ? ` (${result.forecast_start} s/d ${result.forecast_end})`
        : '';
      setSyncNotice({
        type: 'success',
        text: `Sinkronisasi N-HiTS selesai: ${result.sku_forecasted_count ?? 0} SKU diperbarui${rangeInfo}.`,
      });
    } catch (error) {
      setSyncNotice({
        type: 'error',
        text: error.message || 'Gagal menyinkronkan prediksi N-HiTS.',
      });
    } finally {
      setSyncingForecast(false);
    }
  };
  const cards = summary?.cards;
  const trendData = useMemo(() => {
    return trend.map((point, i) => ({
      day: point.name,
      current: trend.slice(0, i + 1).reduce((sum, row) => sum + row.online + row.offline, 0),
      previous: previousTrend[i]
        ? previousTrend.slice(0, i + 1).reduce((sum, row) => sum + row.online + row.offline, 0)
        : null,
    }));
  }, [trend, previousTrend]);
  const displayedChannels = buildDashboardChannels(summary?.charts?.penjualanPerKanal, previousChannels);
  const displayedBestSelling = [...(summary?.lists?.produkTerlaris ?? [])]
    .sort((a, b) => b.qty - a.qty).slice(0, 5);
  const maxSold = Math.max(1, ...displayedBestSelling.map((item) => item.qty));
  const maxDays = Math.max(1, ...stockProjection.flatMap((item) => [Number(item.estimasiHariHabis) || 0, Number(stockLeadTimes[item.sku]) || 0]));
  const stocks = summary?.charts?.kondisiStok?.length
    ? fallbackStocks.map((item) => ({ ...item, count: summary.charts.kondisiStok.find((row) => row.status === item.name.toLowerCase().replace(' ', '_'))?.jumlah ?? item.count }))
    : fallbackStocks;
  const stockTotal = stocks.reduce((sum, item) => sum + item.count, 0);
  const forecastBySku = new Map((forecast?.items ?? []).map((item) => [item.sku, item]));
  const pageSize = 5;
  const forecastPageCount = Math.max(1, Math.ceil(forecastTotal / pageSize));
  const currentForecastPage = Math.min(forecastPage, forecastPageCount);
  const pageNumbers = [...new Set([1, 2, 3, currentForecastPage - 1, currentForecastPage, currentForecastPage + 1, forecastPageCount]
    .filter((page) => page >= 1 && page <= forecastPageCount))].sort((a, b) => a - b);
  const monthLabel = (month) => new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
  const shortMonthLabel = (month) => new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`)).toUpperCase();
  const displayName = user?.name?.split(' ')[0] || 'Fauzi';


  return (
    <div className="mx-auto w-full max-w-[1480px] pb-10 text-[#171717]">
      <div className="mb-8 -mx-4 -mt-4 hidden border-b border-[#EBEAE6] px-6 py-5 text-xs text-[#888780] md:-mx-6 md:flex md:px-6">
        Workspace <span className="px-2 text-[#C2C0B9]">/</span> <span className="font-medium text-[#292821]">Dashboard</span>
      </div>
      <div className="mb-5 flex flex-col justify-between gap-5 md:mb-7 xl:flex-row xl:items-end">
        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[#9B9991]">{todayLabel()}</p>
          <h1 className="text-[27px] font-bold leading-tight tracking-tight sm:text-[30px]">Welcome Back, {displayName}</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-[#89877F] sm:mt-1 sm:text-xs">Pantau kondisi persediaan toko hari ini dan pastikan setiap kebutuhan stok tetap terpenuhi.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <MonthCalendarPicker value={periodKey} onChange={setPeriodKey} maxDate={currentMonth()} />
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi title="OMZET BULAN INI" value={cards ? money(cards.omzet.value) : '-'} mobileValue={cards ? money(cards.omzet.value).replace(' Juta', ' Jt').replace(' Miliar', ' M') : '-'} badge={cards ? formatGrowthBadge(cards.omzet.growthPercent) : null} color="#3F75D6" type={cards ? growthBadgeType(cards.omzet.growthPercent) : 'success'} />
        <Kpi title="UNIT TERJUAL" value={cards ? cards.qtyTerjual.value.toLocaleString('id-ID') : '-'} badge={cards ? formatGrowthBadge(cards.qtyTerjual.growthPercent) : null} color="#43836D" type={cards ? growthBadgeType(cards.qtyTerjual.growthPercent) : 'success'} />
        <Kpi title="TOTAL TRANSAKSI" value={cards ? cards.jumlahTransaksi.value.toLocaleString('id-ID') : '-'} badge={cards ? formatGrowthBadge(cards.jumlahTransaksi.growthPercent) : null} color="#4093A3" type={cards ? growthBadgeType(cards.jumlahTransaksi.growthPercent) : 'success'} />
        <Kpi title="SKU KRITIS" value={cards ? cards.skuKritis.value.toLocaleString('id-ID') : '-'} color="#A34BD1" foot="Segera pesan ke supplier" aside={<Link to="/inventory" className="text-[#55534D] hover:underline sm:text-[9px] sm:text-[#AAA89F] sm:underline">Lihat ke Inventory</Link>} />
      </div>
      {summaryError && <div className="mb-4 text-[10px] text-[#9B9991]">Ringkasan API belum tersedia. Silakan coba lagi.</div>}

      <div className="mb-5 grid grid-cols-1 gap-3 xl:grid-cols-[1.85fr_1fr]">
        <Card>
          <h2 className="text-[16px] font-semibold sm:text-sm">Laju Perkembangan Omzet {formatMonth(periodKey)}</h2>
          <p className="mt-1 max-w-[650px] text-[12px] leading-relaxed text-[#99978F] sm:text-[10px]">Total omzet yang terkumpul dari tanggal 1 sampai akhir bulan terpilih, dibandingkan dengan bulan sebelumnya.<span className="hidden sm:inline"> Jika garis hijau berada di atas garis abu-abu, penjualan bulan terpilih lebih baik dari bulan sebelumnya pada tanggal yang sama.</span></p>
          <div className="mt-6 flex gap-4 text-[10px] text-[#77756E]"><span className="flex items-center gap-1.5"><i className="h-[2px] w-3 bg-[#20201D]" />Bulan Terpilih</span><span className="flex items-center gap-1.5"><i className="w-3 border-t border-dashed border-[#A4A59A]" />Bulan Sebelumnya</span></div>
          <div className="mt-3 h-[220px] w-full sm:h-[240px]">
            {trendLoading && !trend?.length ? <div className="grid h-full place-items-center text-xs text-[#A6A49D]">Memuat tren penjualan...</div> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={trendData} margin={{ top: 10, right: 8, left: -8, bottom: 0 }}>
              <defs><linearGradient id="dashboardFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#C7EF59" stopOpacity={0.5}/><stop offset="100%" stopColor="#C7EF59" stopOpacity={0.02}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="#F0EFEB"/><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 9, fill: '#AAA89F' }} interval="preserveStartEnd"/><YAxis axisLine={false} tickLine={false} tick={{ fontSize: 9, fill: '#AAA89F' }} tickFormatter={(v) => `${Math.round(v / 1000)}K`} domain={[0, 'auto']}/>
              <Tooltip formatter={(value) => money(value)}/><Area type="monotone" dataKey="current" name="Bulan Ini" stroke="#20201D" strokeWidth={2} fill="url(#dashboardFill)"/><Line type="monotone" dataKey="previous" name="Bulan Sebelumnya" stroke="#B8BBAA" strokeDasharray="3 3" strokeWidth={1.5} dot={false} connectNulls={false}/>
            </AreaChart></ResponsiveContainer>}
          </div>
          {summaryError ? <p role="alert" className="mt-5 text-xs text-red-600">Omzet per kanal gagal dimuat.</p> : <>
            {previousChannelsError && <p role="alert" className="mt-5 text-xs text-[#99978F]">Perbandingan dengan bulan sebelumnya belum tersedia.</p>}
            <div className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
              {displayedChannels.map((channel) => {
                const loading = summaryLoading || previousChannelsLoading;
                const amount = money(channel.revenue);
                const growth = formatGrowthBadge(channel.growthPercent) ?? '—';
                return <div key={channel.name} className={`min-w-0 rounded-xl border p-3 text-left ${!loading && channel.highlighted ? 'border-[#141411] bg-[#111111] text-white' : 'border-[#F1F0EC] bg-[#FAF9F6] text-[#282721]'}`}>
                  <span className="mb-2 flex items-center gap-1.5 text-[11px] text-current sm:text-[10px]"><i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: !loading && channel.highlighted ? '#C7F24F' : '#111111' }}/>{channel.name}</span>
                  <span className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold">
                    <span className="min-w-0 truncate" aria-live="polite">{loading ? 'Memuat...' : <><span className="sm:hidden">{amount.replace(' Juta', ' Jt').replace(' Miliar', ' M')}</span><span className="hidden sm:inline">{amount}</span></>}</span>
                    <small title={loading ? undefined : channel.growthPercent === null ? 'Omzet bulan sebelumnya nol atau tidak tersedia' : 'Perubahan omzet dari bulan sebelumnya'} className={!loading && channel.highlighted ? 'text-[#C9EE58]' : channel.growthPercent < 0 ? 'text-red-600' : 'text-[#30966D]'}>{loading ? '—' : growth}</small>
                  </span>
                  <span className="mt-2 block h-1 rounded-full bg-black/10"><i className="block h-full rounded-full bg-[#C9EA57]" style={{ width: `${loading ? 0 : channel.share}%` }}/></span>
                </div>;
              })}
            </div>
          </>}
        </Card>
        <Card>
          <h2 className="text-[16px] font-semibold sm:text-sm">Kondisi Stok Terkini</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-[#99978F] sm:text-[10px]">Paket rakitan dan extra kardus + bubblewrap tidak dihitung karena stoknya tidak dicatat per unit.</p>
          <div className="relative mx-auto my-3 h-[225px] max-w-[260px] sm:my-2 sm:h-[190px]">
            <div className="h-full sm:hidden"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={stocks} dataKey="count" nameKey="name" cx="50%" cy="50%" innerRadius={58} outerRadius={92} paddingAngle={2} stroke="white" strokeWidth={2}>{stocks.map((s) => <Cell key={s.name} fill={s.color}/>)}</Pie><Tooltip formatter={(v) => `${v} SKU`}/></PieChart></ResponsiveContainer></div>
            <div className="hidden h-full sm:block"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={stocks} dataKey="count" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={70} paddingAngle={2} stroke="white" strokeWidth={2}>{stocks.map((s) => <Cell key={s.name} fill={s.color}/>)}</Pie><Tooltip formatter={(v) => `${v} SKU`}/></PieChart></ResponsiveContainer></div>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="text-[27px] leading-none sm:text-xl">{stockTotal ? Math.round((stocks[0].count / stockTotal) * 100) : 0}%</strong><span className="mt-1 text-[10px] text-[#99978F] sm:hidden">SKU Aman</span></div>
          </div>
          <div className="space-y-2 sm:space-y-1.5">{stocks.map((s) => <div key={s.name} className="flex items-center justify-between rounded-xl bg-[#FAF9F6] px-3 py-2.5 sm:rounded-lg sm:px-2.5 sm:py-2"><div className="flex min-w-0 items-center gap-2"><i className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }}/><div><p className="text-[12px] font-semibold sm:text-[10px]">{s.name}</p><p className="text-[9px] text-[#A09E96] sm:text-[8px]">{s.note}</p></div></div><span className="shrink-0 text-[11px] text-[#69675F] sm:text-[10px]">{s.count} SKU</span></div>)}</div>
        </Card>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card><h2 className="text-[16px] font-semibold sm:text-sm">5 Stok SKU Paling Cepat Habis</h2><p className="mb-5 mt-1 text-[12px] leading-relaxed text-[#99978F] sm:text-[10px]">Jika batang merah lebih pendek dari batang abu-abu, toko akan kehabisan stok sebelum barang baru tiba.</p>
          {stockProjectionLoading ? <p className="py-8 text-center text-xs text-[#99978F]">Memuat proyeksi stok...</p>
            : stockProjectionError ? <p role="alert" className="py-8 text-center text-xs text-red-600">{stockProjectionError.message}</p>
            : stockProjection.length === 0 ? <p className="py-8 text-center text-xs text-[#99978F]">Proyeksi stok belum tersedia.</p>
            : <><div className="space-y-5 sm:space-y-3">{stockProjection.map((item) => {
              const days = Number(item.estimasiHariHabis) || 0;
              const leadTime = stockLeadTimes[item.sku];
              return <div key={item.sku}>
                <strong className="block truncate text-[12px] sm:text-[10px]">{item.nama}</strong>
                <div className="mt-1 flex items-center gap-2"><span className="h-2.5 shrink-0 rounded-full bg-[#E51B52]" style={{ width: `${Math.max(6, Math.min(75, days / maxDays * 75))}%` }}/><span className="shrink-0 text-[10px] font-medium text-[#E51B52]">habis ± {days.toLocaleString('id-ID')} hari lagi</span></div>
                <div className="mt-1 flex items-center gap-2"><span className="h-2.5 shrink-0 rounded-full bg-[#D3D3D3]" style={{ width: `${Math.max(6, Math.min(75, (Number(leadTime) || 0) / maxDays * 75))}%` }}/><span className="text-[10px] text-[#85837C]">{leadTime == null ? 'Lama pengiriman belum diatur' : `${leadTime.toLocaleString('id-ID')} hari setelah dipesan`}</span></div>
              </div>;
            })}</div><div className="mt-5 space-y-1 text-[9px] text-[#85837C]"><p><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#E51B52]"/>Sisa hari stok berdasarkan rata-rata permintaan</p><p><i className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#D3D3D3]"/>Lama barang pesanan datang</p></div></>}
        </Card>
        <Card><h2 className="text-[16px] font-semibold sm:text-sm">Produk Terlaris Bulan Ini</h2><p className="mb-5 mt-1 text-[12px] leading-relaxed text-[#99978F] sm:text-[10px]">5 produk dengan jumlah terjual terbanyak di bulan ini dari semua kanal.</p>
          {summaryLoading ? <p className="py-8 text-center text-xs text-[#99978F]">Memuat produk terlaris...</p>
            : displayedBestSelling.length === 0 ? <p className="py-8 text-center text-xs text-[#99978F]">Belum ada penjualan pada periode ini.</p>
            : <div className="space-y-5 sm:space-y-4">{displayedBestSelling.map((item, index) => <div key={item.sku}>
              <div className="mb-1 text-[12px] sm:text-[10px]"><strong>{item.nama}</strong></div>
              <div className="h-7 overflow-hidden rounded-lg bg-[#F3F3F1] sm:h-6"><div className={`flex h-full max-w-full items-center justify-end rounded-lg px-2 text-[10px] font-semibold sm:text-[9px] ${index === 0 ? 'bg-[#D4F45A] text-[#25251E]' : 'bg-[#191815] text-white'}`} style={{ width: `${Math.min(100, Math.max(18, item.qty / maxSold * 100))}%` }}>{item.qty.toLocaleString('id-ID')} Unit</div></div>
            </div>)}</div>}
        </Card>
      </div>

      <Card>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <h2 className="text-[16px] font-semibold leading-tight sm:text-sm">Prediksi Permintaan Stok 1 Bulan ke Depan</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-[#99978F] sm:text-[10px]">
              Proyeksi kebutuhan stok 1 bulan ke depan dari data historis
              {forecast?.model?.trainSelesai ? ` s/d ${monthLabel(String(forecast.model.trainSelesai).slice(0, 7))}` : ''}
              {forecast?.model ? ` · Model aktif: ${forecast.model.namaModel}${forecast.model.versiModel ? ` (${forecast.model.versiModel})` : ''}` : ''}.
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            {canSyncForecast && (
              <button
                type="button"
                onClick={handleSyncForecast}
                disabled={syncingForecast}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111111] px-3.5 py-2 text-[11px] font-semibold text-white transition hover:bg-[#2A2A26] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F25E] disabled:cursor-not-allowed disabled:opacity-60 sm:rounded-lg sm:text-[10px]"
              >
                <RefreshCw size={12} className={syncingForecast ? 'animate-spin text-[#C6F25E]' : 'text-[#C6F25E]'} />
                <span>{syncingForecast ? 'Menyinkronkan N-HiTS...' : 'Sinkronkan N-HiTS'}</span>
              </button>
            )}
            <label className="flex w-full items-center gap-2 rounded-xl border border-[#ECEBE7] bg-[#FAF9F6] px-3 py-3 text-[12px] text-[#A09E96] sm:w-[240px] sm:rounded-lg sm:py-2 sm:text-[10px]"><Search size={13}/><input value={search} onChange={(e) => { setSearch(e.target.value); setForecastPage(1); }} placeholder="Cari nama produk atau SKU..." className="w-full bg-transparent outline-none placeholder:text-[#A09E96]"/></label>
          </div>
        </div>
        {syncNotice && (
          <p
            role={syncNotice.type === 'error' ? 'alert' : 'status'}
            className={`mt-3 rounded-xl border px-3 py-2 text-[11px] ${
              syncNotice.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-green-200 bg-green-50 text-green-800'
            }`}
          >
            {syncNotice.text}
          </p>
        )}
        {!syncNotice && forecast?.isFallbackPeriod && (
          <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            Data prediksi {monthLabel(forecastMonth)} belum tersedia. Menampilkan prediksi bulanan terakhir ({monthLabel(displayedForecastMonth)}).
            {canSyncForecast ? ' Klik "Sinkronkan N-HiTS" untuk memperbarui prediksi bulan ini.' : ''}
          </p>
        )}
        {forecastLoading ? <p className="py-8 text-center text-xs text-[#99978F]">Memuat prediksi model aktif...</p>
          : forecastError ? <p role="alert" className="py-8 text-center text-xs text-red-600">{forecastError.message}</p>
          : forecastTotal === 0 ? <p className="py-8 text-center text-xs text-[#99978F]">Tidak ada SKU yang cocok.</p>
          : <>
            <div className="mt-5 space-y-3 md:hidden">
              {forecastStocks.map((item) => {
                const prediction = forecastBySku.get(item.sku);
                return <article key={item.sku} className="rounded-2xl bg-[#F8F7F4] p-3.5">
                  <div className="mb-3 min-w-0"><strong className="block truncate text-[12px]">{item.name}</strong><span className="text-[10px] text-[#A09E96]">{item.sku}</span></div>
                  <div className="rounded-xl bg-white px-3 py-2.5"><span className="block text-[9px] font-semibold text-[#AAA89F]">{shortMonthLabel(displayedForecastMonth)}</span><span className="mt-0.5 block text-[12px] font-semibold">{prediction ? `${Math.round(prediction.qtyPrediksi).toLocaleString('id-ID')} ${prediction.satuanStok}` : 'Prediksi belum tersedia'}</span></div>
                </article>;
              })}
            </div>
            <div className="mt-6 hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left">
                <thead><tr className="border-b border-[#F0EFEC] text-[9px] font-medium uppercase tracking-wide text-[#A09E96]">
                  <th className="px-3 py-3">Produk &amp; SKU</th>
                  <th className="px-3 py-3 text-right">Prediksi {monthLabel(displayedForecastMonth)}</th>
                </tr></thead>
                <tbody>{forecastStocks.map((item) => {
                  const prediction = forecastBySku.get(item.sku);
                  return <tr key={item.sku} className="border-b border-[#F4F3F0] last:border-0">
                    <td className="px-3 py-4"><strong className="block text-[10px]">{item.name}</strong><span className="text-[9px] text-[#A09E96]">{item.sku}</span></td>
                    <td className="px-3 py-4 text-right text-[10px] font-semibold">{prediction ? `${Math.round(prediction.qtyPrediksi).toLocaleString('id-ID')} ${prediction.satuanStok}` : '—'}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-col items-center justify-between gap-3 border-t border-[#F0EFEC] pt-4 text-[10px] text-[#99978F] sm:flex-row">
              <span>Menampilkan {(currentForecastPage - 1) * pageSize + 1}–{Math.min(currentForecastPage * pageSize, forecastTotal)} dari {forecastTotal} SKU</span>
              <div className="flex items-center gap-1">
                <button aria-label="Halaman sebelumnya" onClick={() => setForecastPage(Math.max(1, currentForecastPage - 1))} disabled={currentForecastPage === 1} className="grid h-10 w-10 place-items-center rounded-full border border-[#ECEBE7] disabled:opacity-40"><ChevronLeft size={13}/></button>
                <span className="min-w-12 text-center sm:hidden">{currentForecastPage}/{forecastPageCount}</span>
                <span className="hidden items-center gap-1 sm:flex">
                {pageNumbers.map((page, index) => <span key={page} className="flex items-center gap-1">
                  {index > 0 && page - pageNumbers[index - 1] > 1 && <span className="px-1">…</span>}
                  <button onClick={() => setForecastPage(page)} aria-label={`Halaman ${page}`} aria-current={page === currentForecastPage ? 'page' : undefined} className={`grid h-10 w-10 place-items-center rounded-full ${page === currentForecastPage ? 'bg-black text-white' : 'border border-[#ECEBE7] text-[#77756E] hover:bg-[#F8F7F4]'}`}>{page}</button>
                </span>)}
                </span>
                <button aria-label="Halaman berikutnya" onClick={() => setForecastPage(Math.min(forecastPageCount, currentForecastPage + 1))} disabled={currentForecastPage === forecastPageCount} className="grid h-10 w-10 place-items-center rounded-full border border-[#ECEBE7] disabled:opacity-40"><ChevronRight size={13}/></button>
              </div>
            </div>
          </>}
      </Card>
    </div>
  );
}

function Kpi({ title, value, mobileValue, badge, color, type, foot = 'vs. Previous Period', aside }) {
  return (
    <div className="flex min-h-[108px] flex-col justify-between rounded-[22px] border border-[#E9E8E4] bg-white p-4 shadow-[0_4px_16px_rgba(0,0,0,0.035)] sm:min-h-[132px] sm:rounded-2xl sm:p-5 sm:shadow-none">
      <div className="flex items-start justify-between gap-2"><p className="text-[10px] font-bold uppercase tracking-wide leading-4 sm:text-[9px]" style={{ color }}>{title}</p><span className="hidden sm:block">{aside}</span></div>
      <div className="flex flex-wrap items-end gap-x-2 gap-y-1 py-1 sm:justify-between">
        <strong className="break-words text-[clamp(19px,5.7vw,28px)] font-bold leading-tight tracking-tight sm:text-[27px]">{mobileValue && <span className="sm:hidden">{mobileValue}</span>}<span className={mobileValue ? 'hidden sm:inline' : ''}>{value}</span></strong>
        {badge && <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold max-sm:shrink-0 max-sm:px-2 max-sm:text-[10px] ${type === 'danger' ? 'bg-[#FDECEF] text-[#D34255]' : 'bg-[#E8F7EF] text-[#29946A]'}`}>{badge}</span>}
      </div>
      <div><p className="mt-1 text-[10px] leading-4 text-[#AAA89F] sm:text-[9px]">{foot}</p>{aside && <div className="mt-1 text-[10px] font-medium text-[#55534D] sm:hidden">{aside}</div>}</div>
    </div>
  );
}

export default DashboardPage;
