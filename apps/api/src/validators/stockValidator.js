const { InvariantError } = require('../exceptions');

const {
  ensureSingleString,
  validateSkuParam,
  parseDateString,
  parseOptionalText,
} = require('./helpers/stockValidationHelpers');

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const DEFAULT_OFFSET = 0;
const MAX_SEARCH_LENGTH = 100;
const MAX_NOTE_LENGTH = 200;
const MAX_REF_LENGTH = 80;

const ALLOWED_STATUS_FILTERS = [
  'all',
  'aman',
  'waspada',
  'kritis',
  'selisih_opname',
];

const ALLOWED_OPNAME_LEVELS = ['sku', 'induk'];

const ALLOWED_ALASAN_SELISIH = [
  'Lengkap',
  'Rusak',
  'Belum dicatat',
  'Pecah/susut',
  'Lainnya',
];

const MOVEMENT_TYPE_ALIASES = {
  restok: 'RESTOCK_IN',
  restock_in: 'RESTOCK_IN',
  retur: 'RETURN_IN',
  return_in: 'RETURN_IN',
  rusak: 'DAMAGED_OUT',
  damaged_out: 'DAMAGED_OUT',
  repack: 'SPLIT',
  split: 'SPLIT',
  rakit: 'ASSEMBLE',
  assemble: 'ASSEMBLE',
};



const parseIsSellable = (raw) => {
  if (raw === undefined) {
    return null;
  }

  ensureSingleString(raw, 'isSellable');

  const normalized = raw.trim().toLowerCase();

  if (normalized === '') {
    return null;
  }

  if (normalized === 'true') {
    return true;
  }

  if (normalized === 'false') {
    return false;
  }

  throw new InvariantError('isSellable harus bernilai true atau false');
};

const parseStatusFilter = (raw) => {
  if (raw === undefined) {
    return 'all';
  }

  ensureSingleString(raw, 'status');

  const normalized = raw.trim().toLowerCase();

  if (normalized === '') {
    return 'all';
  }

  if (!ALLOWED_STATUS_FILTERS.includes(normalized)) {
    throw new InvariantError(
      `status harus salah satu dari: ${ALLOWED_STATUS_FILTERS.join(', ')}`
    );
  }

  return normalized;
};

const parseIntegerInRange = (
  raw,
  fieldName,
  { defaultValue, min, max, errorMessage }
) => {
  if (raw === undefined) {
    return defaultValue;
  }

  ensureSingleString(raw, fieldName);

  const trimmed = raw.trim();

  if (!/^\d+$/.test(trimmed)) {
    throw new InvariantError(errorMessage);
  }

  const parsed = Number(trimmed);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < min ||
    (max !== undefined && parsed > max)
  ) {
    throw new InvariantError(errorMessage);
  }

  return parsed;
};

const parsePositiveNumber = (raw, fieldName) => {
  if (raw === undefined || raw === null || raw === '') {
    throw new InvariantError(`${fieldName} wajib diisi`);
  }

  const parsed = Number(raw);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new InvariantError(`${fieldName} harus berupa angka lebih dari 0`);
  }

  return parsed;
};

const parseNonNegativeNumber = (raw, fieldName) => {
  if (raw === undefined || raw === null || raw === '') {
    throw new InvariantError(`${fieldName} wajib diisi`);
  }

  const parsed = Number(raw);

  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new InvariantError(`${fieldName} harus berupa angka minimal 0`);
  }

  return parsed;
};

const parseSearch = (raw) => {
  if (raw === undefined) {
    return null;
  }

  ensureSingleString(raw, 'search');

  const trimmed = raw.trim();

  if (trimmed === '') {
    return null;
  }

  if (trimmed.length > MAX_SEARCH_LENGTH) {
    throw new InvariantError(`search maksimal ${MAX_SEARCH_LENGTH} karakter`);
  }

  return trimmed;
};


// ============================================================
// STOCK QUERY VALIDATION
// ============================================================

const validateStockQuery = (query = {}) => {
  const isSellable = parseIsSellable(query.isSellable);
  const status = parseStatusFilter(query.status);
  const search = parseSearch(query.search);

  const limit = parseIntegerInRange(query.limit, 'limit', {
    defaultValue: DEFAULT_LIMIT,
    min: 1,
    max: MAX_LIMIT,
    errorMessage: `limit harus bilangan bulat antara 1 dan ${MAX_LIMIT}`,
  });

  const offset = parseIntegerInRange(query.offset, 'offset', {
    defaultValue: DEFAULT_OFFSET,
    min: 0,
    errorMessage: 'offset harus bilangan bulat minimal 0',
  });

  return {
    isSellable,
    status,
    search,
    limit,
    offset,
  };
};

