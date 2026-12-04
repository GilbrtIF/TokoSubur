const fs = require('node:fs/promises');
const path = require('node:path');
const {
  nodeEnv,
  supabaseUrl,
  supabaseServiceRoleKey,
  dataProcessingStorageBucket,
  dataProcessingArtifactDir,
  dataProcessingServiceTimeoutMs,
  dataProcessingArtifactMaxBytes,
} = require('../config/env');
const { ClientError, NotFoundError, ServiceUnavailableError } = require('../exceptions');
const logger = require('../utils/dataProcessingLogger');

const SAFE_SEGMENT = /^[a-zA-Z0-9._-]+$/;

const getBackend = () => {
  const hasUrl = Boolean(supabaseUrl);
  const hasKey = Boolean(supabaseServiceRoleKey);

  if (hasUrl !== hasKey) {
    throw new ServiceUnavailableError(
      'Konfigurasi Supabase Storage tidak lengkap. Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY.'
    );
  }

  if (hasUrl && hasKey) {
    return 'supabase';
  }

  if (nodeEnv === 'production') {
    throw new ServiceUnavailableError(
      'Supabase Storage wajib dikonfigurasi pada environment production.'
    );
  }

  return 'local';
};

const createRunPrefix = (runId) => `${getBackend()}:runs/${runId}`;

const parseStoragePrefix = (storagePrefix) => {
  if (typeof storagePrefix !== 'string') {
    throw new ClientError('Storage key tidak valid', 400);
  }

  const separator = storagePrefix.indexOf(':');
  if (separator < 1) {
    throw new ClientError('Storage key tidak valid', 400);
  }

  const backend = storagePrefix.slice(0, separator);
  const prefix = storagePrefix.slice(separator + 1);
  const segments = prefix.split('/');

  if (
    !['local', 'supabase'].includes(backend) ||
    !segments.length ||
    segments.some((segment) => !SAFE_SEGMENT.test(segment) || segment === '.' || segment === '..')
  ) {
    throw new ClientError('Storage key tidak valid', 400);
  }

  if (backend === 'supabase' && (!supabaseUrl || !supabaseServiceRoleKey)) {
    throw new ServiceUnavailableError(
      'Supabase Storage tidak dikonfigurasi untuk membaca artefak ini.'
    );
  }

  return { backend, prefix };
};

const validateObjectName = (objectName) => {
  if (typeof objectName !== 'string') {
    throw new ClientError('Nama objek storage tidak valid', 400);
  }

  const segments = objectName.split('/');
  if (
    !segments.length ||
    segments.some((segment) => !SAFE_SEGMENT.test(segment) || segment === '.' || segment === '..')
  ) {
    throw new ClientError('Nama objek storage tidak valid', 400);
  }

  return segments.join('/');
};

const getLocalObjectPath = (prefix, objectName) => {
  const root = path.resolve(process.cwd(), dataProcessingArtifactDir);
  const target = path.resolve(root, prefix, objectName);

  if (!target.startsWith(`${root}${path.sep}`)) {
    throw new ClientError('Path artefak tidak valid', 400);
  }

  return target;
};

const encodeObjectPath = (value) =>
  value.split('/').map((segment) => encodeURIComponent(segment)).join('/');

