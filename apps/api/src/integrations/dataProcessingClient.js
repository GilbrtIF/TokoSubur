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

  const summary = payload && payload.summary;
  const rows = payload && payload.rows;

  const requiredSummaryFields = [
    'totalRows',
    'rowsWithChanges',
    'rowsWithErrors',
    'changeCount',
  ];

  const validSummary =
    summary &&
    requiredSummaryFields.every(
      (field) =>
        Number.isInteger(summary[field]) &&
        summary[field] >= 0
    );

  const validRows =
    Array.isArray(rows) &&
    rows.every(
      (row) =>
        row &&
        typeof row === 'object' &&
        Number.isInteger(row.rowNumber) &&
        row.values &&
        typeof row.values === 'object' &&
        row.rawValues &&
        typeof row.rawValues === 'object' &&
        Array.isArray(row.errors)
    );

  const validHeaderMapping =
    payload &&
    payload.headerMapping &&
    typeof payload.headerMapping === 'object' &&
    !Array.isArray(payload.headerMapping);

  if (
    !payload ||
    typeof payload.fileName !== 'string' ||
    !validHeaderMapping ||
    !validSummary ||
    !validRows ||
    !Array.isArray(payload.changeLog)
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

module.exports = {
  isConfigured,
  createProcessingRun,
  previewStockImport,
  downloadArchive,
  downloadTable,
};
