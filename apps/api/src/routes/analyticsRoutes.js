const express = require('express');
const analyticsController = require('../controllers/analyticsController');
const { authGuard } = require('../middleware/authMiddleware');
const { uploadSingleFile } = require('../middleware/uploadMiddleware');

const router = express.Router();

router.get(
  '/dashboard/summary',
  authGuard,
  analyticsController.getDashboardSummary
);
router.get(
  '/analytics/sales',
  authGuard,
  analyticsController.getSalesAnalytics
);
router.get(
  '/analytics/profit/channels',
  authGuard,
  analyticsController.getChannelProfitAnalytics
);
router.get(
  '/analytics/profit/categories',
  authGuard,
  analyticsController.getCategoryProfitAnalytics
);
router.get(
  '/analytics/top-products',
  authGuard,
  analyticsController.getTopProducts
);
router.get('/analytics/export', authGuard, analyticsController.exportSales);
router.get(
  '/marketplace-metrics',
  authGuard,
  analyticsController.getMarketplaceMetrics
);
router.get('/marketplace-metrics/analytics', authGuard, analyticsController.getMarketplaceAnalytics);
router.post('/marketplace-metrics/import/preview', authGuard, uploadSingleFile, analyticsController.previewMarketplaceImport);
router.post('/marketplace-metrics/import/commit', authGuard, uploadSingleFile, analyticsController.commitMarketplaceImport);

module.exports = router;
