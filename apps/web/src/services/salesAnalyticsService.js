import api from './api';
import { extractError } from '../utils/apiError';
import { channelColor } from '../utils/dashboardUtils';

const percent = (value, total) => total > 0 ? value / total * 100 : 0;
const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '');
const shortLabel = (iso) => new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`));

export const fetchSalesAnalytics = async ({ from, to }) => {
  try {
    const [salesResponse, productsResponse, metricsResponse] = await Promise.all([
      api.get('/analytics/sales', { params: { from, to, granularity: 'bulanan' } }),
      api.get('/analytics/top-products', { params: { from, to, limit: 50, sortBy: 'revenue' } }),
      api.get('/marketplace-metrics/analytics', { params: { from, to } }),
    ]);
    const sales = salesResponse.data?.data;
    const products = productsResponse.data?.data;
    if (salesResponse.data?.status !== 'success' || !sales?.ringkasan || !Array.isArray(sales.series)
      || productsResponse.data?.status !== 'success' || !Array.isArray(products?.items)
      || metricsResponse.data?.status !== 'success' || !metricsResponse.data?.data?.marketplace || !metricsResponse.data?.data?.lowConversion) {
      throw new Error('Format data Sales Analytics tidak sesuai.');
    }
    const channelRows = sales.perKanal ?? [];
    const totalChannelUnits = channelRows.reduce((sum, row) => sum + Number(row.qty || 0), 0);
    const channels = channelRows.map((row, index) => ({
      key: slug(row.kanal), name: row.kanal, shortName: row.kanal,
      color: channelColor(row.kanal, index), revenueJuta: Number(row.revenue) / 1e6,
      units: Number(row.qty), revenuePct: Number(row.persentaseRevenue), unitsPct: percent(Number(row.qty), totalChannelUnits),
    }));
    const points = sales.series.map((row) => {
      const point = { label: shortLabel(row.periode) };
      channels.forEach((channel) => {
        const entry = Object.entries(row.perKanal ?? {}).find(([name]) => slug(name) === channel.key)?.[1];
        point[channel.key] = Number(entry?.revenue ?? 0);
        point[`${channel.key}Unit`] = Number(entry?.qty ?? 0);
      });
      return point;
    });
    const categoryTotal = (sales.perKategori ?? []).reduce((sum, row) => sum + Number(row.revenue), 0);
    const categories = (sales.perKategori ?? []).map((row, index) => ({
      name: row.kategori, color: channelColor(row.kategori, index), revenueJuta: Number(row.revenue) / 1e6,
      pct: percent(Number(row.revenue), categoryTotal),
    }));
    const ranking = products.items.map((row, index) => ({
      rank: index + 1, name: row.nama, sku: row.sku, category: row.kategori,
      units: Number(row.qty), revenue: Number(row.revenue), contribution: percent(Number(row.revenue), Number(sales.ringkasan.revenue)), shift: 0,
    }));
    return {
      period: { from, to }, kpi: sales.ringkasan,
      trend: { points, markers: [], totalOmzetJuta: Number(sales.ringkasan.revenue) / 1e6,
        totalUnit: Number(sales.ringkasan.qty), growthOmzet: sales.ringkasan.growthRevenuePercent ?? 0,
        growthUnit: sales.ringkasan.growthQtyPercent ?? 0 },
      channels, categories, ranking,
      marketplace: metricsResponse.data.data.marketplace,
      lowConversion: metricsResponse.data.data.lowConversion,
    };
  } catch (error) {
    throw new Error(extractError(error, 'Gagal memuat Sales Analytics.'), { cause: error });
  }
};
