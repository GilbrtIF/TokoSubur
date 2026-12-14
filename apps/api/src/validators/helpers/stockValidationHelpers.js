const { InvariantError } = require('../../exceptions');

const MAX_SKU_LENGTH = 30;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const ensureSingleString = (value, fieldName) => {
  if (Array.isArray(value)) {
    throw new InvariantError(
      `${fieldName} harus berupa teks tunggal, tidak boleh berulang atau array`
    );
  }

  if (typeof value !== 'string') {
    throw new InvariantError(`${fieldName} harus berupa teks`);
  }
};

const validateSkuParam = (rawSku, fieldName = 'sku') => {
  ensureSingleString(rawSku, fieldName);

  const trimmed = rawSku.trim();

  if (trimmed === '' || trimmed.length > MAX_SKU_LENGTH) {
    throw new InvariantError(
      `${fieldName} wajib diisi dan maksimal ${MAX_SKU_LENGTH} karakter`
    );
  }

  return trimmed;
};

const parseDateString = (raw, fieldName = 'tanggal') => {
  if (raw === undefined || raw === null || raw === '') {
    return new Date().toISOString().slice(0, 10);
  }

  ensureSingleString(raw, fieldName);

  const trimmed = raw.trim();

  if (!DATE_PATTERN.test(trimmed)) {
    throw new InvariantError(`${fieldName} harus berformat YYYY-MM-DD`);
  }

  const parsedDate = new Date(`${trimmed}T00:00:00Z`);

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== trimmed
  ) {
    throw new InvariantError(`${fieldName} tidak valid`);
  }

  return trimmed;
};

const parseOptionalText = (raw, fieldName, maxLength) => {
  if (raw === undefined || raw === null) {
    return null;
  }

  ensureSingleString(raw, fieldName);

  const trimmed = raw.trim();

  if (trimmed === '') {
    return null;
  }

  if (trimmed.length > maxLength) {
    throw new InvariantError(`${fieldName} maksimal ${maxLength} karakter`);
  }

  return trimmed;
};

module.exports = {
  ensureSingleString,
  validateSkuParam,
  parseDateString,
  parseOptionalText,
};