import { useQuery } from '@tanstack/react-query';
import { fetchSalesAnalytics } from '../services/salesAnalyticsService';

export function useSalesAnalytics(range) {
  return useQuery({
    queryKey: ['sales-analytics', range.from, range.to],
    queryFn: () => fetchSalesAnalytics(range),
  });
}
