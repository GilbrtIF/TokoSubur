const stockRepository = require('../../repositories/stockRepository');

const InvariantError = require('../../exceptions/invariantError');
const NotFoundError = require('../../exceptions/notFoundError');
const AuthenticationError = require('../../exceptions/authenticationError');

const {
  validateStockImportPreviewData,
} = require('../../validators/stockImportPreviewValidator');

const {
  MAX_SUMBER_LENGTH,
  isValidIsoDate,
} = require('../stockHelpers');

const {
  splitDuplicateImportRows,
} = require('./stockImportDeduplicationService');

const {
  revalidateTransferProducts,
  classifyTransferDuplicates,
  simulateTransferStock,
} = require('./stockImportTransferService');

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validateTransferPreview = (previewData) => {
  if (!Object.hasOwn(previewData, 'transferOperations')) return null;
  const transfer = previewData.transferOperations;
  if (!isRecord(transfer) || !Array.isArray(transfer.splitRows) ||
    !Array.isArray(transfer.assemblyRows)) {
    throw new InvariantError('Struktur operasi transfer pada preview tidak valid');
  }
  const seenSources = new Set();
  const checkOperation = (operation, sheetName, operationType) => {
    if (!isRecord(operation) || !isRecord(operation.source) ||
      operation.source.sheetName !== sheetName ||
      !Number.isSafeInteger(operation.source.rowNumber) || operation.source.rowNumber < 1 ||
      operation.operationType !== operationType ||
      !['valid', 'invalid', 'duplicate', 'conflict'].includes(operation.status) ||
      !['valid', 'invalid', 'duplicate'].includes(operation.fastApiStatus) ||
      (operation.status === 'valid' && operation.fastApiStatus !== 'valid') ||
      !isRecord(operation.values) || typeof operation.values.tanggal !== 'string' ||
      !isRecord(operation.rawValues) || !Array.isArray(operation.movements) ||
      !Array.isArray(operation.errors) || !Array.isArray(operation.warnings) ||
      !Array.isArray(operation.suggestions) ||
      (operation.status === 'valid' && operation.movements.length === 0) ||
      operation.movements.some((movement) => !isRecord(movement) ||
        !isValidIsoDate(movement.tanggal) ||
        typeof movement.sku !== 'string' || !movement.sku.trim() ||
        !['SPLIT_OUT', 'SPLIT_IN', 'ASSEMBLE_OUT', 'ASSEMBLE_IN'].includes(movement.jenis) ||
        !Number.isFinite(movement.qty) || movement.qty === 0 ||
        typeof movement.catatan !== 'string' || movement.catatan.length > MAX_SUMBER_LENGTH)) {
      throw new InvariantError(`Operasi ${sheetName} pada preview tidak valid`);
    }
    const sourceKey = `${sheetName}:${operation.source.rowNumber}`;
    if (seenSources.has(sourceKey)) throw new InvariantError(`Baris sumber ${sourceKey} berulang`);
    seenSources.add(sourceKey);
    return structuredClone(operation);
  };
  return [
    ...transfer.splitRows.map((operation) => checkOperation(operation, 'Pemecahan', 'SPLIT')),
    ...transfer.assemblyRows.map((operation) => checkOperation(operation, 'Rakit Paket', 'ASSEMBLE')),
  ];
};

const transferRejectedRow = (operation) => {
  const values = operation.rawValues || operation.values;
  const details = operation.operationType === 'SPLIT'
    ? `SKU_INDUK=${values.sku_induk || values.barang_induk || operation.values.sku_induk || ''} | SKU_HASIL=${values.sku_hasil || operation.values.sku_hasil || ''} | JUMLAH=${values.jumlah_kemasan || operation.values.jumlah_kemasan || ''}`
    : `SKU_PAKET=${values.sku_paket || operation.values.sku_paket || ''} | JUMLAH=${values.jumlah_paket || operation.values.jumlah_paket || ''}`;
  return {
    rowNumber: operation.source.rowNumber,
    rawText: `[${operation.source.sheetName}] ${details}`,
    reason: operation.reason || operation.errors.map((error) => error.message).join('; ') || 'Operasi transfer tidak valid',
  };
};

