import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('fetchActiveMonthlyForecasts fallback ke granularitas bulanan periode terakhir bila bulan target kosong', async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  });
  t.after(() => vite.close());

  const apiModule = await vite.ssrLoadModule('/src/services/api.js');
  const api = apiModule.default;

  t.mock.method(api, 'get', async (url, config = {}) => {
    if (url === '/forecasts/models') {
      return {
        data: {
          status: 'success',
          data: {
            modelAktif: { runId: 1, namaModel: 'XGBoost', versiModel: null },
          },
        },
      };
    }
    if (url === '/forecasts') {
      const { sku, from, granularitas } = config.params || {};
      // Harian maupun bulanan untuk 2026-12 kosong
      if (from) {
        return { data: { status: 'success', data: [], meta: { total: 0 } } };
      }
      // Fallback bulanan tanpa filter tanggal -> kembalikan 2026-11-01
      if (granularitas === 'bulanan') {
        return {
          data: {
            status: 'success',
            data: [
              {
                sku,
                nama: `Produk ${sku}`,
                satuanStok: 'unit',
                periode: '2026-11-01',
                qtyPrediksi: sku === 'AGT' ? 48 : 32,
                qtyBawah: null,
                qtyAtas: null,
              },
            ],
            meta: { total: 1 },
          },
        };
      }
    }
    throw new Error(`Unexpected call: ${url}`);
  });

  const { currentForecastMonth, fetchActiveMonthlyForecasts } = await vite.ssrLoadModule(
    '/src/services/forecastService.js',
  );

  // Target 1 bulan ke depan: Nov 2026 -> Des 2026, Des 2026 -> Jan 2027
  assert.equal(currentForecastMonth(new Date('2026-11-15T05:00:00Z')), '2026-12');
  assert.equal(currentForecastMonth(new Date('2026-12-20T05:00:00Z')), '2027-01');

  const result = await fetchActiveMonthlyForecasts({
    skus: ['AGT', 'AGB'],
    month: '2027-01',
  });

  assert.equal(result.resolvedMonth, '2026-11');
  assert.equal(result.isFallbackPeriod, true);
  assert.equal(result.granularitas, 'bulanan');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].sku, 'AGT');
  assert.equal(result.items[0].qtyPrediksi, 48);
  assert.equal(result.items[1].sku, 'AGB');
  assert.equal(result.items[1].qtyPrediksi, 32);
});
