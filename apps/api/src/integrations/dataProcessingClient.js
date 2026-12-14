const { File } = require('node:buffer');
const { readFile } = require('node:fs/promises');
const {
  dataProcessingServiceUrl,
  dataProcessingServiceApiKey,
  dataProcessingServiceTimeoutMs,
} = require('../config/env');
const { ClientError, ServiceUnavailableError } = require('../exceptions');

const isConfigured = () =>
  Boolean(dataProcessingServiceUrl && dataProcessingServiceApiKey);

const parseJson = async (response) => {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
};

const getRemoteMessage = (payload, fallback) => {
  if (payload && payload.error && payload.error.message) {
    return payload.error.message;
  }
  if (payload && typeof payload.detail === 'string') {
    return payload.detail;
  }
  if (payload && payload.detail && typeof payload.detail === 'object') {
    if (typeof payload.detail.message === 'string') {
      return payload.detail.message;
    }
    if (typeof payload.detail.code === 'string') {
      return payload.detail.code;
    }
  }
  if (payload && typeof payload.message === 'string') {
    return payload.message;
  }
  return fallback;
};

const throwRemoteError = (statusCode, payload, fallback) => {
  const message = getRemoteMessage(payload, fallback);

  // Kesalahan validasi file berasal dari input pengguna dan boleh diteruskan.
  if ([400, 413, 415, 422].includes(statusCode)) {
    throw new ClientError(message, statusCode === 400 ? 400 : statusCode);
  }

  // 401/403 dari FastAPI berarti konfigurasi credential antarlayanan bermasalah,
  // bukan autentikasi JWT pengguna pada Main Back-End.
  throw new ServiceUnavailableError(
    statusCode === 401 || statusCode === 403
      ? 'Autentikasi Main Back-End ke Data Processing gagal. Periksa DATA_PROCESSING_SERVICE_API_KEY.'
      : `Data Processing mengembalikan HTTP ${statusCode}: ${message}`,
    502
  );
};

const ensureConfigured = () => {
  if (!isConfigured()) {
    throw new ServiceUnavailableError(
      'Data Processing belum dikonfigurasi. Periksa DATA_PROCESSING_SERVICE_URL dan DATA_PROCESSING_SERVICE_API_KEY.'
    );
  }
};

