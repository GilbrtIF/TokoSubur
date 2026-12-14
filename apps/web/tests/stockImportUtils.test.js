import test from 'node:test';
import assert from 'node:assert/strict';
import { mapStockImportPreview } from '../src/utils/stockImportUtils.js';

const operation = (status, movements = []) => ({
  source: { sheetName: 'Pemecahan', rowNumber: 2 },
  operationType: 'SPLIT', status, movements,
});

test('ringkasan tiga sheet menghitung sumber terpisah dari record mutasi', () => {
  const preview = mapStockImportPreview({
    fileName: 'stok.xlsx', previewId: 'preview-1', expiresAt: '2026-12-13T12:00:00Z',
    summary: { totalRows: 2, readyCount: 1, duplicateCount: 1, errorCount: 0 },
    validRows: [{ tanggal: '2026-12-04', sku: 'A', jenis: 'RESTOCK_IN', qty: 5 }],
    duplicateRows: [{ rowNumber: 3, rawText: 'duplikat', reason: 'Sudah ada' }],
    rejectedRows: [],
    transferOperations: {
      splitRows: [operation('valid', [{ jenis: 'SPLIT_OUT' }, { jenis: 'SPLIT_IN' }]),
        operation('conflict', [{ jenis: 'SPLIT_OUT' }])],
      assemblyRows: [operation('valid', [{ jenis: 'ASSEMBLE_OUT' },
        { jenis: 'ASSEMBLE_OUT' }, { jenis: 'ASSEMBLE_IN' }]),
      operation('duplicate'), operation('invalid')],
    },
    transferSummary: { pemecahan: { totalRows: 2 }, rakitPaket: { totalRows: 3 } },
  });
  assert.equal(preview.totalRead, 7);
  assert.equal(preview.validCount, 3);
  assert.equal(preview.duplicateCount, 2);
  assert.equal(preview.errorCount, 2);
  assert.equal(preview.movementCount, 6);
  assert.equal(preview.transferValidCount, 2);
  assert.equal(preview.transfer.split.conflict, 1);
  assert.equal(preview.transfer.assembly.invalid, 1);
  assert.equal(preview.previewId, 'preview-1');
  assert.equal(preview.rows.length, 2);
});

test('preview legacy tanpa transfer tetap dapat dibaca', () => {
  const preview = mapStockImportPreview({
    summary: { totalRows: 1, readyCount: 0, duplicateCount: 0, errorCount: 1 },
    validRows: [], duplicateRows: [],
    rejectedRows: [{ rowNumber: 2, rawText: 'salah', reason: 'Qty invalid' }],
  });
  assert.equal(preview.hasTransfer, false);
  assert.equal(preview.totalRead, 1);
  assert.equal(preview.errorCount, 1);
  assert.equal(preview.movementCount, 0);
  assert.equal(preview.rows[0].message, 'Qty invalid');
});
