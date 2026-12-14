const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/tokosubur_test';
process.env.JWT_SECRET ||= 'test_jwt_secret_for_unit_tests_only';
process.env.ML_SERVICE_URL = 'http://ml-analytics.local:8000';
process.env.SERVICE_API_KEY = 'secret-internal-key';

const analyticsService = require('../src/services/analyticsService');
const { validateMarketplaceAnalyticsQuery } = require('../src/validators/analyticsValidator');

test('profit per kanal & per kategori memanggil FastAPI /sales/kanal dan /sales/kategori dengan rentang YYYY-MM', async (t) => {
  const calls = [];
  t.mock.method(global, 'fetch', async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers || {} });

    if (String(url).includes('/sales/kanal')) {
      return new Response(
        JSON.stringify({
          periode: { mulai: '2026-10', akhir: '2026-12' },
          catatan_laba: 'Margin offline belum dikurangi biaya operasional toko.',
          kanal: [
            {
              kanal: 'Offline',
              omzet: 245403100,
              unit: 7537,
              porsi_omzet_persen: 84.79,
              porsi_unit_persen: 87.93,
              laba_bersih: 80007372,
              margin_bersih_persen: 32.6,
            },
            {
              kanal: 'Shopee',
              omzet: 19594280,
              unit: 439,
              porsi_omzet_persen: 6.77,
              porsi_unit_persen: 5.12,
              laba_bersih: 2370172,
              margin_bersih_persen: 23.32,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        periode: { mulai: '2026-10', akhir: '2026-12' },
        catatan_laba: 'Margin = laba bersih dibagi omzet.',
        kategori: [
          {
            kategori: 'Pupuk',
            omzet: 63907116,
            unit: 2527,
            porsi_omzet_persen: 22.08,
            laba_bersih: 20551154,
            margin_bersih_persen: 34.02,
          },
          {
            kategori: 'Kosong',
            omzet: 0,
            unit: 0,
            porsi_omzet_persen: 0,
            laba_bersih: 0,
            margin_bersih_persen: null,
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  const range = validateMarketplaceAnalyticsQuery({
    from: '2026-10-01',
    to: '2026-12-31',
  });

  const channelResult = await analyticsService.getChannelProfitAnalytics(range);
  const categoryResult = await analyticsService.getCategoryProfitAnalytics(range);

  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].url,
    'http://ml-analytics.local:8000/sales/kanal?mulai=2026-10&akhir=2026-12'
  );
  assert.equal(
    calls[1].url,
    'http://ml-analytics.local:8000/sales/kategori?mulai=2026-10&akhir=2026-12'
  );

  assert.equal(channelResult.items.length, 2);
  assert.equal(channelResult.items[0].kanal, 'Offline');
  assert.equal(channelResult.items[0].labaBersih, 80007372);
  assert.equal(channelResult.items[0].marginBersihPersen, 32.6);
  assert.equal(
    channelResult.catatan,
    'Margin offline belum dikurangi biaya operasional toko.'
  );

  assert.equal(categoryResult.items.length, 2);
  assert.equal(categoryResult.items[0].kategori, 'Pupuk');
  assert.equal(categoryResult.items[0].marginBersihPersen, 34.02);
  assert.equal(categoryResult.items[1].marginBersihPersen, 0);
});
