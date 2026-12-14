const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DATA_PROCESSING_SERVICE_URL = 'http://127.0.0.1:8000';
process.env.DATA_PROCESSING_SERVICE_API_KEY = 'test-internal-key';
const client = require('../src/integrations/dataProcessingClient');

const file = { originalname: 'metrics.csv', buffer: Buffer.from('Periode Mulai,Impresi\n2026-11-01,0') };

test('multipart mengirim kanal dan file dengan kunci internal ke endpoint FastAPI', async (t) => {
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:8000/api/v1/marketplace-metrics/preview');
    assert.equal(options.headers['X-Internal-API-Key'], 'test-internal-key');
    assert.equal(options.body.get('kanal'), 'Shopee');
    assert.equal(await options.body.get('file').text(), file.buffer.toString());
    return { ok: true, text: async () => JSON.stringify({ summary: {}, rows: [] }) };
  });
  assert.deepEqual((await client.previewMarketplaceMetrics(file, 'Shopee')).rows, []);
});

test('pesan validasi 422 diteruskan dan respons valid yang tidak lengkap ditolak', async (t) => {
  const fetchMock = t.mock.method(global, 'fetch', async () => ({ ok: false, status: 422,
    text: async () => JSON.stringify({ detail: { code: 'EMPTY_DATA', message: 'Berkas tidak memiliki baris data.' } }),
  }));
  await assert.rejects(client.previewMarketplaceMetrics(file, 'Shopee'), /Berkas tidak memiliki baris data/);
  fetchMock.mock.mockImplementation(async () => ({ ok: true,
    text: async () => JSON.stringify({ summary: {}, rows: [{ status: 'valid', rowNumber: 2, values: {} }] }),
  }));
  await assert.rejects(client.previewMarketplaceMetrics(file, 'Shopee'), /Format respons/);
});
