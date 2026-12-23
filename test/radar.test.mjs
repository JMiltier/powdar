import { test } from 'node:test';
import assert from 'node:assert/strict';

// (map.js runs in a browser, on Leaflet: only what it touches while loading.)
globalThis.L ??= new Proxy(function L() {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : globalThis.L), apply: () => globalThis.L, construct: () => globalThis.L });
globalThis.window ??= { L: globalThis.L };
const { radarTimesIn, radarStep } = await import('../public/map.js');

test('radar frame times: the lower 48 only, newest first', () => {
  const layer = (name, times) => `<Layer queryable="1"><Name>${name}</Name><Title>x</Title><Dimension name="time" default="current" units="ISO8601">${times}</Dimension></Layer>`;
  const xml = `<Layer><Name>base_reflectivity_mosaic</Name></Layer>${layer('conus_base_reflectivity_mosaic', '2026-12-23T02:36:17.000Z,2026-12-23T02:40:17.000Z')}${layer('alaska_base_reflectivity_mosaic', '2026-12-23T02:40:57.000Z')}`;
  assert.deepEqual(radarTimesIn(xml).map((t) => new Date(t).toISOString()), ['2026-12-23T02:40:17.000Z', '2026-12-23T02:36:17.000Z']);
  assert.deepEqual(radarTimesIn('<html>error</html>'), []);
});

test('radar strength: nowCOAST colors read as light to heavy, in order', () => {
  // 3, 10, 15, 20, 30, 35, 40, 50 and 60 dBZ.
  const steps = [[131, 131, 120], [0, 236, 236], [1, 160, 246], [0, 0, 246], [0, 200, 0], [0, 144, 0], [255, 255, 0], [255, 144, 0], [220, 0, 0]].map((c) => radarStep(...c));
  assert.deepEqual(steps, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
});
