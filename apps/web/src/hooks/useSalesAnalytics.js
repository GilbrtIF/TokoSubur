import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchSalesAnalytics } from '../services/salesAnalyticsService';

export function useSalesAnalytics(periodKey) {
  return useQuery({
    queryKey: ['sales-analytics', periodKey],
    queryFn: () => fetchSalesAnalytics(periodKey),
    placeholderData: keepPreviousData,
  });
}