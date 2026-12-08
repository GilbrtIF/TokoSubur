import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { syncActiveForecasts } from '../services/forecastService';
import {
  CalendarDays, Download, Search,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { useAuth } from '../hooks/useAuth';
import { useDashboardData } from '../hooks/useDashboardData';
import { downloadSalesExport } from '../services/analyticsService';
import { PERIODS, DEFAULT_PERIOD_KEY, formatCompactRupiah, formatGrowthBadge, growthBadgeType } from '../utils/dashboardUtils';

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
  return <section className={`rounded-2xl border border-[#E9E8E4] bg-white p-5 sm:p-6 ${className}`}>{children}</section>;
}

function DashboardPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const syncModel = async () => {
    setSyncing(true); setSyncMessage('');
    try {
      await syncActiveForecasts();
      await queryClient.invalidateQueries();
      setSyncMessage('Prediksi model ML Service berhasil disinkronkan.');
    } catch (error) { setSyncMessage(error.message); }
    finally { setSyncing(false); }
  };
  const [periodKey, setPeriodKey] = useState(DEFAULT_PERIOD_KEY);
  const [activeChannel, setActiveChannel] = useState('Tokopedia');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const { summary, summaryLoading, summaryError, trend, trendLoading, forecast, forecastMonth, forecastLoading, forecastError, stockProjection, stockProjectionLoading, stockProjectionError } = useDashboardData(periodKey);
  const cards = summary?.cards;
  const trendData = useMemo(() => trend?.length ? trend.map((point, i) => ({
    day: String(i + 1), current: point.online + point.offline,

  })) : [], [trend]);
  const displayedChannels = summary?.charts?.penjualanPerKanal?.length
    ? summary.charts.penjualanPerKanal.map((item, index) => ({
      name: item.kanal,
      amount: money(item.revenue),
      growth: `${((Number(item.revenue) / (Number(cards?.omzet?.value) || 1)) * 100).toFixed(1)}% omzet`,
      color: index === 0 ? '#84CC16' : '#111111',
    }))
    : [];
  const displayedBestSelling = [...(summary?.lists?.produkTerlaris ?? [])]
    .sort((a, b) => b.qty - a.qty).slice(0, 5);
  const maxSold = Math.max(1, ...displayedBestSelling.map((item) => item.qty));
  const maxDays = Math.max(1, ...stockProjection.map((item) => Number(item.estimasiHariHabis) || 0));
  const stocks = summary?.charts?.kondisiStok?.length
    ? fallbackStocks.map((item) => ({ ...item, count: summary.charts.kondisiStok.find((row) => row.status === item.name.toLowerCase().replace(' ', '_'))?.jumlah ?? item.count }))
    : fallbackStocks;
  const stockTotal = stocks.reduce((sum, item) => sum + item.count, 0);
  const filteredForecast = (forecast?.items ?? []).filter((item) => `${item.nama} ${item.sku}`.toLowerCase().includes(search.toLowerCase()));
  const forecastLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${forecastMonth}-01T00:00:00Z`));
  const displayName = user?.name?.split(' ')[0] || 'Fauzi';

  const handleExport = async () => {
    if (!summary?.periode) { setExportError('Data periode belum tersedia untuk diekspor.'); return; }
    setExportError(''); setExporting(true);
    try { await downloadSalesExport({ from: summary.periode.from, to: summary.periode.to }); }
    catch (error) { setExportError(error.message); }
    finally { setExporting(false); }
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] pb-10 text-[#171717]">
      <div className="mb-6 -mx-4 -mt-4 border-b border-[#EBEAE6] px-6 py-4 text-xs text-[#888780] md:-mx-8 md:-mt-8 md:px-8">
        Workspace <span className="px-2 text-[#C2C0B9]">/</span> <span className="font-medium text-[#292821]">Dashboard</span>
      </div>
      <div className="mb-6 flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[#9B9991]">{todayLabel()}</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-[30px]">Welcome Back , {displayName}</h1>
          <p className="mt-1 text-xs text-[#89877F]">Pantau kondisi persediaan toko hari ini dan pastikan setiap kebutuhan stok tetap terpenuhi.</p>
          <p className="mt-1 text-[10px] text-[#C34242]">Penjualan berdasarkan transaksi tercatat. Prediksi kebutuhan menggunakan hasil model ML Service yang telah disinkronkan.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 rounded-full border border-[#E7E6E1] bg-white px-3 py-2 text-xs text-[#55534D]">
            <CalendarDays size={14} className="text-[#8A887F]" />
            <select value={periodKey} onChange={(event) => setPeriodKey(event.target.value)} className="max-w-36 appearance-none bg-transparent pr-2 outline-none">
              {PERIODS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
            <span className="text-[#8A887F]">⌄</span>
          </label>
          <button onClick={handleExport} disabled={exporting} className="flex items-center gap-2 rounded-full bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white hover:bg-black/80 disabled:opacity-60">
            <Download size={13} className="text-[#B5E63D]" /> {exporting ? 'Mengunduh...' : 'Export'}
          </button>
          {exportError && <span role="alert" className="w-full text-right text-[10px] text-red-600">{exportError}</span>}
        </div>
      </div>

      {user?.role === 'admin' && <div className="mb-4 flex items-center gap-3">
        <button disabled={syncing} onClick={syncModel} className="rounded-full bg-black px-4 py-2 text-xs text-white disabled:opacity-50">{syncing ? 'Menjalankan model...' : 'Sinkronkan Prediksi ML'}</button>
        <span role="status" className="text-xs">{syncMessage}</span>
      </div>}

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi title="OMZET BULAN INI" value={cards ? money(cards.omzet.value) : '-'} badge={cards ? formatGrowthBadge(cards.omzet.growthPercent) : null} color="#3F75D6" type={cards ? growthBadgeType(cards.omzet.growthPercent) : 'success'} />
        <Kpi title="UNIT TERJUAL" value={cards ? cards.qtyTerjual.value.toLocaleString('id-ID') : '-'} badge={cards ? formatGrowthBadge(cards.qtyTerjual.growthPercent) : null} color="#43836D" type="success" />
        <Kpi title="TOTAL TRANSAKSI" value={cards ? cards.jumlahTransaksi.value.toLocaleString('id-ID') : '-'} badge={cards ? formatGrowthBadge(cards.jumlahTransaksi.growthPercent) : null} color="#4093A3" type="danger" />
        <Kpi title="SKU KRITIS" value={cards ? cards.skuKritis.value.toLocaleString('id-ID') : '-'} color="#A34BD1" foot="Perlu Tindakan Segera" />
      </div>
      {summaryError && <div className="mb-4 text-[10px] text-[#9B9991]">Ringkasan API belum tersedia. Silakan coba lagi.</div>}

      <div className="mb-5 grid grid-cols-1 gap-3 xl:grid-cols-[1.85fr_1fr]">
        <Card>
          <h2 className="text-sm font-semibold">Laju Perkembangan Omzet Bulan Ini</h2>
          <p className="mt-1 text-[10px] leading-relaxed text-[#99978F]">Omzet aktual pada setiap titik waktu dalam periode terpilih.</p>
          <div className="mt-5 flex gap-4 text-[10px] text-[#77756E]"><span className="flex items-center gap-1.5"><i className="h-[2px] w-3 bg-[#20201D]" />Bulan Ini</span></div>
          <div className="mt-2 h-[215px] w-full">
            {trendLoading && !trend?.length ? <div className="grid h-full place-items-center text-xs text-[#A6A49D]">Memuat tren penjualan...</div> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={trendData} margin={{ top: 10, right: 0, left: -18, bottom: 0 }}>
              <defs><linearGradient id="dashboardFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#C7EF59" stopOpacity={0.55}/><stop offset="100%" stopColor="#C7EF59" stopOpacity={0.03}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="#F0EFEB"/><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 9, fill: '#AAA89F' }} interval={4}/><YAxis axisLine={false} tickLine={false} tick={{ fontSize: 9, fill: '#AAA89F' }} tickFormatter={(v) => `${Math.round(v / 1000)}K`} domain={['dataMin - 30000', 'dataMax + 30000']}/>
              <Tooltip formatter={(value) => money(value)} labelFormatter={(label) => `Tanggal ${label}`}/><Area type="monotone" dataKey="current" name="Bulan Ini" stroke="#20201D" strokeWidth={2} fill="url(#dashboardFill)"/>
            </AreaChart></ResponsiveContainer>}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">{displayedChannels.slice(0, 4).map((channel) => <button key={channel.name} onClick={() => setActiveChannel(channel.name)} className={`rounded-xl border p-2.5 text-left transition ${activeChannel === channel.name ? 'border-[#141411] bg-[#111111] text-white' : 'border-[#F1F0EC] bg-[#FAF9F6] text-[#282721]'}`}><span className="mb-1 flex items-center gap-1.5 text-[10px] text-current"><i className="h-1.5 w-1.5 rounded-full" style={{ background: channel.color }}/>{channel.name}</span><span className="flex items-center justify-between text-xs font-semibold">{channel.amount}<small className={activeChannel === channel.name ? 'text-[#C9EE58]' : 'text-[#30966D]'}>{channel.growth}</small></span><span className="mt-1.5 block h-1 rounded-full bg-black/10"><i className="block h-full w-2/3 rounded-full bg-[#C9EA57]"/></span></button>)}</div>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold">Kondisi Stok Terkini</h2>
          <p className="mt-1 text-[10px] leading-relaxed text-[#99978F]">Paket rakitan dan extra kardus + bubblewrap tidak dihitung karena stoknya tidak dicatat per unit.</p>
          <div className="relative mx-auto my-2 h-[190px] max-w-[260px]">
            <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={stocks} dataKey="count" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={70} paddingAngle={2} stroke="white" strokeWidth={2}>{stocks.map((s) => <Cell key={s.name} fill={s.color}/>)}</Pie><Tooltip formatter={(v) => `${v} SKU`}/></PieChart></ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xl font-semibold">{stockTotal ? Math.round((stocks[0].count / stockTotal) * 100) : 0}%</div>
          </div>
          <div className="space-y-1.5">{stocks.map((s) => <div key={s.name} className="flex items-center justify-between rounded-lg bg-[#FAF9F6] px-2.5 py-2"><div className="flex min-w-0 items-start gap-2"><i className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }}/><div><p className="text-[10px] font-semibold">{s.name}</p><p className="text-[8px] text-[#A09E96]">{s.note}</p></div></div><span className="text-[10px] text-[#69675F]">{s.count} SKU</span></div>)}</div>
        </Card>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card><h2 className="text-sm font-semibold">Stok Paling Cepat Habis</h2><p className="mb-5 mt-1 text-[10px] text-[#99978F]">Produk dengan stok positif yang paling cepat habis menurut proyeksi model aktif.</p>
          {stockProjectionLoading ? <p className="py-8 text-center text-xs text-[#99978F]">Memuat proyeksi stok...</p>
            : stockProjectionError ? <p role="alert" className="py-8 text-center text-xs text-red-600">{stockProjectionError.message}</p>
            : stockProjection.length === 0 ? <p className="py-8 text-center text-xs text-[#99978F]">Proyeksi stok belum tersedia.</p>
            : <div className="space-y-3">{stockProjection.map((item) => <div key={item.sku}>
              <div className="mb-1 flex items-center justify-between gap-2 text-[10px]"><strong className="truncate">{item.nama}</strong><span className="shrink-0 font-medium text-[#D62950]">{item.estimasiHariHabis == null ? 'Belum terhitung' : `${Number(item.estimasiHariHabis).toLocaleString('id-ID')} hari lagi`}</span></div>
              <div className="h-2.5 overflow-hidden rounded-full bg-[#ECEBE8]"><div className="h-full rounded-full bg-[#D91F4D]" style={{ width: `${Math.min(100, Math.max(0, (Number(item.estimasiHariHabis) || 0) / maxDays * 100))}%` }}/></div>
              <p className="mt-1 text-[9px] text-[#85837C]">Stok saat ini: {item.stokSaatIni.toLocaleString('id-ID')} {item.satuanStok}</p>
            </div>)}</div>}
        </Card>
        <Card><h2 className="text-sm font-semibold">Produk Terlaris Bulan Ini</h2><p className="mb-5 mt-1 text-[10px] text-[#99978F]">5 produk dengan unit terjual terbanyak pada periode terpilih.</p>
          {summaryLoading ? <p className="py-8 text-center text-xs text-[#99978F]">Memuat produk terlaris...</p>
            : displayedBestSelling.length === 0 ? <p className="py-8 text-center text-xs text-[#99978F]">Belum ada penjualan pada periode ini.</p>
            : <div className="space-y-4">{displayedBestSelling.map((item, index) => <div key={item.sku}>
              <div className="mb-1 text-[10px]"><strong>{item.nama}</strong></div>
              <div className="h-6 overflow-hidden rounded-lg bg-[#F3F3F1]"><div className={`flex h-full max-w-full items-center justify-end rounded-lg px-2 text-[9px] font-semibold ${index === 0 ? 'bg-[#D4F45A] text-[#25251E]' : 'bg-[#191815] text-white'}`} style={{ width: `${Math.min(100, Math.max(18, item.qty / maxSold * 100))}%` }}>{item.qty.toLocaleString('id-ID')} Unit</div></div>
            </div>)}</div>}
        </Card>
      </div>

      <Card>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div><h2 className="text-sm font-semibold">Prediksi Kebutuhan Produk 1 Bulan</h2><p className="mt-1 text-[10px] text-[#99978F]">{forecast?.model ? `${forecast.model.namaModel} ${forecast.model.versiModel || ''}` : 'Forecast model aktif'} · {forecastLabel} ({forecast?.from ?? `${forecastMonth}-01`} s/d {forecast?.to ?? 'akhir bulan'}). Kuantitas merupakan jumlah prediksi harian.</p></div>
          <label className="flex w-full items-center gap-2 rounded-lg border border-[#ECEBE7] bg-[#FAF9F6] px-3 py-2 text-[10px] text-[#A09E96] sm:max-w-[250px]"><Search size={13}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama produk atau SKU..." className="w-full bg-transparent outline-none placeholder:text-[#A09E96]"/></label>
        </div>
        {summaryLoading || forecastLoading ? <p className="py-8 text-center text-xs text-[#99978F]">Memuat prediksi model aktif...</p>
          : forecastError ? <p role="alert" className="py-8 text-center text-xs text-red-600">{forecastError.message}</p>
          : summaryError ? <p role="alert" className="py-8 text-center text-xs text-red-600">Ringkasan produk belum tersedia: {summaryError.message}</p>
          : !forecast?.model ? <p className="py-8 text-center text-xs text-[#99978F]">Belum ada model forecast aktif.</p>
          : filteredForecast.length === 0 ? <p className="py-8 text-center text-xs text-[#99978F]">Tidak ada prediksi satu bulan yang lengkap untuk produk ini.</p>
          : <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[600px] border-collapse text-left"><thead><tr className="border-b border-[#F0EFEC] text-[9px] font-medium uppercase tracking-wide text-[#A09E96]"><th className="px-3 py-3">Produk &amp; SKU</th><th className="px-3 py-3 text-right">Prediksi {forecastLabel}</th><th className="px-3 py-3 text-right">Kisaran dengan buffer operasional</th></tr></thead><tbody>{filteredForecast.map((item) => <tr key={item.sku} className="border-b border-[#F4F3F0] last:border-0"><td className="px-3 py-3"><strong className="block text-[10px]">{item.nama}</strong><span className="text-[9px] text-[#A09E96]">{item.sku}</span></td><td className="px-3 py-3 text-right text-[10px] font-semibold">{Math.round(item.qtyPrediksi).toLocaleString('id-ID')} {item.satuanStok}</td><td className="px-3 py-3 text-right text-[10px]">{item.qtyBawah == null ? '—' : `${Math.round(item.qtyBawah).toLocaleString('id-ID')}–${Math.round(item.qtyAtas).toLocaleString('id-ID')} ${item.satuanStok}`}</td></tr>)}</tbody></table></div>}
      </Card>
    </div>
  );
}

function Kpi({ title, value, badge, color, type, foot = 'vs. Previous Period' }) {
  return (
    <div className="flex min-h-[100px] flex-col justify-between rounded-2xl border border-[#E9E8E4] bg-white p-4 max-sm:min-w-0 max-sm:min-h-[128px] max-sm:rounded-[22px] max-sm:p-3.5 max-sm:shadow-[0_1px_3px_rgba(0,0,0,0.025)]">
      <p className="text-[9px] font-bold uppercase tracking-wide max-sm:text-[10px] max-sm:leading-4" style={{ color }}>{title}</p>
      <div className="flex items-end justify-between max-sm:flex-wrap max-sm:justify-start max-sm:gap-x-2 max-sm:gap-y-1 max-sm:py-1">
        <strong className="text-xl font-bold tracking-tight max-sm:break-words max-sm:text-[clamp(18px,4.8vw,28px)] max-sm:leading-tight">{value}</strong>
        {badge && <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold max-sm:shrink-0 max-sm:px-2 max-sm:text-[10px] ${type === 'danger' ? 'bg-[#FDECEF] text-[#D34255]' : 'bg-[#E8F7EF] text-[#29946A]'}`}>{badge}</span>}
      </div>
      <p className="mt-1 text-[9px] text-[#AAA89F] max-sm:text-[11px] max-sm:leading-4">{foot}</p>
    </div>
  );
}

export default DashboardPage;