const validateStockMovementsRequest = (params = {}, query = {}) => {
  const sku = validateSkuParam(params.sku);

  const limit = parseIntegerInRange(query.limit, 'limit', {
    defaultValue: DEFAULT_LIMIT,
    min: 1,
    max: MAX_LIMIT,
    errorMessage: `limit harus bilangan bulat antara 1 dan ${MAX_LIMIT}`,
  });

  const offset = parseIntegerInRange(query.offset, 'offset', {
    defaultValue: DEFAULT_OFFSET,
    min: 0,
    errorMessage: 'offset harus bilangan bulat minimal 0',
  });

  return {
    sku,
    limit,
    offset,
  };
};

// ============================================================
// STOCK MOVEMENTS VALIDATION
// ============================================================

const validateBatchMovementsPayload = (body = {}) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InvariantError('Payload harus berupa objek JSON');
  }

  const tanggal = parseDateString(body.tanggal, 'tanggal');

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new InvariantError(
      'items wajib berupa array minimal 1 baris mutasi stok'
    );
  }

  if (body.items.length > 100) {
    throw new InvariantError(
      'Maksimal 100 baris mutasi dalam satu kali penyimpanan'
    );
  }

  const items = body.items.map((rawItem, index) => {
    const label = `items[${index}]`;

    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      throw new InvariantError(`${label} harus berupa objek`);
    }

    const sku = validateSkuParam(rawItem.sku, `${label}.sku`);

    if (typeof rawItem.jenis !== 'string' || rawItem.jenis.trim() === '') {
      throw new InvariantError(`${label}.jenis wajib diisi`);
    }

    const normalizedJenis =
      MOVEMENT_TYPE_ALIASES[rawItem.jenis.trim().toLowerCase()];

    if (!normalizedJenis) {
      throw new InvariantError(
        `${label}.jenis tidak valid. Gunakan: restok, retur, rusak, repack, atau rakit`
      );
    }

    const catatan = parseOptionalText(
      rawItem.catatan,
      `${label}.catatan`,
      MAX_NOTE_LENGTH
    );

    const ref = parseOptionalText(
      rawItem.ref,
      `${label}.ref`,
      MAX_REF_LENGTH
    );

    if (normalizedJenis === 'SPLIT') {
      if (
        Array.isArray(rawItem.repackItems) &&
        rawItem.repackItems.length > 0
      ) {
        const repackItems = rawItem.repackItems.map((sub, subIdx) => {
          const subLabel = `${label}.repackItems[${subIdx}]`;

          if (!sub || typeof sub !== 'object' || Array.isArray(sub)) {
            throw new InvariantError(`${subLabel} harus berupa objek`);
          }

          return {
            skuKemasan: validateSkuParam(
              sub.skuKemasan,
              `${subLabel}.skuKemasan`
            ),
            qtyKemasan: parsePositiveNumber(
              sub.qtyKemasan,
              `${subLabel}.qtyKemasan`
            ),
          };
        });

        return {
          sku,
          jenis: normalizedJenis,
          qty: null,
          repackItems,
          catatan,
          ref,
        };
      }

      const qty = parsePositiveNumber(rawItem.qty, `${label}.qty`);

      return {
        sku,
        jenis: normalizedJenis,
        qty,
        repackItems: [],
        catatan,
        ref,
      };
    }

    const qty = parsePositiveNumber(rawItem.qty, `${label}.qty`);

    return {
      sku,
      jenis: normalizedJenis,
      qty,
      repackItems: [],
      catatan,
      ref,
    };
  });

  return {
    tanggal,
    items,
  };
};

// ============================================================
// STOCK OPNAME VALIDATION
// ============================================================

const validateOpnameSheetQuery = (query = {}) => {
  let level = 'sku';

  if (query.level !== undefined) {
    ensureSingleString(query.level, 'level');

    const normalized = query.level.trim().toLowerCase();

    if (normalized !== '') {
      if (!ALLOWED_OPNAME_LEVELS.includes(normalized)) {
        throw new InvariantError('level harus bernilai sku atau induk');
      }

      level = normalized;
    }
  }

  const search = parseSearch(query.search);

  return {
    level,
    search,
  };
};

