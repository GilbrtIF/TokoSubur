const crypto = require('node:crypto');
const fsPromises = require('node:fs/promises');
const path = require('node:path');
const { createReadStream } = require('node:fs');
const { Readable } = require('node:stream');
const csvParser = require('csv-parser');
const dataProcessingClient = require('../integrations/dataProcessingClient');
const artifactStorageClient = require('../integrations/dataProcessingStorageClient');
const runRepository = require('../repositories/dataProcessingRunRepository');
const logger = require('../utils/dataProcessingLogger');
const {
  ClientError,
  NotFoundError,
  ServiceUnavailableError,
} = require('../exceptions');
const {
  validateRunId,
  validateTableName,
  validateListQuery,
  validatePreviewQuery,
  validateReviewBody,
} = require('../validators/dataProcessingValidator');

const SUPPORTED_SERVICE_STATUSES = new Set(['needs_review', 'completed']);
const MAX_FAILURE_MESSAGE_LENGTH = 2000;
const TABLE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_PREVIEW_SCAN_BYTES = 314572800;

const valueOrZero = (value) =>
  value === null || value === undefined ? 0 : value;

const normalizeTableManifest = (manifest) => {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new ServiceUnavailableError(
      'Manifest tabel dari Data Processing tidak valid',
      502
    );
  }

  return Object.fromEntries(
    Object.entries(manifest).map(([tableName, metadata]) => {
      if (
        !TABLE_NAME_PATTERN.test(tableName) ||
        !metadata ||
        !Number.isInteger(Number(metadata.rows)) ||
        Number(metadata.rows) < 0 ||
        !Array.isArray(metadata.columns) ||
        !metadata.columns.every((column) => typeof column === 'string')
      ) {
        throw new ServiceUnavailableError(
          `Metadata tabel ${tableName} dari Data Processing tidak valid`,
          502
        );
      }

      return [tableName, { rows: Number(metadata.rows), columns: metadata.columns }];
    })
  );
};

const calculateSha256 = (filePath) =>
  new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const source = createReadStream(filePath);

    source.on('data', (chunk) => hash.update(chunk));
    source.on('error', reject);
    source.on('end', () => resolve(hash.digest('hex')));
  });

const safeOriginalFilename = (filename) => {
  const normalized = String(filename || 'source_bundle.zip').replace(/\\/g, '/');
  return path.basename(normalized).slice(0, 255) || 'source_bundle.zip';
};

const responseToBuffer = async (response, label) => {
  if (!response || !response.ok || !response.body) {
    throw new ServiceUnavailableError(
      `Data Processing tidak menyediakan ${label}.`,
      502
    );
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_PREVIEW_SCAN_BYTES) {
    throw new ServiceUnavailableError(
      `Ukuran ${label} melebihi batas pemrosesan artefak.`,
      502
    );
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_PREVIEW_SCAN_BYTES) {
    throw new ServiceUnavailableError(
      `Ukuran ${label} melebihi batas pemrosesan artefak.`,
      502
    );
  }

  return buffer;
};

const persistRunArtifacts = async ({ runId, serviceRunId, tableManifest }) => {
  const storagePrefix = artifactStorageClient.createRunPrefix(runId);
  const uploadedObjects = [];

  try {
    const archiveResponse = await dataProcessingClient.downloadArchive(serviceRunId);
    const archiveBuffer = await responseToBuffer(
      archiveResponse,
      'arsip hasil processing'
    );

    await artifactStorageClient.uploadObject(
      storagePrefix,
      'processing_artifacts.zip',
      archiveBuffer,
      'application/zip'
    );
    uploadedObjects.push('processing_artifacts.zip');

    const tableNames = Object.keys(tableManifest);
    await tableNames.reduce(
      (previousUpload, tableName) => previousUpload.then(async () => {
        const response = await dataProcessingClient.downloadTable(
          serviceRunId,
          tableName
        );
        const buffer = await responseToBuffer(response, `tabel ${tableName}`);
        const objectName = `tables/${tableName}.csv`;

        await artifactStorageClient.uploadObject(
          storagePrefix,
          objectName,
          buffer,
          'text/csv; charset=utf-8'
        );
        uploadedObjects.push(objectName);
      }),
      Promise.resolve()
    );

    return storagePrefix;
  } catch (error) {
    await artifactStorageClient
      .removeObjects(storagePrefix, uploadedObjects)
      .catch((cleanupError) => {
        logger.warn('Gagal membersihkan artefak parsial setelah storage gagal', {
          runId,
          message: cleanupError.message,
        });
      });
    throw new ServiceUnavailableError(
      `Processing berhasil, tetapi artefak gagal disimpan secara persisten: ${error.message}`,
      502
    );
  }
};

