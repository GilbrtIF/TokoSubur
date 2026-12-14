import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('fetchSalesAnalytics memetakan keuntungan bersih per kanal & kategori serta ProfitBarsCard merender margin dan laba', async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  });
  t.after(() => vite.close());

  const apiModule = await vite.ssrLoadModule('/src/services/api.js');
  const api = apiModule.default;

  t.mock.method(api, 'get', async (url) => {
    if (url === '/analytics/sales') {
      return {
        data: {
          status: 'success',
          data: {
            ringkasan: {
              revenue: 289426558,
              qty: 8572,
              transaksi: 1450,
              rataRataPerTransaksi: 199604,
            },
            series: [
              { periode: '2026-10-01', revenue: 100000000, qty: 3000, perKanal: {} },
            ],
            perKanal: [
              { kanal: 'Offline', revenue: 245403100, qty: 7537, persentaseRevenue: 84.79 },
              { kanal: 'Shopee', revenue: 19594280, qty: 439, persentaseRevenue: 6.77 },
            ],
            perKategori: [
              { kategori: 'Insektisida', revenue: 104164511, qty: 2938 },
              { kategori: 'Pupuk', revenue: 63907116, qty: 2527 },
            ],
          },
        },
      };
    }
    if (url === '/analytics/top-products') {
      return { data: { status: 'success', data: { items: [] } } };
    }
    if (url === '/marketplace-metrics/analytics') {
      return {
        data: {
          status: 'success',
          data: {
            marketplace: { impresi: 0, klik: 0, pesanan: 0, ctr: 0, konversi: 0, rows: [] },
            lowConversion: { median: 0, rows: [] },
          },
        },
      };
    }
    if (url === '/analytics/profit/channels') {
      return {
        data: {
          status: 'success',
          data: {
            catatan: 'Margin offline belum dikurangi biaya operasional toko.',
            items: [
              { kanal: 'Offline', labaBersih: 80007372, marginBersihPersen: 32.6 },
              { kanal: 'Shopee', labaBersih: 2370172, marginBersihPersen: 23.32 },
            ],
          },
        },
      };
    }
    if (url === '/analytics/profit/categories') {
      return {
        data: {
          status: 'success',
          data: {
            catatan: 'Margin = laba bersih dibagi omzet.',
            items: [
              { kategori: 'Insektisida', labaBersih: 30546104, marginBersihPersen: 31.96 },
              { kategori: 'Pupuk', labaBersih: 20551154, marginBersihPersen: 34.02 },
            ],
          },
        },
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  });

  const { fetchSalesAnalytics } = await vite.ssrLoadModule(
    '/src/services/salesAnalyticsService.js',
  );
  const { default: ProfitBarsCard } = await vite.ssrLoadModule(
    '/src/components/analytics/ProfitBarsCard.jsx',
  );

  const result = await fetchSalesAnalytics({
    from: '2026-10-01',
    to: '2026-12-31',
  });

  assert.ok(result.channelProfits);
  assert.equal(result.channelProfits.items.length, 2);
  assert.equal(result.channelProfits.items[0].name, 'Offline');
  assert.equal(result.channelProfits.items[0].pct, 32.6);

  assert.ok(result.categoryProfits);
  assert.equal(result.categoryProfits.items.length, 2);
  // Kategori dengan margin tertinggi (Pupuk = 34.02%) harus disorot warna lime #C6F25E
  const pupuk = result.categoryProfits.items.find((item) => item.name === 'Pupuk');
  const insektisida = result.categoryProfits.items.find(
    (item) => item.name === 'Insektisida',
  );
  assert.equal(pupuk.color, '#C6F25E');
  assert.equal(insektisida.color, '#111111');

  const html = renderToStaticMarkup(
    React.createElement(ProfitBarsCard, {
      title: 'Keuntungan Bersih per Kanal',
      subtitle: 'Persentase margin keuntungan di tiap kanal.',
      items: result.channelProfits.items,
      note: result.channelProfits.note,
      testId: 'channel-profit-card',
    }),
  );

  assert.match(html, /Keuntungan Bersih per Kanal/);
  assert.match(html, /Offline/);
  assert.match(html, /32,6%/);
  assert.match(html, /Rp80,0 juta/);
});
