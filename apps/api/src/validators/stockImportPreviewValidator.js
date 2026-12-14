const { InvariantError } = require('../exceptions');

const {
  parseDateString,
  validateSkuParam,
  parseOptionalText,
} = require('./helpers/stockValidationHelpers');

const MAX_NOTE_LENGTH = 200;

const IMPORT_MOVEMENT_ALIASES = {
  restok: 'RESTOCK_IN',
  restock_in: 'RESTOCK_IN',
  retur: 'RETURN_IN',
  return_in: 'RETURN_IN',
  rusak: 'DAMAGED_OUT',
  damaged_out: 'DAMAGED_OUT',
  penyesuaian: 'ADJUSTMENT',
  adjustment: 'ADJUSTMENT',
};

/**
 * Memvalidasi data preview yang diambil dari PostgreSQL.
 *
 * Fungsi ini bukan untuk memvalidasi request browser.
 * Data sumbernya adalah preview_data JSONB yang tersimpan
 * melalui stockRepository.saveStockImportPreview().
 */
const validateStockImportPreviewData = (
  body = {},
  { allowEmpty = false } = {}
) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new InvariantError('Data preview import harus berupa objek JSON');
  }

  const fileName = parseOptionalText(body.fileName, 'fileName', 200);

  if (!fileName) {
    throw new InvariantError('fileName wajib diisi');
  }

  const validRows = Array.isArray(body.validRows)
    ? body.validRows
    : [];

  const rejectedRows = Array.isArray(body.rejectedRows)
    ? body.rejectedRows
    : [];

  // Preview terbaru menyimpan duplicateCount di dalam summary.
  // Fallback ke duplicateCount langsung untuk kompatibilitas data lama.
  let rawDuplicateCount = 0;

  if (
    body.duplicateCount !== undefined &&
    body.duplicateCount !== null
  ) {
    rawDuplicateCount = body.duplicateCount;
  } else if (
    body.summary &&
    body.summary.duplicateCount !== undefined
  ) {
    rawDuplicateCount = body.summary.duplicateCount;
  }

  const duplicateCount = Number(rawDuplicateCount);

  if (!Number.isInteger(duplicateCount) || duplicateCount < 0) {
    throw new InvariantError('duplicateCount harus bilangan bulat minimal 0');
  }

  if (
    !allowEmpty &&
    validRows.length === 0 &&
    rejectedRows.length === 0 &&
    duplicateCount === 0
  ) {
    throw new InvariantError('Tidak ada baris data import untuk diproses');
  }

  const sanitizedValidRows = validRows.map((raw, index) => {
    const label = `validRows[${index}]`;

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new InvariantError(`${label} harus berupa objek`);
    }

    if (
      raw.tanggal === undefined ||
      raw.tanggal === null ||
      raw.tanggal === ''
    ) {
      throw new InvariantError(`${label}.tanggal wajib diisi`);
    }

    const tanggal = parseDateString(raw.tanggal, `${label}.tanggal`);
    const sku = validateSkuParam(raw.sku, `${label}.sku`);

    if (typeof raw.jenis !== 'string' || raw.jenis.trim() === '') {
      throw new InvariantError(`${label}.jenis wajib diisi`);
    }

    const normalizedJenis =
      IMPORT_MOVEMENT_ALIASES[raw.jenis.trim().toLowerCase()];

    if (!normalizedJenis) {
      throw new InvariantError(
        `${label}.jenis tidak valid untuk import stok`
      );
    }

    const qty = Number(raw.qty);

    if (!Number.isFinite(qty) || qty === 0) {
      throw new InvariantError(`${label}.qty tidak valid`);
    }

    if (normalizedJenis === 'DAMAGED_OUT' && qty > 0) {
      throw new InvariantError(
        `${label}.qty untuk DAMAGED_OUT harus bernilai negatif`
      );
    }

    if (
      (normalizedJenis === 'RESTOCK_IN' ||
        normalizedJenis === 'RETURN_IN') &&
      qty <= 0
    ) {
      throw new InvariantError(
        `${label}.qty untuk ${normalizedJenis} harus lebih dari 0`
      );
    }

    const catatan = parseOptionalText(
      raw.catatan,
      `${label}.catatan`,
      MAX_NOTE_LENGTH
    );

    const rowNumber =
      raw.rowNumber !== undefined && raw.rowNumber !== null
        ? Number(raw.rowNumber)
        : index + 2;

    return {
      rowNumber:
        Number.isInteger(rowNumber) && rowNumber > 0
          ? rowNumber
          : index + 2,
      tanggal,
      sku,
      jenis: normalizedJenis,
      qty,
      catatan,
    };
  });

  const sanitizedRejectedRows = rejectedRows.map((raw, index) => {
    const label = `rejectedRows[${index}]`;

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new InvariantError(`${label} harus berupa objek`);
    }

    const rowNumber =
      raw.rowNumber !== undefined && raw.rowNumber !== null
        ? Number(raw.rowNumber)
        : index + 2;

    const rawText =
      parseOptionalText(raw.rawText, `${label}.rawText`, 500) || '-';

    const reason =
      parseOptionalText(raw.reason, `${label}.reason`, 300) ||
      'Baris tidak valid';

    return {
      rowNumber:
        Number.isInteger(rowNumber) && rowNumber > 0
          ? rowNumber
          : index + 2,
      rawText,
      reason,
    };
  });

  return {
    fileName,
    duplicateCount,
    validRows: sanitizedValidRows,
    rejectedRows: sanitizedRejectedRows,
  };
};

module.exports = {
  validateStockImportPreviewData,
};