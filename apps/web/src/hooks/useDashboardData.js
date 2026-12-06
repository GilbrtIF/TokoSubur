import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchDashboardSummary } from '../services/dashboardService';
import { fetchSalesSeries } from '../services/analyticsService';
import { fetchDemandChanges } from '../services/forecastService';
import { getChannels } from '../services/transactionService';
import { formatPeriodLabel, PERIODS, shiftDate } from '../utils/dashboardUtils';

// Menjumlahkan omzet per titik waktu menjadi online vs offline berdasarkan jenis kanal dari API.
const buildTrend = (series, channels, granularity) => {
  const isOnline = (kanal) => {
    const found = channels.find((c) => c.kanal === kanal);
    return found ? found.isOnline === true : kanal.toLowerCase() !== 'offline';
  };

  return series.map((point) => {
    let online = 0;
    let offline = 0;
    Object.entries(point.perKanal || {}).forEach(([kanal, value]) => {
      if (isOnline(kanal)) online += value.revenue;
      else offline += value.revenue;
    });
    return { name: formatPeriodLabel(point.periode, granularity), online, offline };
  });
};

export function useDashboardData(periodKey) {
  const period = PERIODS.find((p) => p.key === periodKey) ?? PERIODS[1];

  // Tanpa from/to, Back-End memakai 30 hari terakhir sampai tanggal penjualan terakhir.
  // Tanggal akhir itu dipakai sebagai jangkar untuk semua preset periode.
  const anchorQuery = useQuery({
    queryKey: ['dashboard-summary', 'anchor'],
    queryFn: () => fetchDashboardSummary(),
  });
  const anchor = anchorQuery.data?.periode?.to ?? null;

  const range = useMemo(
    () => (anchor ? { from: shiftDate(anchor, -(period.days - 1)), to: anchor } : null),
    [anchor, period.days],
  );
  const trendRange = useMemo(
    () => (anchor ? { from: shiftDate(anchor, -(period.trendDays - 1)), to: anchor } : null),
    [anchor, period.trendDays],
  );

  const summaryQuery = useQuery({
    queryKey: ['dashboard-summary', range],
    queryFn: () => fetchDashboardSummary(range),
    enabled: Boolean(range),
    // Preset Month sama dengan data jangkar, jadi tidak perlu menunggu request kedua.
    placeholderData: (previous) =>
      previous ?? (period.key === 'Month' ? anchorQuery.data : undefined),
  });

  const trendQuery = useQuery({
    queryKey: ['dashboard-summary', 'trend', trendRange, period.granularity],
    queryFn: () => fetchSalesSeries({ ...trendRange, granularity: period.granularity }),
    enabled: Boolean(trendRange),
    placeholderData: keepPreviousData,
  });

  const channelsQuery = useQuery({ queryKey: ['channels'], queryFn: getChannels });

  // Tidak di-retry: belum adanya model aktif bukan error sementara.
  const demandQuery = useQuery({
    queryKey: ['forecast-demand-changes'],
    queryFn: () => fetchDemandChanges({ limit: 5 }),
    retry: false,
  });

  const trend = useMemo(
    () =>
      trendQuery.data
        ? buildTrend(trendQuery.data.series, channelsQuery.data ?? [], period.granularity)
        : [],
    [trendQuery.data, channelsQuery.data, period.granularity],
  );

  return {
    period,
    summary: summaryQuery.data,
    summaryLoading: anchorQuery.isLoading || summaryQuery.isLoading,
    summaryError: anchorQuery.error || summaryQuery.error,
    trend,
    trendLoading: trendQuery.isLoading || channelsQuery.isLoading,
    trendError: trendQuery.error,
    demand: demandQuery.data ?? [],
    demandLoading: demandQuery.isLoading,
    demandError: demandQuery.error,
  };
}
