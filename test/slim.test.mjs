import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { forPhones } from '../src/slim.js';

test('forPhones: leaves out only what the builds read, and changes nothing in the original', () => {
  const full = { today: '2026-12-21', ensemble: { byId: {} }, resorts: [
    { id: 'alta', snowLog: [1], forecastLog: [2], forecast: { days: [3], next72By: { nws: 1 }, method: 4, hours: { from: 1 } } },
    { id: 'closed', forecast: null },
  ] };
  const before = JSON.stringify(full);
  assert.deepEqual(forPhones(full), { today: '2026-12-21', resorts: [
    { id: 'alta', snowLog: [1], forecast: { days: [3] } }, { id: 'closed', forecast: null },
  ] });
  assert.equal(JSON.stringify(full), before);
});
test("forPhones: the app doesn't read what's left out", async () => {
  for (const f of ['app.js', 'views.js', 'map.js']) {
    const code = (await readFile(new URL(`../public/${f}`, import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\.(forecastLog|next72By|ensemble\b|forecast\??\.(method|hours))/, f);
  }
});
