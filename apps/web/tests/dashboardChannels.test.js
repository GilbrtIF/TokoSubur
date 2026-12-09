import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardChannels } from '../src/utils/dashboardChannels.js';
import { monthBounds, shiftMonth } from '../src/utils/monthPeriod.js';

const row = (kanal, revenue) => ({ kanal, revenue });

test('menghitung omzet, perubahan bulanan, dan highlight untuk empat kanal', () => {
  const previous = [row('Offline', 100), row('Tokopedia', 80), row('TikTok Shop', 40), row('Shopee', 50)];
  const october = buildDashboardChannels(
    [row('Offline', 200), row('Tokopedia', 120), row('TikTok Shop', 20), row('Shopee', 0)],
    previous,
  );
  assert.deepEqual(october.map(({ revenue }) => revenue), [200, 120, 20, 0]);
  assert.deepEqual(october.map(({ growthPercent }) => growthPercent), [100, 50, -50, -100]);
  assert.deepEqual(october.filter(({ highlighted }) => highlighted).map(({ name }) => name), ['Offline']);

  const november = buildDashboardChannels(
    [row('Offline', 100), row('Tokopedia', 300), row('TikTok Shop', 30), row('Shopee', 60)],
    [row('Offline', 200), row('Tokopedia', 120), row('TikTok Shop', 20)],
  );
  assert.equal(november.find(({ name }) => name === 'Tokopedia').growthPercent, 150);
  assert.deepEqual(november.filter(({ highlighted }) => highlighted).map(({ name }) => name), ['Tokopedia']);
  assert.equal(november.find(({ name }) => name === 'Shopee').growthPercent, null);
});

test('kanal tanpa transaksi bernilai nol dan hasil seri memakai urutan tetap', () => {
  const empty = buildDashboardChannels([], []);
  assert.deepEqual(empty.map(({ name }) => name), ['Offline', 'Tokopedia', 'TikTok Shop', 'Shopee']);
  assert.ok(empty.every(({ revenue, growthPercent }) => revenue === 0 && growthPercent === null));
  assert.deepEqual(empty.filter(({ highlighted }) => highlighted).map(({ name }) => name), ['Offline']);

  const tied = buildDashboardChannels([row('Tokopedia', 100), row('TikTok Shop', 100)], []);
  assert.deepEqual(tied.filter(({ highlighted }) => highlighted).map(({ name }) => name), ['Tokopedia']);
});

test('bulan pembanding mengikuti kalender dan pergantian tahun', () => {
  assert.deepEqual(monthBounds(shiftMonth('2027-01', -1)), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(monthBounds('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
});
