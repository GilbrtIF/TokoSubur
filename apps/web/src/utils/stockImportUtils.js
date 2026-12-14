const JENIS_LABEL = {
  RESTOCK_IN: 'Restok',
  RETURN_IN: 'Retur',
  DAMAGED_OUT: 'Rusak',
  ADJUSTMENT: 'Penyesuaian',
};

const asArray = (value) => (Array.isArray(value) ? value : []);
const count = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

const summarizeTransfer = (operations, serverSummary = {}) => ({
  total: count(serverSummary.totalRows, operations.length),
  valid: operations.filter((operation) => operation.status === 'valid').length,
  duplicate: operations.filter((operation) => operation.status === 'duplicate').length,
  invalid: operations.filter((operation) => operation.status === 'invalid').length,
  conflict: operations.filter((operation) => operation.status === 'conflict').length,
  movements: operations.filter((operation) => operation.status === 'valid')
    .reduce((total, operation) => total + asArray(operation.movements).length, 0),
});

export const mapStockImportPreview = (data) => {
  const validRows = asArray(data?.validRows);
  const duplicateRows = asArray(data?.duplicateRows);
  const rejectedRows = asArray(data?.rejectedRows);
  const splitRows = asArray(data?.transferOperations?.splitRows);
  const assemblyRows = asArray(data?.transferOperations?.assemblyRows);
  const legacy = {
    total: count(data?.summary?.totalRows,
      validRows.length + duplicateRows.length + rejectedRows.length),
    valid: validRows.length,
    duplicate: duplicateRows.length,
    invalid: rejectedRows.length,
    movements: validRows.length,
  };
  const split = summarizeTransfer(splitRows, data?.transferSummary?.pemecahan);
  const assembly = summarizeTransfer(assemblyRows, data?.transferSummary?.rakitPaket);
  const transferValid = split.valid + assembly.valid;
  const transferDuplicate = split.duplicate + assembly.duplicate;
  const transferRejected = split.invalid + split.conflict + assembly.invalid + assembly.conflict;

  return {
    fileName: data?.fileName || '',
    previewId: data?.previewId || null,
    expiresAt: data?.expiresAt || null,
    totalRead: legacy.total + split.total + assembly.total,
    validCount: legacy.valid + transferValid,
    duplicateCount: legacy.duplicate + transferDuplicate,
    errorCount: legacy.invalid + transferRejected,
    movementCount: legacy.movements + split.movements + assembly.movements,
    transferValidCount: transferValid,
    hasTransfer: Boolean(data?.transferOperations),
    transfer: { splitRows, assemblyRows, split, assembly },
    legacy,
    rows: [
      ...validRows.map((row) => ({
        status: 'valid', date: row.tanggal, name: row.namaProduk || row.sku,
        sku: row.sku, type: JENIS_LABEL[row.jenis] || row.jenis,
        qty: row.qty, message: 'Siap disimpan',
      })),
      ...duplicateRows.map((row) => ({
        status: 'duplicate', date: '-', name: row.rawText || '-',
        sku: `Baris ${row.rowNumber}`, type: '-', qty: '-',
        message: row.reason || 'Sudah tercatat',
      })),
      ...rejectedRows.map((row) => ({
        status: 'error', date: '-', name: row.rawText || '-',
        sku: `Baris ${row.rowNumber}`, type: '-', qty: '-',
        message: row.reason || 'Tidak valid',
      })),
    ],
    raw: data,
  };
};