const toPublicRun = (row) => {
  if (!row) {
    return null;
  }

  const tables = Object.fromEntries(
    Object.entries(row.table_manifest || {}).map(([tableName, metadata]) => [
      tableName,
      {
        ...metadata,
        downloadUrl: `/api/data-processing/runs/${row.run_id}/tables/${tableName}`,
        previewUrl: `/api/data-processing/runs/${row.run_id}/tables/${tableName}/preview`,
      },
    ])
  );

  return {
    runId: row.run_id,
    status: row.status,
    sourceFilename: row.source_filename,
    sourceSizeBytes: Number(row.source_size_bytes),
    requestedBy: row.requested_by_username,
    summary: row.summary || {},
    tables,
    artifacts: {
      archive: `/api/data-processing/runs/${row.run_id}/artifacts`,
    },
    expiresAt: row.service_expires_at,
    artifactsPersisted: Boolean(row.artifact_storage_key),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    processingFinishedAt: row.processing_finished_at,
    review: {
      decision: row.review_decision,
      note: row.review_note,
      reviewedBy: row.reviewed_by_username,
      reviewedAt: row.reviewed_at,
    },
    failure: row.failure_code
      ? { code: row.failure_code, message: row.failure_message }
      : null,
  };
};

const findRun = async (runId) => {
  await runRepository.markExpiredIfNeeded(runId);
  const row = await runRepository.findById(runId);

  if (!row) {
    throw new NotFoundError('Processing run tidak ditemukan');
  }

  return row;
};

const ensureRunCanBeDownloaded = async (runId) => {
  const row = await findRun(runId);

  if (row.status === 'expired') {
    throw new ClientError('Artefak processing run sudah kedaluwarsa', 410);
  }

  if (row.status === 'failed') {
    throw new ClientError('Processing run gagal; artefak tidak tersedia', 409);
  }

  // Run baru menggunakan penyimpanan persisten dan tidak bergantung pada TTL FastAPI.
  if (row.artifact_storage_key) {
    return row;
  }

  if (!row.service_run_id || !row.service_expires_at) {
    throw new ClientError(
      'Artefak belum tersedia karena processing belum selesai',
      409
    );
  }

  // Kompatibilitas untuk run lama yang dibuat sebelum Point C.
  if (new Date(row.service_expires_at).getTime() <= Date.now()) {
    await runRepository.markExpiredIfNeeded(runId);
    throw new ClientError('Artefak processing run sudah kedaluwarsa', 410);
  }

  return row;
};

