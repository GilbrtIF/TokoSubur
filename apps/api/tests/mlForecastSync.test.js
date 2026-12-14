const test = require('node:test');
const assert = require('node:assert/strict');

test('sinkronisasi forecast meneruskan sesi admin dan meminta aktivasi setelah inferensi', async (t) => {
  process.env.ML_SERVICE_URL = 'http://localhost:8000';

  // Modul harus dimuat setelah ML_SERVICE_URL diatur.
  // eslint-disable-next-line global-require
  const client = require('../src/integrations/mlServiceClient');

  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'http://localhost:8000/api/forecasts/sync');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer test-admin');

    const body = JSON.parse(options.body);

    assert.equal(body.aktifkan, true);
    assert.equal(body.ensure_horizon_days_from_today, 35);

    return {
      ok: true,
      text: async () => JSON.stringify({ status: 'success' }),
    };
  });

  assert.equal(
    (await client.syncForecasts('Bearer test-admin')).status,
    'success'
  );
});