const supabaseRequest = async (method, objectPath, options = {}) => {
  const encodedBucket = encodeURIComponent(dataProcessingStorageBucket);
  const encodedPath = encodeObjectPath(objectPath);
  const objectRoute = method === 'GET'
    ? `/storage/v1/object/authenticated/${encodedBucket}/${encodedPath}`
    : `/storage/v1/object/${encodedBucket}/${encodedPath}`;
  const url = `${supabaseUrl}${objectRoute}`;

  let response;
  try {
    response = await fetch(url, {
      method,
      ...options,
      headers: {
        apikey: supabaseServiceRoleKey,
        Authorization: `Bearer ${supabaseServiceRoleKey}`,
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(dataProcessingServiceTimeoutMs),
    });
   } catch (error) {
    const isTimeout =
      error.name === 'TimeoutError' ||
      error.name === 'AbortError';

    const cause = error.cause || {};

    const supabaseHost = supabaseUrl
      ? supabaseUrl.replace(/^https?:\/\//, '').split('/')[0]
      : '(missing)';

    logger.warn('Supabase Storage request gagal', {
      method,
      supabaseHost,
      objectPath,
      timeoutMs: dataProcessingServiceTimeoutMs,
      errorName: error.name,
      errorMessage: error.message,
      causeName: cause.name || null,
      causeCode: cause.code || null,
      causeMessage: cause.message || null,
    });

    throw new ServiceUnavailableError(
      isTimeout
        ? 'Supabase Storage tidak merespons tepat waktu.'
        : 'Supabase Storage tidak dapat dihubungi.'
    );
  }
  if (!response.ok) {
    const message = await response.text().catch((error) => error.message || '');
    if (response.status === 404) {
      throw new NotFoundError('Artefak tidak ditemukan pada Supabase Storage');
    }
    throw new ServiceUnavailableError(
      `Supabase Storage gagal (${response.status})${message ? `: ${message.slice(0, 300)}` : ''}`
    );
  }

  return response;
};

const uploadObject = async (storagePrefix, objectName, buffer, contentType) => {
  const { backend, prefix } = parseStoragePrefix(storagePrefix);
  const safeName = validateObjectName(objectName);

  if (!Buffer.isBuffer(buffer)) {
    throw new ClientError('Konten artefak harus berupa Buffer', 400);
  }
  if (buffer.length > dataProcessingArtifactMaxBytes) {
    throw new ClientError('Ukuran artefak melebihi batas penyimpanan yang diizinkan', 413);
  }

  if (backend === 'local') {
    const target = getLocalObjectPath(prefix, safeName);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, buffer, { flag: 'w' });
    return;
  }

  const objectPath = `${prefix}/${safeName}`;
  await supabaseRequest('POST', objectPath, {
    body: buffer,
    headers: {
      'Content-Type': contentType || 'application/octet-stream',
      'x-upsert': 'true',
    },
  });
};

const downloadObject = async (storagePrefix, objectName) => {
  const { backend, prefix } = parseStoragePrefix(storagePrefix);
  const safeName = validateObjectName(objectName);

  if (backend === 'local') {
    const target = getLocalObjectPath(prefix, safeName);
    try {
      const stats = await fs.stat(target);
      if (stats.size > dataProcessingArtifactMaxBytes) {
        throw new ServiceUnavailableError(
          'Ukuran artefak melebihi batas unduhan yang diizinkan',
          502
        );
      }
      return await fs.readFile(target);
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new NotFoundError('Artefak tidak ditemukan pada penyimpanan lokal');
      }
      throw error;
    }
  }

  const objectPath = `${prefix}/${safeName}`;
  const response = await supabaseRequest('GET', objectPath);
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > dataProcessingArtifactMaxBytes) {
    throw new ServiceUnavailableError('Ukuran artefak melebihi batas unduhan yang diizinkan', 502);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > dataProcessingArtifactMaxBytes) {
    throw new ServiceUnavailableError('Ukuran artefak melebihi batas unduhan yang diizinkan', 502);
  }
  return buffer;
};

const removeObjects = async (storagePrefix, objectNames) => {
  if (!Array.isArray(objectNames) || objectNames.length === 0) {
    return;
  }

  const { backend, prefix } = parseStoragePrefix(storagePrefix);
  const safeNames = objectNames.map(validateObjectName);

  if (backend === 'local') {
    await Promise.all(
      safeNames.map(async (objectName) => {
        const target = getLocalObjectPath(prefix, objectName);
        await fs.rm(target, { force: true }).catch((error) => {
          if (error.code !== 'ENOENT') {
            logger.warn('Gagal menghapus artefak lokal saat cleanup', { message: error.message });
          }
        });
      })
    );
    const root = path.resolve(process.cwd(), dataProcessingArtifactDir, prefix);
    await fs.rm(root, { recursive: true, force: true }).catch((error) => {
      if (error.code !== 'ENOENT') {
        logger.warn(
          'Gagal menghapus direktori artefak lokal saat cleanup',
          { message: error.message }
        );
      }
    });
    return;
  }

  const encodedBucket = encodeURIComponent(dataProcessingStorageBucket);
  const url = `${supabaseUrl}/storage/v1/object/${encodedBucket}`;
  const prefixes = safeNames.map((name) => `${prefix}/${name}`);

  let response;
  try {
    response = await fetch(url, {
      method: 'DELETE',
      headers: {
        apikey: supabaseServiceRoleKey,
        Authorization: `Bearer ${supabaseServiceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes }),
      signal: AbortSignal.timeout(dataProcessingServiceTimeoutMs),
    });
  } catch (error) {
    logger.warn('Permintaan cleanup Supabase Storage gagal dikirim', { message: error.message });
    return;
  }

  if (!response.ok) {
    const message = await response.text().catch((error) => error.message);
    logger.warn('Supabase Storage menolak cleanup artefak', {
      status: response.status,
      message: message.slice(0, 200),
    });
  }
};

module.exports = {
  createRunPrefix,
  uploadObject,
  downloadObject,
  removeObjects,
};