const createRun = async (file, user) => {
  if (!file || !file.path) {
    throw new ClientError('Berkas ZIP wajib diunggah', 400);
  }

  const runId = crypto.randomUUID();
  const sourceFilename = safeOriginalFilename(file.originalname);
  let persisted = false;
  let artifactStorageKey = null;
  let artifactTableNames = [];

  try {
    const sourceSha256 = await calculateSha256(file.path);
    await runRepository.create({
      runId,
      sourceFilename,
      sourceSizeBytes: file.size,
      sourceSha256,
      requestedByUserId: Number.isInteger(Number(user.id))
        ? Number(user.id)
        : null,
      requestedByUsername: user.username || null,
    });
    persisted = true;

    await runRepository.recordEvent({
      runId,
      actorUserId: Number(user.id) || null,
      actorUsername: user.username || null,
      eventType: 'processing_started',
      toStatus: 'processing',
      metadata: {
        sourceFilename,
        sourceSizeBytes: file.size,
        sourceSha256,
      },
    });

    const serviceResult = await dataProcessingClient.createProcessingRun({
      ...file,
      originalname: sourceFilename,
    });

    if (!SUPPORTED_SERVICE_STATUSES.has(serviceResult.status)) {
      throw new ServiceUnavailableError(
        `Status dari Data Processing tidak dikenali: ${serviceResult.status}`,
        502
      );
    }

    const tableManifest = normalizeTableManifest(serviceResult.tables);
    artifactTableNames = Object.keys(tableManifest);
    artifactStorageKey = await persistRunArtifacts({
      runId,
      serviceRunId: serviceResult.run_id,
      tableManifest,
    });

    await runRepository.recordEvent({
      runId,
      actorUserId: Number(user.id) || null,
      actorUsername: user.username || null,
      eventType: 'artifacts_persisted',
      fromStatus: 'processing',
      toStatus: 'processing',
      metadata: {
        backend: artifactStorageKey.split(':')[0],
        tableCount: Object.keys(tableManifest).length,
      },
    });

    const summary = serviceResult.summary || {};
    const validation = summary.validation || {};
    const stored = await runRepository.markCompletedFromService({
      runId,
      serviceRunId: serviceResult.run_id,
      status: serviceResult.status,
      sourceFiles: valueOrZero(summary.source_files),
      sourceRows: valueOrZero(summary.source_rows),
      cleanRows: valueOrZero(summary.clean_rows),
      rejectedRows: valueOrZero(summary.rejected_rows),
      droppedRows: valueOrZero(summary.dropped_rows),
      modifiedRows: valueOrZero(summary.modified_rows),
      validationTotal: valueOrZero(validation.total),
      validationPassed: valueOrZero(validation.passed),
      validationFailed: valueOrZero(validation.failed),
      summary,
      tableManifest,
      serviceExpiresAt: serviceResult.expires_at || null,
      artifactStorageKey,
    });

    if (!stored) {
      throw new ServiceUnavailableError(
        'Processing selesai, tetapi metadata run tidak dapat disimpan',
        500
      );
    }

    await runRepository.recordEvent({
      runId,
      actorUserId: Number(user.id) || null,
      actorUsername: user.username || null,
      eventType: 'ready_for_review',
      fromStatus: 'processing',
      toStatus: serviceResult.status,
      metadata: {
        sourceRows: valueOrZero(summary.source_rows),
        cleanRows: valueOrZero(summary.clean_rows),
        rejectedRows: valueOrZero(summary.rejected_rows),
        validation,
      },
    });

    return toPublicRun(stored);
  } catch (error) {
    if (artifactStorageKey) {
      const objectNames = [
        'processing_artifacts.zip',
        ...artifactTableNames.map((tableName) => `tables/${tableName}.csv`),
      ];
      await artifactStorageClient
        .removeObjects(artifactStorageKey, objectNames)
        .catch((cleanupError) => {
          logger.warn('Gagal membersihkan artefak setelah run gagal', {
            runId,
            message: cleanupError.message,
          });
        });
    }

    if (persisted) {
      try {
        await runRepository.markFailed({
          runId,
          failureCode: String(error.name || 'PROCESSING_FAILED').slice(0, 100),
          failureMessage: String(error.message || 'Processing gagal').slice(
            0,
            MAX_FAILURE_MESSAGE_LENGTH
          ),
        });
        await runRepository.recordEvent({
          runId,
          actorUserId: Number(user.id) || null,
          actorUsername: user.username || null,
          eventType: 'processing_failed',
          toStatus: 'failed',
          note: String(error.message || 'Processing gagal').slice(0, MAX_FAILURE_MESSAGE_LENGTH),
          metadata: { failureCode: String(error.name || 'PROCESSING_FAILED') },
        });
      } catch (databaseError) {
        logger.error('Gagal mencatat processing failure', {
          runId,
          message: databaseError.message,
        });
      }
    }

    if (persisted && error && typeof error === 'object') {
      error.processingRunId = runId;
    }
    throw error;
  } finally {
    if (file.path) {
      try {
        await fsPromises.unlink(file.path);
      } catch (error) {
        if (error.code !== 'ENOENT') {
          logger.warn('Gagal menghapus upload sementara', {
            runId,
            message: error.message,
          });
        }
      }
    }
  }
};

const getRun = async (params) => {
  const runId = validateRunId(params);
  return toPublicRun(await findRun(runId));
};

const listRuns = async (query) => {
  const filters = validateListQuery(query);
  const offset = (filters.page - 1) * filters.limit;
  const result = await runRepository.list({
    status: filters.status,
    limit: filters.limit,
    offset,
  });

  return {
    items: result.rows.map(toPublicRun),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total: result.total,
      totalPages: Math.ceil(result.total / filters.limit),
    },
  };
};

const getArtifactBuffer = async (row) => {
  if (row.artifact_storage_key) {
    return artifactStorageClient.downloadObject(
      row.artifact_storage_key,
      'processing_artifacts.zip'
    );
  }

  const response = await dataProcessingClient.downloadArchive(row.service_run_id);
  return responseToBuffer(response, 'arsip hasil processing');
};

const getTableBuffer = async (row, tableName) => {
  if (row.artifact_storage_key) {
    return artifactStorageClient.downloadObject(
      row.artifact_storage_key,
      `tables/${tableName}.csv`
    );
  }

  const response = await dataProcessingClient.downloadTable(
    row.service_run_id,
    tableName
  );
  return responseToBuffer(response, `tabel ${tableName}`);
};

const getArtifact = async (params) => {
  const runId = validateRunId(params);
  const row = await ensureRunCanBeDownloaded(runId);
  const buffer = await getArtifactBuffer(row);
  return { buffer, run: toPublicRun(row) };
};

const getTable = async (params) => {
  const runId = validateRunId(params);
  const tableName = validateTableName(params);
  const row = await ensureRunCanBeDownloaded(runId);
  const tableManifest = row.table_manifest || {};

  if (!Object.prototype.hasOwnProperty.call(tableManifest, tableName)) {
    throw new NotFoundError(`Tabel ${tableName} tidak tersedia pada processing run ini`);
  }

  const table = tableManifest[tableName];
  if (!table || !Number.isInteger(Number(table.rows))) {
    throw new ServiceUnavailableError(
      `Metadata tabel ${tableName} tidak valid`,
      502
    );
  }

  const buffer = await getTableBuffer(row, tableName);
  return { buffer, run: toPublicRun(row), tableName };
};

