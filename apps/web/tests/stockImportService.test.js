import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('service mengirim workbook ke Express dan commit hanya dengan previewId', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const api = (await server.ssrLoadModule('/src/services/api.js')).default;
    const service = await server.ssrLoadModule('/src/services/stockImportService.js');
    const calls = [];
    const originalPost = api.post;
    api.post = async (...args) => {
      calls.push(args);
      if (args[0] === '/stocks/import/preview') return { data: { status: 'success', data: {
        fileName: 'stok.xlsx', previewId: 'preview-123', expiresAt: '2026-12-13T12:00:00Z',
        summary: { totalRows: 0, readyCount: 0, duplicateCount: 0, errorCount: 0 },
        validRows: [], duplicateRows: [], rejectedRows: [],
        transferOperations: { splitRows: [{ status: 'valid', movements: [
          { jenis: 'SPLIT_OUT' }, { jenis: 'SPLIT_IN' },
        ] }], assemblyRows: [] },
      } } };
      return { data: { status: 'success', data: { insertedCount: 2,
        batch: { batchId: 1 } } } };
    };
    try {
      const file = new Blob(['workbook'], { type: 'application/octet-stream' });
      const preview = await service.previewStockFile(file);
      assert.equal(calls[0][0], '/stocks/import/preview');
      assert.ok(calls[0][1] instanceof FormData);
      assert.ok(calls[0][1].get('file'));
      assert.equal(preview.validCount, 1);
      assert.equal(preview.movementCount, 2);

      const result = await service.saveStockImport({ preview });
      assert.deepEqual(calls[1], ['/stocks/import/commit', { previewId: 'preview-123' }]);
      assert.equal(result.data.insertedCount, 2);
      await assert.rejects(service.saveStockImport({ preview: {} }), /ID preview/);
      assert.equal(calls.length, 2);
    } finally {
      api.post = originalPost;
    }
  } finally {
    await server.close();
  }
});

test('pesan error HTTP stok aman untuk ditampilkan', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const { getErrorMessage } = await server.ssrLoadModule('/src/services/stockImportService.js');
    assert.match(getErrorMessage({ response: { status: 422, data: { message: 'Kolom Qty salah' } } }), /Qty/);
    assert.match(getErrorMessage({ response: { status: 410 } }), /kedaluwarsa/);
    assert.doesNotMatch(getErrorMessage({ response: { status: 500,
      data: { message: 'internal database password' } } }), /password/);
    assert.match(getErrorMessage({ code: 'ERR_NETWORK' }), /terhubung/);
  } finally {
    await server.close();
  }
});