const commitMultiSheetStockImport = async (preview, client, importedBy, operations) => {
  const data = preview.preview_data;
  if (!Array.isArray(data.validRows) || !Array.isArray(data.duplicateRows) ||
    !Array.isArray(data.rejectedRows)) {
    throw new InvariantError('Struktur baris Masuk Keluar pada preview tidak valid');
  }
  const { fileName, duplicateCount, validRows, rejectedRows } =
    validateStockImportPreviewData(data, { allowEmpty: true });
  const sourceLegacyTotal = validRows.length + duplicateCount + rejectedRows.length;
  const sourceTotal = sourceLegacyTotal + operations.length;

  const lockRows = [
    ...validRows,
    ...operations.filter((operation) => operation.status === 'valid')
      .flatMap((operation) => operation.movements),
  ];
  await stockRepository.lockStockImportMovements(lockRows, client);

  if (validRows.length > 0) {
    const products = await stockRepository.findProductsBySkus(
      [...new Set(validRows.map((row) => row.sku))], client);
    const productMap = new Map(products.map((product) => [product.sku, product]));
    validRows.forEach((row) => {
      const product = productMap.get(row.sku);
      if (!product) throw new NotFoundError(`Produk dengan SKU ${row.sku} tidak ditemukan`);
      if (!product.is_active) throw new InvariantError(`Produk ${row.sku} sudah nonaktif (discontinue)`);
    });
  }
  await revalidateTransferProducts(operations, client);
  const { uniqueRows, duplicateRows } = await splitDuplicateImportRows(validRows, client);
  await classifyTransferDuplicates(operations, client);
  await simulateTransferStock(operations, uniqueRows, rejectedRows, client);

  const acceptedTransfers = operations.filter((operation) => operation.status === 'valid');
  const transferDuplicates = operations.filter((operation) => operation.status === 'duplicate');
  const transferRejected = operations.filter((operation) =>
    operation.status === 'invalid' || operation.status === 'conflict');
  const movementRows = [
    ...uniqueRows,
    ...acceptedTransfers.flatMap((operation) => operation.movements.map((movement) => ({
      ...movement,
      rowNumber: operation.source.rowNumber,
      refSuffix: `${operation.operationType}-${operation.source.rowNumber}`,
    }))),
  ];
  const allRejected = [...rejectedRows, ...transferRejected.map(transferRejectedRow)];
  const totalDuplicate = duplicateCount + duplicateRows.length + transferDuplicates.length;
  const newRowCount = uniqueRows.length + acceptedTransfers.length;
  if (newRowCount + totalDuplicate + allRejected.length !== sourceTotal) {
    throw new InvariantError('Perhitungan baris sumber import stok tidak konsisten');
  }
  const { batch, insertedMovements } = await stockRepository.insertStockImportBatch({
    fileName,
    totalRows: sourceTotal,
    validRows: movementRows,
    newRowCount,
    duplicateCount: totalDuplicate,
    rejectedRows: allRejected,
    importedBy: importedBy || preview.requested_by_username,
  }, client);
  return {
    batch: {
      batchId: Number(batch.batch_id),
      jenisImpor: batch.jenis_impor,
      berkas: batch.nama_berkas,
      barisTotal: Number(batch.baris_total),
      barisBaru: Number(batch.baris_baru),
      barisDuplikat: Number(batch.baris_duplikat),
      barisDitolak: Number(batch.baris_ditolak),
      status: batch.status,
      diimporOleh: batch.diimpor_oleh,
      diimporPada: batch.diimpor_pada,
    },
    insertedCount: insertedMovements.length,
    insertedSourceRows: newRowCount,
    insertedTransferOperations: acceptedTransfers.length,
    skippedDuplicateCount: duplicateRows.length,
    transferDuplicateCount: transferDuplicates.length,
    rejectedLoggedCount: allRejected.length,
  };
};



/**
 * Menyimpan import stok berdasarkan preview yang sudah tersimpan
 * di PostgreSQL.
 *
 * Browser hanya mengirim previewId.
 * Seluruh data import diambil dari preview_data JSONB.
 */
