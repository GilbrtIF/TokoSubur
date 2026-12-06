const express = require('express');
const dataProcessingController = require('../controllers/dataProcessingController');
const { requireRole } = require('../middleware/authMiddleware');
const {
  uploadDataProcessingArchive,
} = require('../middleware/dataProcessingUploadMiddleware');

const router = express.Router();

// Metadata dan artefak berisi data transaksi/finansial; batasi seluruh akses.
router.use(requireRole('admin', 'owner'));

// Daftar run harus diletakkan sebelum route parameter :runId.
router.get('/runs', dataProcessingController.listRuns);

router.post(
  '/runs',
  uploadDataProcessingArchive,
  dataProcessingController.createRun
);

router.get('/runs/:runId', dataProcessingController.getRun);
router.get('/runs/:runId/events', dataProcessingController.getEvents);
router.post('/runs/:runId/review', dataProcessingController.reviewRun);
router.get('/runs/:runId/rejected-rows', dataProcessingController.getRejectedRows);
router.get('/runs/:runId/change-log', dataProcessingController.getChangeLog);
router.get(
  '/runs/:runId/tables/:tableName/preview',
  dataProcessingController.getTablePreview
);
router.get(
  '/runs/:runId/artifacts',
  dataProcessingController.downloadArtifacts
);
router.get(
  '/runs/:runId/tables/:tableName',
  dataProcessingController.downloadTable
);

module.exports = router;