const contains = (value, query) =>
  String(value === null || value === undefined ? '' : value)
    .toLocaleLowerCase('id-ID')
    .includes(query.toLocaleLowerCase('id-ID'));

const rowMatches = (row, filters) => {
  if (filters.stage && !contains(row.tahap, filters.stage)) {
    return false;
  }

  if (
    filters.reason &&
    ![row.alasan, row.jenis_alasan].some((value) => contains(value, filters.reason))
  ) {
    return false;
  }

  if (filters.category && !contains(row.kategori, filters.category)) {
    return false;
  }

  if (
    filters.search &&
    !Object.values(row).some((value) => contains(value, filters.search))
  ) {
    return false;
  }

  return true;
};

const parseCsvPreview = (buffer, filters) => new Promise((resolve, reject) => {
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_PREVIEW_SCAN_BYTES) {
    reject(new ServiceUnavailableError('Artefak CSV tidak valid atau terlalu besar', 502));
    return;
  }

  const csvBuffer = (
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) ? buffer.subarray(3) : buffer;

  const parser = csvParser();
  const rows = [];
  const offset = (filters.page - 1) * filters.limit;
  let matchedRows = 0;

  parser.on('data', (row) => {
    if (!rowMatches(row, filters)) {
      return;
    }

    matchedRows += 1;
    if (matchedRows > offset && rows.length < filters.limit) {
      rows.push(row);
    }
  });

  parser.on('error', reject);
  parser.on('end', () => {
    resolve({
      rows,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total: matchedRows,
        totalPages: Math.ceil(matchedRows / filters.limit),
      },
    });
  });

  Readable.from([csvBuffer]).pipe(parser);
});

const getTablePreview = async (params, query) => {
  const runId = validateRunId(params);
  const tableName = validateTableName(params);
  const filters = validatePreviewQuery(query);
  const row = await ensureRunCanBeDownloaded(runId);
  const tableManifest = row.table_manifest || {};

  if (!Object.prototype.hasOwnProperty.call(tableManifest, tableName)) {
    throw new NotFoundError(`Tabel ${tableName} tidak tersedia pada processing run ini`);
  }

  const buffer = await getTableBuffer(row, tableName);
  const result = await parseCsvPreview(buffer, filters);

  return {
    runId,
    tableName,
    rows: result.rows,
    pagination: result.pagination,
  };
};

const getRejectedRows = async (params, query) => {
  const filters = validatePreviewQuery(query);

  return getTablePreview(
    {
      ...params,
      tableName: 'laporan_ditolak',
    },
    {
      page: filters.page,
      limit: filters.limit,
      search: filters.search,
      stage: filters.stage,
      reason: filters.reason,
    }
  );
};

const getChangeLog = async (params, query) => {
  const filters = validatePreviewQuery(query);

  return getTablePreview(
    {
      ...params,
      tableName: 'change_log',
    },
    {
      page: filters.page,
      limit: filters.limit,
      search: filters.search,
      stage: filters.stage,
      category: filters.category,
    }
  );
};

const getEvents = async (params) => {
  const runId = validateRunId(params);
  const row = await findRun(runId);
  const events = await runRepository.listEvents(runId);

  return {
    runId,
    events: events.map((event) => ({
      eventId: Number(event.event_id),
      eventType: event.event_type,
      actor: event.actor_username,
      fromStatus: event.from_status,
      toStatus: event.to_status,
      note: event.note,
      metadata: event.metadata || {},
      createdAt: event.created_at,
    })),
    currentStatus: row.status,
  };
};

const reviewRun = async (params, body, user) => {
  const runId = validateRunId(params);
  const review = validateReviewBody(body);
  const result = await runRepository.applyReview({
    runId,
    decision: review.decision,
    note: review.note,
    reviewerUserId: Number(user.id) || null,
    reviewerUsername: user.username || null,
  });

  if (result.notFound) {
    throw new NotFoundError('Processing run tidak ditemukan');
  }

  if (result.artifactsMissing) {
    throw new ClientError(
      'Artefak belum tersimpan secara persisten. Run ini tidak dapat disetujui.',
      409
    );
  }

  if (result.conflict) {
    throw new ClientError(
      `Processing run tidak dapat direview karena status saat ini adalah ${result.current.status}`,
      409
    );
  }

  return toPublicRun(result.row);
};

module.exports = {
  createRun,
  getRun,
  listRuns,
  getArtifact,
  getTable,
  getTablePreview,
  getRejectedRows,
  getChangeLog,
  getEvents,
  reviewRun,
};
