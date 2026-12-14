import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { mapStockImportPreview } from '../src/utils/stockImportUtils.js';

test('komponen menampilkan tiga sheet, seluruh status, warning, dan kaki mutasi', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const Component = (await server.ssrLoadModule(
      '/src/components/inventory/StockImportTransferPreview.jsx')).default;
    const split = (status, rowNumber, extras = {}) => ({
      source: { sheetName: 'Pemecahan', rowNumber }, operationType: 'SPLIT', status,
      values: { tanggal: '2026-12-04', sku_induk: 'INDUK', sku_hasil: 'HASIL',
        jumlah_kemasan: 2 },
      movements: [{ sku: 'INDUK', jenis: 'SPLIT_OUT', qty: -4 },
        { sku: 'HASIL', jenis: 'SPLIT_IN', qty: 2 }],
      errors: [], warnings: [], suggestions: [], ...extras,
    });
    const preview = mapStockImportPreview({
      summary: { totalRows: 0 }, validRows: [], duplicateRows: [], rejectedRows: [],
      transferOperations: {
        splitRows: [split('valid', 2, { warnings: [{ message: 'Periksa bahan' }],
          suggestions: [{ message: 'Cek label' }] }), split('conflict', 3,
          { reason: 'Sebagian mutasi cocok' }), split('invalid', 4,
          { errors: [{ message: 'SKU tidak aktif' }] })],
        assemblyRows: [{ source: { sheetName: 'Rakit Paket', rowNumber: 2 },
          operationType: 'ASSEMBLE', status: 'duplicate',
          values: { tanggal: '2026-12-04', sku_paket: 'PAKET', jumlah_paket: 2 },
          movements: [{ sku: 'KOMP', jenis: 'ASSEMBLE_OUT', qty: -6 },
            { sku: 'PAKET', jenis: 'ASSEMBLE_IN', qty: 2 }],
          errors: [], warnings: [], suggestions: [] }],
      },
    });
    const html = renderToStaticMarkup(React.createElement(Component, { preview }));
    ['Masuk Keluar', 'Pemecahan', 'Rakit Paket', 'Valid', 'Tidak valid',
      'Duplikat', 'Konflik', 'Peringatan', 'Periksa bahan', 'Cek label',
      'SPLIT_OUT', 'SPLIT_IN', 'ASSEMBLE_OUT', 'ASSEMBLE_IN'].forEach((text) => {
      assert.ok(html.includes(text), `Teks ${text} tidak terlihat`);
    });
    assert.match(html, /<details/);
  } finally {
    await server.close();
  }
});

test('modal import yang sudah ada memandu tiga sheet tanpa menghilangkan alur legacy', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const Component = (await server.ssrLoadModule(
      '/src/components/inventory/StockImportTab.jsx')).default;
    const html = renderToStaticMarkup(React.createElement(Component, {
      onClose: () => undefined,
    }));
    assert.match(html, /Masuk Keluar/);
    assert.match(html, /Pemecahan/);
    assert.match(html, /Rakit Paket/);
    assert.match(html, /CSV/);
    assert.doesNotMatch(html, /Biarkan kosong pada impor ini/);
  } finally {
    await server.close();
  }
});
