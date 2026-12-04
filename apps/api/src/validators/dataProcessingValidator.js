const { ClientError } = require('../exceptions');

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TABLE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const RUN_STATUSES = new Set([
  'processing',
  'needs_review',
  'approved',
  'rejected',
  'importing',
  'completed',
  'failed',
  'expired',
]);

const validateRunId = (params) => {
  const { runId } = params;
  if (typeof runId !== 'string' || !UUID_PATTERN.test(runId)) {
    throw new ClientError('runId harus berupa UUID yang valid', 400);
  }
  return runId;
};

const validateTableName = (params) => {
  const { tableName } = params;
  if (typeof tableName !== 'string' || !TABLE_NAME_PATTERN.test(tableName)) {
    throw new ClientError('Nama tabel tidak valid', 400);
  }
  return tableName;
};

const parseIntegerQuery = (value, defaultValue, min, max, fieldName) => {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ClientError(
      `${fieldName} harus berupa bilangan bulat antara ${min} dan ${max}`,
      400
    );
  }
  return parsed;
};

const parseTextQuery = (value, fieldName, maxLength = 100) => {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new ClientError(`${fieldName} maksimal ${maxLength} karakter`, 400);
  }
  return value.trim();
};

const validateListQuery = (query = {}) => {
  const status = parseTextQuery(query.status, 'status', 20);
  if (status && !RUN_STATUSES.has(status)) {
    throw new ClientError('Filter status processing tidak dikenal', 400);
  }

  return {
    page: parseIntegerQuery(query.page, 1, 1, 100000, 'page'),
    limit: parseIntegerQuery(query.limit, 20, 1, 100, 'limit'),
    status,
  };
};

const validatePreviewQuery = (query = {}) => ({
  page: parseIntegerQuery(query.page, 1, 1, 100000, 'page'),
  limit: parseIntegerQuery(query.limit, 25, 1, 100, 'limit'),
  search: parseTextQuery(query.search, 'search', 100),
  stage: parseTextQuery(query.stage, 'stage', 100),
  reason: parseTextQuery(query.reason, 'reason', 150),
  category: parseTextQuery(query.category, 'category', 100),
});

const validateReviewBody = (body = {}) => {
  const { decision } = body;
  if (!['approve', 'reject'].includes(decision)) {
    throw new ClientError('decision harus bernilai approve atau reject', 400);
  }

  const note = parseTextQuery(body.note, 'note', 2000);
  if (!note) {
    throw new ClientError(
      'Catatan review wajib diisi untuk mencatat alasan keputusan admin',
      400
    );
  }

  return {
    decision: decision === 'approve' ? 'approved' : 'rejected',
    note,
  };
};

module.exports = {
  validateRunId,
  validateTableName,
  validateListQuery,
  validatePreviewQuery,
  validateReviewBody,
};