const validateOpnameHistoryQuery = (query = {}) => {
  const sku =
    query.sku !== undefined ? validateSkuParam(query.sku, 'sku') : null;

  const tanggal =
    query.tanggal !== undefined
      ? parseDateString(query.tanggal, 'tanggal')
      : null;

  const limit = parseIntegerInRange(query.limit, 'limit', {
    defaultValue: DEFAULT_LIMIT,
    min: 1,
    max: MAX_LIMIT,
    errorMessage: `limit harus bilangan bulat antara 1 dan ${MAX_LIMIT}`,
  });

  const offset = parseIntegerInRange(query.offset, 'offset', {
    defaultValue: DEFAULT_OFFSET,
    min: 0,
    errorMessage: 'offset harus bilangan bulat minimal 0',
  });

  return {
    sku,
    tanggal,
    limit,
    offset,
  };
};

const validateOpnamePayload = (body = {}) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InvariantError('Payload harus berupa objek JSON');
  }

  const tanggal = parseDateString(body.tanggal, 'tanggal');

  let level = 'sku';

  if (body.level !== undefined) {
    ensureSingleString(body.level, 'level');

    const normalized = body.level.trim().toLowerCase();

    if (!ALLOWED_OPNAME_LEVELS.includes(normalized)) {
      throw new InvariantError('level harus bernilai sku atau induk');
    }

    level = normalized;
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new InvariantError(
      'items wajib berupa array minimal 1 item hasil opname'
    );
  }

  if (body.items.length > 250) {
    throw new InvariantError('Maksimal 250 item dalam satu sesi opname');
  }

  const seenSkus = new Set();

  const items = body.items.map((rawItem, index) => {
    const label = `items[${index}]`;

    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      throw new InvariantError(`${label} harus berupa objek`);
    }

    const sku = validateSkuParam(rawItem.sku, `${label}.sku`);

    if (seenSkus.has(sku)) {
      throw new InvariantError(`Duplikat SKU ${sku} pada daftar opname`);
    }

    seenSkus.add(sku);

    const stokFisik = parseNonNegativeNumber(
      rawItem.stokFisik,
      `${label}.stokFisik`
    );

    let alasanSelisih = null;

    if (
      rawItem.alasanSelisih !== undefined &&
      rawItem.alasanSelisih !== null
    ) {
      ensureSingleString(rawItem.alasanSelisih, `${label}.alasanSelisih`);

      const trimmedAlasan = rawItem.alasanSelisih.trim();

      if (trimmedAlasan !== '') {
        if (!ALLOWED_ALASAN_SELISIH.includes(trimmedAlasan)) {
          throw new InvariantError(
            `${label}.alasanSelisih harus salah satu dari: ${ALLOWED_ALASAN_SELISIH.join(', ')}`
          );
        }

        alasanSelisih = trimmedAlasan;
      }
    }

    const catatan = parseOptionalText(
      rawItem.catatan,
      `${label}.catatan`,
      MAX_NOTE_LENGTH
    );

    return {
      sku,
      stokFisik,
      alasanSelisih,
      catatan,
    };
  });

  return {
    tanggal,
    level,
    items,
  };
};

/**
 * Memvalidasi payload commit dari browser.
 *
 * Browser hanya diperbolehkan mengirim previewId.
 * Data validRows, duplicateRows, dan rejectedRows harus
 * diambil dari preview yang tersimpan di PostgreSQL.
 */
const validateStockImportCommitPayload = (body = {}) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InvariantError('Payload harus berupa objek JSON');
  }

  const keys = Object.keys(body);

  if (keys.length !== 1 || keys[0] !== 'previewId') {
    throw new InvariantError(
      'Payload commit hanya boleh berisi previewId'
    );
  }

  const previewId =
    typeof body.previewId === 'string'
      ? body.previewId.trim()
      : '';

  const uuidV4Pattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!uuidV4Pattern.test(previewId)) {
    throw new InvariantError('previewId harus berupa UUID yang valid');
  }

  return {
    previewId,
  };
};

// ============================================================
// MODULE EXPORTS
// ============================================================

module.exports = {
  validateStockQuery,
  validateStockMovementsRequest,
  validateSkuParam,
  validateBatchMovementsPayload,
  validateOpnameSheetQuery,
  validateOpnameHistoryQuery,
  validateOpnamePayload,
  validateStockImportCommitPayload,
};
