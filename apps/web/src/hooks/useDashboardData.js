import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchDashboardSummary } from '../services/dashboardService';
import { fetchSalesSeries } from '../services/analyticsService';
import { fetchActiveMonthlyForecasts, fetchStockProjection } from '../services/forecastService';
import { getChannels } from '../services/transactionService';
import { fetchReorderSettings } from '../services/settingsService';
import { fetchStocks } from '../services/inventoryService';
import { formatPeriodLabel } from '../utils/dashboardUtils';
import { monthBounds, shiftMonth } from '../utils/monthPeriod';

// Menjumlahkan omzet per titik waktu menjadi online vs offline
// berdasarkan jenis kanal dari API.
const buildTrend = (series, channels, granularity) => {
  const isOnline = (kanal) => {
    const found = channels.find((channel) => channel.kanal === kanal);

    return found
      ? found.isOnline === true
      : kanal.toLowerCase() !== 'offline';
  };

  return series.map((point) => {
    let online = 0;
    let offline = 0;

    Object.entries(point.perKanal || {}).forEach(([kanal, value]) => {
      if (isOnline(kanal)) {
        online += value.revenue;
      } else {
        offline += value.revenue;
      }
    });

    return {
      name: formatPeriodLabel(point.periode, granularity),
      online,
      offline,
    };
  });
};

export function useDashboardData(selectedMonth, forecastPage = 1, forecastSearch = '') {
  const range = useMemo(() => monthBounds(selectedMonth), [selectedMonth]);
  const previousRange = useMemo(() => monthBounds(shiftMonth(selectedMonth, -1)), [selectedMonth]);

  // Mengambil ringkasan KPI dan daftar Dashboard.
  const summaryQuery = useQuery({
    queryKey: ['dashboard-summary', selectedMonth],
    queryFn: () => fetchDashboardSummary(range),
  });

  // Mengambil data grafik penjualan.
  const trendQuery = useQuery({
    queryKey: [
      'dashboard-summary',
      'trend',
      selectedMonth,
    ],
    queryFn: () =>
      fetchSalesSeries({
        ...range,
        granularity: 'harian',
      }),
  });
  const previousTrendQuery = useQuery({
    queryKey: ['dashboard-summary', 'previous-trend', selectedMonth],
    queryFn: () => fetchSalesSeries({ ...previousRange, granularity: 'harian' }),
  });

  // Mengambil daftar kanal penjualan.
  const channelsQuery = useQuery({
    queryKey: ['channels'],
    queryFn: getChannels,
  });

  // Target prediksi 1 bulan ke depan adalah bulan kalender setelah bulan terpilih
  // (mis. data Oktober -> prediksi November, data November -> prediksi Desember).
  const forecastMonth = shiftMonth(selectedMonth, 1);
  const forecastStocksQuery = useQuery({
    queryKey: ['dashboard-forecast-stocks', forecastPage, forecastSearch],
    queryFn: () => fetchStocks({ search: forecastSearch, limit: 5, offset: (forecastPage - 1) * 5 }),
    placeholderData: keepPreviousData,
  });
  const forecastSkus = forecastStocksQuery.data?.data.map((product) => product.sku) ?? [];
  const forecastQuery = useQuery({
    queryKey: ['forecast-monthly-active', forecastMonth, forecastSkus],
    queryFn: () => fetchActiveMonthlyForecasts({ skus: forecastSkus, month: forecastMonth }),
    enabled: forecastSkus.length > 0,
    retry: false,
  });
  const stockProjectionQuery = useQuery({
    queryKey: ['dashboard-stock-projection'],
    queryFn: fetchStockProjection,
    retry: false,
  });
  const reorderSettingsQuery = useQuery({
    queryKey: ['dashboard-reorder-settings'],
    queryFn: () => fetchReorderSettings({ limit: 200 }),
    enabled: Boolean(stockProjectionQuery.data?.length),
  });

  // Mengolah data grafik menjadi kategori online dan offline.
  const trend = useMemo(
    () =>
      trendQuery.data
        ? buildTrend(
            trendQuery.data.series,
            channelsQuery.data ?? [],
            'harian',
          )
        : [],
    [
      trendQuery.data,
      channelsQuery.data,
    ],
  );
  const previousTrend = useMemo(
    () => previousTrendQuery.data
      ? buildTrend(previousTrendQuery.data.series, channelsQuery.data ?? [], 'harian')
      : [],
    [previousTrendQuery.data, channelsQuery.data],
  );

  return {
    period: range,

    // Ringkasan Dashboard.
    summary: summaryQuery.data,
    summaryLoading: summaryQuery.isLoading,
    summaryError: summaryQuery.error,
    previousChannels: previousTrendQuery.data?.perKanal ?? [],
    previousChannelsLoading: previousTrendQuery.isLoading,
    previousChannelsError: previousTrendQuery.error,

    // Grafik penjualan.
    trend,
    previousTrend,
    trendLoading:
      trendQuery.isLoading || channelsQuery.isLoading,
    trendError: trendQuery.error,

    // Jumlah prediksi harian model aktif dalam satu bulan kalender WIB.
    forecast: forecastQuery.data ?? null,
    forecastStocks: forecastStocksQuery.data?.data ?? [],
    forecastTotal: forecastStocksQuery.data?.meta.total ?? 0,
    forecastMonth,
    forecastLoading: forecastStocksQuery.isLoading || (forecastSkus.length > 0 && forecastQuery.isLoading),
    forecastError: forecastStocksQuery.error || forecastQuery.error,
    stockProjection: stockProjectionQuery.data ?? [],
    stockLeadTimes: Object.fromEntries((reorderSettingsQuery.data?.data ?? []).map((item) => [item.sku, item.leadTimeHari == null ? null : Number(item.leadTimeHari)])),
    stockProjectionLoading: stockProjectionQuery.isLoading,
    stockProjectionError: stockProjectionQuery.error,
  };
}