const request = async (path, { timeoutMs, ...options } = {}) => {
  ensureConfigured();

  let response;
  try {
    response = await fetch(`${dataProcessingServiceUrl}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        'X-Internal-API-Key': dataProcessingServiceApiKey,
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(
        timeoutMs || dataProcessingServiceTimeoutMs
      ),
    });
  } catch (error) {
    const timedOut =
      error.name === 'TimeoutError' || error.name === 'AbortError';
    throw new ServiceUnavailableError(
      timedOut
        ? `Data Processing tidak merespons dalam ${Math.round(dataProcessingServiceTimeoutMs / 1000)} detik`
        : 'Data Processing tidak dapat dihubungi'
    );
  }

  return response;
};

const createProcessingRun = async (file) => {
  ensureConfigured();

  let fileBuffer;
  try {
    fileBuffer = await readFile(file.path);
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    throw new ServiceUnavailableError(
      'Berkas upload sementara tidak dapat dibaca oleh Main Back-End',
      500
    );
  }

  const formData = new FormData();
  formData.append(
    'file',
    new File([fileBuffer], file.originalname, { type: 'application/zip' })
  );

  const response = await request('/api/v1/processing/runs', {
    method: 'POST',
    body: formData,
  });
  const payload = await parseJson(response);

  if (!response.ok) {
    throwRemoteError(
      response.status,
      payload,
      'Data Processing gagal memproses arsip yang dikirim.'
    );
  }

  if (
    !payload ||
    typeof payload.run_id !== 'string' ||
    typeof payload.status !== 'string' ||
    !payload.summary ||
    !payload.tables ||
    typeof payload.tables !== 'object'
  ) {
    throw new ServiceUnavailableError(
      'Respons Data Processing tidak sesuai kontrak API',
      502
    );
  }

  return payload;
};



const previewStockImport = async (file) => {
  ensureConfigured();

  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new ClientError(
      'Berkas import stok tidak memiliki buffer yang valid.',
      400
    );
  }

  const filename = file.originalname || 'import_stok.csv';
  const formData = new FormData();

  formData.append(
    'file',
    new File([file.buffer], filename, {
      type: file.mimetype || 'application/octet-stream',
    })
  );

  const response = await request('/api/v1/stock-imports/preview', {
    method: 'POST',
    body: formData,
  });

  const payload = await parseJson(response);

  if (!response.ok) {
    throwRemoteError(
      response.status,
      payload,
      'Data Processing gagal menganalisis file import stok.'
    );
  }

  const isRecord = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  const isNonNegativeInteger = (value) =>
    Number.isSafeInteger(value) && value >= 0;

  const summary = payload && payload.summary;
  const rows = payload && payload.rows;

  const requiredSummaryFields = [
    'totalRows',
    'rowsWithChanges',
    'rowsWithErrors',
    'changeCount',
  ];

  const validSummary =
    isRecord(summary) &&
    requiredSummaryFields.every(
      (field) => isNonNegativeInteger(summary[field])
    );

  const validRows =
    Array.isArray(rows) &&
    rows.every(
      (row) =>
        isRecord(row) &&
        Number.isSafeInteger(row.rowNumber) &&
        row.rowNumber > 0 &&
        isRecord(row.values) &&
        isRecord(row.rawValues) &&
        Array.isArray(row.errors)
    );

  const validIssue = (issue) =>
    isRecord(issue) &&
    typeof issue.field === 'string' &&
    typeof issue.code === 'string' &&
    typeof issue.message === 'string';

  const validMovement = (movement) =>
    isRecord(movement) &&
    typeof movement.tanggal === 'string' &&
    typeof movement.sku === 'string' &&
    movement.sku.trim() !== '' &&
    typeof movement.jenis === 'string' &&
    Number.isFinite(movement.qty) &&
    movement.qty !== 0;

  const validTransferRow = (row, expectedSheet) =>
    isRecord(row) &&
    row.sheet === expectedSheet &&
    Number.isSafeInteger(row.rowNumber) &&
    row.rowNumber > 0 &&
    ['valid', 'invalid', 'duplicate'].includes(row.status) &&
    (row.reason === null || typeof row.reason === 'string') &&
    isRecord(row.values) &&
    isRecord(row.rawValues) &&
    Array.isArray(row.movements) &&
    Array.isArray(row.errors) &&
    Array.isArray(row.warnings) &&
    Array.isArray(row.suggestions) &&
    row.movements.every(validMovement) &&
    row.errors.every(validIssue) &&
    row.warnings.every(validIssue) &&
    row.suggestions.every((suggestion) =>
      isRecord(suggestion) &&
      typeof suggestion.sku === 'string' &&
      (suggestion.nama === null || suggestion.nama === undefined ||
        typeof suggestion.nama === 'string')) &&
    (row.status === 'valid' ? row.movements.length > 0 : row.movements.length === 0);

  const splitRows = payload && payload.splitRows;
  const assemblyRows = payload && payload.assemblyRows;
  const validSplitRows = Array.isArray(splitRows) &&
    splitRows.every((row) => validTransferRow(row, 'Pemecahan'));
  const validAssemblyRows = Array.isArray(assemblyRows) &&
    assemblyRows.every((row) => validTransferRow(row, 'Rakit Paket'));

  const transferSummaryFields = [
    'totalRows', 'valid', 'invalid', 'duplicate', 'rowsWithWarnings', 'movements',
  ];
  const validTransferSheetSummary = (sheetSummary, sheetRows) => {
    if (!isRecord(sheetSummary) || !transferSummaryFields.every((field) =>
      isNonNegativeInteger(sheetSummary[field]))) return false;

    const actual = {
      totalRows: sheetRows.length,
      valid: sheetRows.filter((row) => row.status === 'valid').length,
      invalid: sheetRows.filter((row) => row.status === 'invalid').length,
      duplicate: sheetRows.filter((row) => row.status === 'duplicate').length,
      rowsWithWarnings: sheetRows.filter((row) => row.warnings.length > 0).length,
      movements: sheetRows.reduce((total, row) => total + row.movements.length, 0),
    };
    return transferSummaryFields.every((field) => sheetSummary[field] === actual[field]);
  };
  const transferSummary = payload && payload.transferSummary;
  const validTransferSummary =
    validSplitRows &&
    validAssemblyRows &&
    isRecord(transferSummary) &&
    validTransferSheetSummary(transferSummary.pemecahan, splitRows) &&
    validTransferSheetSummary(transferSummary.rakitPaket, assemblyRows);

  const validHeaderMapping = payload && isRecord(payload.headerMapping);

  if (
    !payload ||
    typeof payload.fileName !== 'string' ||
    !validHeaderMapping ||
    !validSummary ||
    !validRows ||
    !Array.isArray(payload.changeLog) ||
    !validSplitRows ||
    !validAssemblyRows ||
    !validTransferSummary ||
    !Array.isArray(payload.transferChangeLog)
  ) {
    throw new ServiceUnavailableError(
      'Respons preview import stok dari Data Processing tidak sesuai kontrak API.',
      502
    );
  }

  return payload;
};



const requestDownload = async (path) => {
  const response = await request(path, { method: 'GET' });
  if (!response.ok) {
    const payload = await parseJson(response);
    throwRemoteError(
      response.status,
      payload,
      'Data Processing tidak dapat menyediakan artefak yang diminta.'
    );
  }

  if (!response.body) {
    throw new ServiceUnavailableError(
      'Data Processing mengembalikan body unduhan kosong',
      502
    );
  }

  return response;
};

const downloadArchive = (serviceRunId) =>
  requestDownload(
    `/api/v1/processing/runs/${encodeURIComponent(serviceRunId)}/artifacts`
  );

const downloadTable = (serviceRunId, tableName) =>
  requestDownload(
    `/api/v1/processing/runs/${encodeURIComponent(serviceRunId)}/tables/${encodeURIComponent(tableName)}`
  );

const previewMarketplaceMetrics = async (file, kanal) => {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new ClientError('Berkas metrik wajib diunggah pada field file.', 400);
  }
  const form = new FormData();
  form.append('file', new File([file.buffer], file.originalname, {
    type: file.mimetype || 'application/octet-stream',
  }));
  if (kanal) form.append('kanal', kanal);
  const response = await request('/api/v1/marketplace-metrics/preview', { method: 'POST', body: form });
  const payload = await parseJson(response);
  if (!response.ok) throwRemoteError(response.status, payload, 'FastAPI gagal memproses metrik marketplace.');
  if (!payload || !payload.summary || !Array.isArray(payload.rows)
    || payload.rows.some((row) => !row || !row.values || !Number.isInteger(row.rowNumber)
      || !['valid', 'invalid', 'duplicate'].includes(row.status)
      || (row.status === 'valid' && (!row.values.sku || !row.values.kanal || !row.values.periode
        || !row.values.periode_mulai || !row.values.periode_akhir
        || ['impresi', 'klik', 'pesanan'].some((key) => !Number.isInteger(row.values[key]) || row.values[key] < 0))))) {
    throw new ServiceUnavailableError('Format respons metrik FastAPI tidak sesuai.', 502);
  }
  return payload;
};

module.exports = {
  previewMarketplaceMetrics,
  isConfigured,
  createProcessingRun,
  previewStockImport,
  downloadArchive,
  downloadTable,
};
