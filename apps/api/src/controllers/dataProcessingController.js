const dataProcessingService = require('../services/dataProcessingService');

const sendDownload = (buffer, res, filename, contentType) => {
  res.status(200);
  res.setHeader('Content-Type', contentType || 'application/octet-stream');
  res.setHeader('Content-Length', buffer.length);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename.replace(/["\\\r\n]/g, '_')}"`
  );
  return res.send(buffer);
};

const createRun = async (req, res, next) => {
  try {
    const data = await dataProcessingService.createRun(req.file, req.user);
    return res.status(201).json({
      status: 'success',
      message:
        data.status === 'needs_review'
          ? 'Data berhasil diproses dan menunggu pemeriksaan.'
          : 'Data berhasil diproses.',
      data,
    });
  } catch (error) {
    if (error.processingRunId) {
      return res.status(error.statusCode || 500).json({
        status: 'fail',
        message: error.message,
        data: { runId: error.processingRunId },
      });
    }
    return next(error);
  }
};

const listRuns = async (req, res, next) => {
  try {
    const data = await dataProcessingService.listRuns(req.query);
    return res.status(200).json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
};

const getRun = async (req, res, next) => {
  try {
    const data = await dataProcessingService.getRun(req.params);
    return res.status(200).json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
};

const downloadArtifacts = async (req, res, next) => {
  try {
    const { buffer, run } = await dataProcessingService.getArtifact(req.params);
    return sendDownload(
      buffer,
      res,
      `data-processing-${run.runId}.zip`,
      'application/zip'
    );
  } catch (error) {
    return next(error);
  }
};

const downloadTable = async (req, res, next) => {
  try {
    const { buffer, run, tableName } =
      await dataProcessingService.getTable(req.params);
    return sendDownload(
      buffer,
      res,
      `${tableName}-${run.runId}.csv`,
      'text/csv; charset=utf-8'
    );
  } catch (error) {
    return next(error);
  }
};

const getTablePreview = async (req, res, next) => {
  try {
    const data = await dataProcessingService.getTablePreview(
      req.params,
      req.query
    );
    return res.status(200).json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
};

const getRejectedRows = async (req, res, next) => {
  try {
    const data = await dataProcessingService.getRejectedRows(
      req.params,
      req.query
    );
    return res.status(200).json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
};

const getChangeLog = async (req, res, next) => {
  try {
    const data = await dataProcessingService.getChangeLog(
      req.params,
      req.query
    );
    return res.status(200).json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
};

const getEvents = async (req, res, next) => {
  try {
    const data = await dataProcessingService.getEvents(req.params);
    return res.status(200).json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
};

const reviewRun = async (req, res, next) => {
  try {
    const data = await dataProcessingService.reviewRun(
      req.params,
      req.body,
      req.user
    );
    return res.status(200).json({
      status: 'success',
      message:
        data.status === 'approved'
          ? 'Processing run disetujui. Data belum dimasukkan ke database operasional.'
          : 'Processing run ditolak dan keputusan review telah dicatat.',
      data,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  createRun,
  listRuns,
  getRun,
  downloadArtifacts,
  downloadTable,
  getTablePreview,
  getRejectedRows,
  getChangeLog,
  getEvents,
  reviewRun,
};
