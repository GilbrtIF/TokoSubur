import { buildMockSalesAnalytics } from '../utils/mockSalesAnalytics';

// TODO: ganti dengan panggilan API (/analytics/sales, /analytics/top-products, /marketplace-metrics) saat Back-End siap.
export const fetchSalesAnalytics = async (periodKey) => buildMockSalesAnalytics(periodKey);
