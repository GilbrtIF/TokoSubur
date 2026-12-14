/**
 * Klien HTTP ke Python ML/AI Service (FastAPI).
 * Kontrak endpoint didokumentasikan di apps/api/docs/api-contract.md (bagian Integrasi ML Service).
 */
const {
  mlServiceUrl,
  mlServiceTimeoutMs,
  serviceApiKey,
} = require('../config/env');
const { ServiceUnavailableError } = require('../exceptions');

const isConfigured = () => Boolean(mlServiceUrl);

const parseJson = (text) => {
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
    // eslint-disable-next-line no-unused-vars
  } catch (error) {
    return null; // bukan JSON valid
  }
};

const request = async (
  method,
  path,
  body,
  { timeoutMs = mlServiceTimeoutMs, headers = {} } = {}
) => {
  if (!isConfigured()) {
    throw new ServiceUnavailableError(
      'Layanan AI belum dikonfigurasi (ML_SERVICE_URL kosong)'
    );
  }

  let response;
  try {
    response = await fetch(`${mlServiceUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut =
      error.name === 'TimeoutError' || error.name === 'AbortError';
    throw new ServiceUnavailableError(
      timedOut
        ? `Layanan AI tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik`
        : 'Layanan AI tidak dapat dihubungi'
    );
  }

  const payload = parseJson(await response.text());

  if (!response.ok) {
    const detail = payload && (payload.detail || payload.message);
    throw new ServiceUnavailableError(
      `Layanan AI mengembalikan error ${response.status}${detail ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`,
      502
    );
  }
  if (payload === null) {
    throw new ServiceUnavailableError(
      'Respons layanan AI bukan JSON yang valid',
      502
    );
  }
  return payload;
};

/**
 * POST {ML_SERVICE_URL}/api/ai/chat
 * Request : { message, history: [{ role, content }], user: { username, role }, context }
 * Response: { reply: string, sources?: any[], model?: string }
 */
const chat = (payload) => request('POST', '/api/ai/chat', payload);

const syncForecasts = (authOrPayload, options = {}) => {
  const isStringAuth = typeof authOrPayload === 'string';
  const authorization = isStringAuth ? authOrPayload : options.authorization;
  const customPayload =
    !isStringAuth && authOrPayload && typeof authOrPayload === 'object'
      ? authOrPayload
      : {};
  const body = {
    aktifkan: true,
    ensure_horizon_days_from_today: 35,
    ...customPayload,
  };
  const headers = {};
  if (authorization) {
    headers.Authorization = authorization;
  }
  if (serviceApiKey) {
    headers['X-Service-Key'] = serviceApiKey;
  }
  return request('POST', '/api/forecasts/sync', body, {
    timeoutMs: Math.max(mlServiceTimeoutMs, 300000),
    headers,
  });
};

const buildSalesPeriodQuery = ({ mulai, akhir } = {}) => {
  const params = new URLSearchParams();
  if (mulai) params.set('mulai', mulai);
  if (akhir) params.set('akhir', akhir);
  const queryString = params.toString();
  return queryString ? `?${queryString}` : '';
};

const getSalesChannels = ({ mulai, akhir } = {}) =>
  request(
    'GET',
    `/sales/kanal${buildSalesPeriodQuery({ mulai, akhir })}`,
    undefined,
    {
      headers: serviceApiKey ? { 'X-Service-Key': serviceApiKey } : {},
    }
  );

const getSalesCategories = ({ mulai, akhir } = {}) =>
  request(
    'GET',
    `/sales/kategori${buildSalesPeriodQuery({ mulai, akhir })}`,
    undefined,
    {
      headers: serviceApiKey ? { 'X-Service-Key': serviceApiKey } : {},
    }
  );

const health = async () => {
  if (!isConfigured()) {
    return { configured: false, available: false, aiConfigured: false };
  }
  try {
    const info = await request('GET', '/', undefined, { timeoutMs: 5000 });
    return {
      configured: true,
      available: true,
      aiConfigured: Boolean(info && info.ai_configured),
    };
  } catch (error) {
    return {
      configured: true,
      available: false,
      aiConfigured: false,
      message: error.message,
    };
  }
};

module.exports = {
  isConfigured,
  chat,
  syncForecasts,
  getSalesChannels,
  getSalesCategories,
  health,
};