const commitStockImport = async ({
  previewId,
  requestedByUserId,
  importedBy,
}) => {
  const userId = Number(requestedByUserId);

  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new AuthenticationError(
      'Sesi pengguna tidak valid. Silakan login kembali.'
    );
  }

  return stockRepository.withStockImportPreviewTransaction(
    {
      previewId,
      requestedByUserId: userId,
    },
    async (preview, client) => {
      const operations = isRecord(preview.preview_data)
        ? validateTransferPreview(preview.preview_data) : null;
      if (operations && operations.length > 0) {
        return commitMultiSheetStockImport(preview, client, importedBy, operations);
      }
      // Tahap 1: Validasi data preview dari PostgreSQL.
      const {
        fileName,
        duplicateCount,
        validRows,
        rejectedRows,
      } = validateStockImportPreviewData(preview.preview_data);

      // Tahap 2: Periksa ulang keberadaan dan status produk.
      // Gunakan koneksi transaksi yang sama.
      if (validRows.length > 0) {
        const skus = [
          ...new Set(validRows.map((row) => row.sku)),
        ];

        const products = await stockRepository.findProductsBySkus(
          skus,
          client
        );

        const productMap = new Map(
          products.map((product) => [
            product.sku,
            product,
          ])
        );

        validRows.forEach((row) => {
          const product = productMap.get(row.sku);

          if (!product) {
            throw new NotFoundError(
              `Produk dengan SKU ${row.sku} tidak ditemukan`
            );
          }

          if (!product.is_active) {
            throw new InvariantError(
              `Produk ${row.sku} sudah nonaktif (discontinue)`
            );
          }
        });
      }

      // Tahap 3: Kunci kombinasi tanggal dan SKU.
      // Semua commit import yang menggunakan kombinasi sama
      // harus menunggu sampai transaksi sebelumnya selesai.
      await stockRepository.lockStockImportMovements(
        validRows,
        client
      );

      // Tahap 4: Periksa ulang duplikat setelah memperoleh lock.
      const {
        uniqueRows,
        duplicateRows,
      } = await splitDuplicateImportRows(validRows, client);

      const totalDuplicate =
        duplicateCount + duplicateRows.length;

      // Pertahankan perilaku commit sebelumnya.
      if (uniqueRows.length === 0 && validRows.length > 0) {
        throw new InvariantError(
          'Semua baris valid sudah tercatat sebelumnya, tidak ada data baru untuk disimpan'
        );
      }

      // Tahap 4: Hitung total baris yang akan dicatat.
      const totalRows =
        uniqueRows.length +
        totalDuplicate +
        rejectedRows.length;

      // Tahap 5: Simpan batch dan mutasi stok.
      // Fungsi ini tidak membuka transaksi baru.
      const {
        batch,
        insertedMovements,
      } = await stockRepository.insertStockImportBatch(
        {
          fileName,
          totalRows,
          validRows: uniqueRows,
          duplicateCount: totalDuplicate,
          rejectedRows,
          importedBy:
            importedBy || preview.requested_by_username,
        },
        client
      );

      // Tahap 6: Kembalikan format respons lama.
      // Penandaan consumed_at dilakukan oleh
      // withStockImportPreviewTransaction setelah callback ini berhasil.
      return {
        batch: {
          batchId: Number(batch.batch_id),
          jenisImpor: batch.jenis_impor,
          berkas: batch.nama_berkas,
          barisTotal: Number(batch.baris_total),
          barisBaru: Number(batch.baris_baru),
          barisDuplikat: Number(batch.baris_duplikat),
          barisDitolak: Number(batch.baris_ditolak),
          status: batch.status,
          diimporOleh: batch.diimpor_oleh,
          diimporPada: batch.diimpor_pada,
        },
        insertedCount: insertedMovements.length,
        skippedDuplicateCount: duplicateRows.length,
        rejectedLoggedCount: rejectedRows.length,
      };
    }
  );
};

module.exports = {
  commitStockImport,
};