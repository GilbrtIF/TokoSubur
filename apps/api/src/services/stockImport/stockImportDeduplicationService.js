const stockRepository = require('../../repositories/stockRepository');
const { round2 } = require('../stockHelpers');

const IMPORT_REF_PREFIX = 'IMPORT-';
const IMPORT_DEFAULT_SUMBER_PREFIX = 'Import Berkas (';

const movementFingerprint = ({ tanggal, sku, jenis, qty, note }) =>
  `${tanggal}|${sku}|${jenis}|${round2(qty)}|${String(note || '')
    .trim()
    .toLowerCase()}`;

// Baris import tanpa catatan disimpan dengan sumber default.
// Sumber default dianggap sebagai catatan kosong agar upload ulang
// berkas yang sama tetap terdeteksi sebagai duplikat.
const noteFromStoredMovement = (movement) => {
  const ref = String(movement.ref || '');
  const sumber = String(movement.sumber || '');

  if (
    ref.startsWith(IMPORT_REF_PREFIX) &&
    sumber.startsWith(IMPORT_DEFAULT_SUMBER_PREFIX)
  ) {
    return '';
  }

  return sumber;
};

/**
 * Memisahkan baris import menjadi baris unik dan duplikat.
 *
 * Pemeriksaan dilakukan terhadap:
 * 1. Duplikat dalam file yang sama.
 * 2. Mutasi yang sudah tersimpan di database.
 *
 * executor digunakan agar fungsi dapat berjalan di dalam
 * transaksi database ketika proses commit.
 */
const splitDuplicateImportRows = async (rows, executor) => {
  if (rows.length === 0) {
    return { uniqueRows: [], duplicateRows: [] };
  }

  const dates = rows.map((row) => row.tanggal).sort();

  const existingMovements =
    await stockRepository.findExistingStockMovementsForDedup(
      {
        minDate: dates[0],
        maxDate: dates[dates.length - 1],
        skus: [...new Set(rows.map((row) => row.sku))],
      },
      executor
    );

  const dbFingerprints = new Set(
    existingMovements.map((movement) =>
      movementFingerprint({
        ...movement,
        note: noteFromStoredMovement(movement),
      })
    )
  );

  const fileFingerprints = new Set();
  const uniqueRows = [];
  const duplicateRows = [];

  rows.forEach((row) => {
    const fingerprint = movementFingerprint({
      ...row,
      note: row.catatan,
    });

    if (fileFingerprints.has(fingerprint)) {
      duplicateRows.push({
        row,
        reason: 'Baris duplikat di dalam berkas yang sama',
      });
    } else if (dbFingerprints.has(fingerprint)) {
      duplicateRows.push({
        row,
        reason: 'Mutasi identik sudah tercatat di database',
      });
    } else {
      fileFingerprints.add(fingerprint);
      uniqueRows.push(row);
    }
  });

  return { uniqueRows, duplicateRows };
};

const transferFingerprint = (movement) =>
  movementFingerprint({
    ...movement,
    note: movement.catatan,
  });

const storedTransferFingerprint = (movement) =>
  movementFingerprint({
    ...movement,
    note: noteFromStoredMovement(movement),
  });

module.exports = {
  movementFingerprint,
  noteFromStoredMovement,
  splitDuplicateImportRows,
  transferFingerprint,
  storedTransferFingerprint,
};