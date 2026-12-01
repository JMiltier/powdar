import test from 'node:test';
import assert from 'node:assert/strict';
import { last24, pastTotal, pastViews, reportCurrent } from '../public/views.js';

// Tuesday Nov 24, 2026, 10 AM in Denver: this morning's report time is 7 AM.
const ctx = { today: '2026-11-24', tz: 'America/Denver', now: Date.parse('2026-11-24T17:00:00Z') };
const est = (h24, h72, h168, days = []) => ({ past: [{ asOf: Date.parse('2026-11-24T14:00:00Z'), h24, h72, h168 }], pastDays: days });

test('views: an estimate covers the same hours for all three, so they nest (Echo, Nov 22)', () => {
  const r = { forecast: est(2, 2, 2) };
  const v = pastViews(r, ctx);
  assert.deepEqual([v.d1.v, v.d3.v, v.d7.v, v.d1.est], [2, 2, 2, true]);
});

test("views: a resort's 3 days stay within its own 48 hours and 7 days (Beaver Creek, Nov 23: no 21″)", () => {
  const r = {
    report: { new24: 0, new48: 2.8, new7d: 13.8, updated: '2026-11-24T05:36:00-07:00' },
    snowLog: [{ date: '2026-11-20', snow: 8.7 }, { date: '2026-11-21', snow: 11.8 }, { date: '2026-11-22', snow: 0 }],
    forecast: est(0, 3, 6),
  };
  const v = pastViews(r, ctx);
  assert.ok(v.d3.v <= 13.8 && v.d7.v === 13.8, JSON.stringify(v));
});

test("views: a 7-day total its daily reports can't account for isn't used (Northstar, Nov 26)", () => {
  const days = ['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23'].map((date) => ({ date, snow: 0 }));
  const r = {
    report: { new24: 0, new48: 0, new7d: 39.8, updated: '2026-11-24T06:28:00-08:00' },
    snowLog: days,
    forecast: est(0, 0, 11, [{ date: '2026-11-17', snow: 11 }]),
  };
  assert.equal(pastTotal(r, 7, ctx).v, 11);
});

test("views: yesterday's report isn't the last 24 hours; the estimate is", () => {
  const r = { report: { new24: 6, updated: '2026-11-23T05:30:00-07:00' }, forecast: est(1, 3, 5) };
  assert.equal(reportCurrent(r, ctx), false);
  assert.deepEqual(last24(r, ctx), { v: 1, est: true });
});

test("views: before 7 AM the week ends at yesterday morning's reports, matching the resort's own 7 days (Wolf Creek, Nov 28)", () => {
  const early = { today: '2026-11-28', tz: 'America/Denver', now: Date.parse('2026-11-28T12:58:00Z') }; // 5:58 AM
  const log = [['2026-11-20', 8], ['2026-11-21', 0], ['2026-11-22', 0], ['2026-11-23', 2], ['2026-11-24', 0], ['2026-11-25', 0], ['2026-11-26', 0]].map(([date, snow]) => ({ date, snow }));
  const r = { report: { new24: 0, new48: 0, new7d: 10, updated: '2026-11-27' }, snowLog: log, forecast: { past: [{ asOf: Date.parse('2026-11-27T14:00:00Z'), h24: 0, h72: 0, h168: 10 }] } };
  assert.equal(pastTotal(r, 7, early).v, 10);
  assert.equal(pastTotal(r, 3, early).v, 0);
});

test("views: a resort that posted at 5 AM has last night in its days before 7 AM (A-Basin, Nov 28)", () => {
  const early = { today: '2026-11-28', tz: 'America/Denver', now: Date.parse('2026-11-28T13:02:00Z') }; // 6:02 AM
  const r = { report: { new24: 4, new48: 4, new7d: 5, updated: '2026-11-28T05:47:21-07:00' }, snowLog: [{ date: '2026-11-25', snow: 0 }, { date: '2026-11-26', snow: 0 }, { date: '2026-11-27', snow: 4 }], forecast: { past: [{ asOf: Date.parse('2026-11-27T14:00:00Z'), h24: 0, h72: 0, h168: 0 }] } };
  assert.equal(pastTotal(r, 3, early).v, 4);
});

test('views: +1d runs from the latest report to the next 7 AM, no overlap with −1d; +3d adds two more report days (Colorado, Nov 28)', async () => {
  const { ahead, forwardStart, nextReportTime } = await import('../public/views.js');
  // 12:30 AM Nov 29; the last report 6:47 AM Nov 28; 8″ fell 7 AM–11 PM; nothing after.
  const now = Date.parse('2026-11-29T07:30:00Z');
  const from = Date.parse('2026-11-28T07:00:00Z');
  const v = Array.from({ length: 48 }, (_, i) => { const t = from + i * 3_600_000; return t >= Date.parse('2026-11-28T14:00:00Z') && t < Date.parse('2026-11-29T06:00:00Z') ? 0.5 : 0; });
  const day = (iso, mid) => ({ from: Date.parse(iso), mid, lo: mid, hi: mid });
  const reportDays = [day('2026-11-27T14:00:00Z', 0), day('2026-11-28T14:00:00Z', 8), day('2026-11-29T14:00:00Z', 1), day('2026-11-30T14:00:00Z', 2), day('2026-12-01T14:00:00Z', 0)];
  const r = { report: { new24: 4, updated: '2026-11-28T06:47:00-07:00' }, forecast: { hourly: { from, v }, reportDays } };
  const ctx = { today: '2026-11-29', tz: 'America/Denver', now, generated: '2026-11-29T07:05:00Z' };
  assert.equal(new Date(forwardStart(r, ctx)).toISOString(), '2026-11-28T13:47:00.000Z'); // (where −1d ends)
  assert.equal(new Date(nextReportTime(forwardStart(r, ctx), ctx)).toISOString(), '2026-11-29T14:00:00.000Z'); // (7 AM today)
  const a = ahead(r, ctx);
  assert.equal(a.n24, 8); // the day's 8″, in this morning's coming report
  assert.equal(a.n72, 8 + 1 + 2);
  assert.equal(a.since, 8);
  // Just after a 5:47 AM report, +1d is the whole day to tomorrow's 7 AM, not the hour to today's.
  const posted = { ...r, report: { new24: 9, updated: '2026-11-29T05:47:00-07:00' } };
  const later = { ...ctx, now: Date.parse('2026-11-29T13:00:00Z') };
  assert.equal(new Date(ahead(posted, later).until).toISOString(), '2026-11-30T14:00:00.000Z');
});

test('trail map names: lift words and punctuation aside; a run part lights only that part', async () => {
  const { nameParts, isOpenName } = await import('../public/views.js');
  const open = ['Montezuma Express', 'Ramshorn - Lower', "Ina's Way", 'River Run Gondola'].map(nameParts);
  assert.ok(isOpenName('Montezuma Express Lift', open));
  assert.ok(isOpenName('Lower Ramshorn', open));
  assert.ok(!isOpenName('Upper Ramshorn', open));
  assert.ok(isOpenName('Ramshorn', open)); // (the run as one line on the map: open where part of it is)
  assert.ok(isOpenName('Inas Way', open));
  assert.ok(isOpenName('River Run Gondola', open));
  assert.ok(isOpenName('Mountain Top Express Lift', [nameParts('Mountaintop Express #4')])); // (Vail's numbered lifts)
  assert.ok(isOpenName('Eagle Bahn Gondola', [nameParts('Eagle Bahn Gondola #19')]));
  // Lifts, loosely: suffixes, numbers, abbreviations, one name inside the other.
  for (const [map, feed] of [['Centennial Express Lift', 'Centennial Express: Chair 6'], ['Broadway Express', 'Broadway Express 1'], ['Bonanza Hi-Speed Six-Pack', 'Bonanza Lift'],
    ['Iron Mountain Express', 'Iron Mtn. Express'], ['Silver Queen', 'Silver Queen Gondola'], ['Mount Judah Express', 'Mt. Judah Express'], ['Wild Blue Gondola I', 'Wild Blue Gondola Lower']]) {
    assert.ok(isOpenName(map, [nameParts(feed)], true), `${map} ~ ${feed}`);
  }
  assert.ok(!isOpenName('Lift 2', [nameParts('Lift 3')], true)); // (numbers that are the name stay apart)
  assert.ok(!isOpenName('Ramshorn Ridge', [nameParts('Ramshorn')])); // (runs exact)
  assert.ok(!isOpenName('Schoolmarm', open));
  assert.ok(!isOpenName(null, open));
});

test('trail map picking: the nearest point on a line to a tap', async () => {
  const { nearestOnLine } = await import('../public/views.js');
  const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  assert.deepEqual(nearestOnLine(line, { x: 50, y: 20 }), { d: 20, x: 50, y: 0 });
  assert.deepEqual(nearestOnLine(line, { x: 130, y: 60 }), { d: 30, x: 100, y: 60 });
  assert.equal(nearestOnLine([{ x: 5, y: 5 }], { x: 8, y: 9 }).d, 5);
});

test('trail map: unnamed connectors between open terrain open too; named closed runs stay closed', async () => {
  const { servedTerrain } = await import('../public/views.js');
  // A lift up, an open run down from its top, an unnamed piece from the run's end to the lift bottom,
  // a named closed run beside it, and an unnamed piece off into closed terrain.
  const lifts = [{ n: 'Summit Express', c: [[39.600, -105.940], [39.580, -105.940]] }];
  const runs = [
    { n: 'Schoolmarm', c: [[39.580, -105.940], [39.590, -105.945]] },
    { n: null, c: [[39.5901, -105.9451], [39.600, -105.9401]] }, // run end → lift bottom
    { n: 'Flying Dutchman', c: [[39.580, -105.940], [39.595, -105.950]] }, // closed
    { n: null, c: [[39.595, -105.950], [39.598, -105.955]] }, // off the closed run: stays closed
  ];
  const s = servedTerrain(runs, lifts, (n) => n === 'Schoolmarm', (n) => n === 'Summit Express');
  assert.deepEqual(s.runs, [true, true, false, false]);
  assert.deepEqual([...s.inferred], [1]);
  // The lift not running: the connector has nothing at its bottom, so it stays closed.
  assert.deepEqual(servedTerrain(runs, lifts, (n) => n === 'Schoolmarm', () => false).runs, [true, false, false, false]);
});

test('trail map: an open run that ends short of a lift gets the shortest way down to one opened, only that stretch', async () => {
  const { waysThrough } = await import('../public/views.js');
  // An open run ends at a junction; a named closed run carries on to the lift bottom, past it to more.
  const runs = [
    { n: 'Spring Dipper', c: [[39.560, -105.940], [39.565, -105.945]] },
    { n: 'Last Chance', c: [[39.565, -105.945], [39.567, -105.950], [39.569, -105.955], [39.575, -105.965]] },
    { n: 'Flying Dutchman', c: [[39.565, -105.945], [39.560, -105.960]] },
  ];
  const liftBottom = [39.569, -105.955];
  const ways = waysThrough(runs, [true, false, false], [liftBottom], [[39.560, -105.940]]);
  assert.deepEqual(ways, [{ seg: 1, from: 0, to: 2 }]); // Last Chance to the lift, not beyond; not Flying Dutchman
  // Already joined up: nothing to open.
  assert.deepEqual(waysThrough(runs, [true, true, false], [liftBottom], [[39.560, -105.940]]), []);
});

test('trail map lift names: the spellings feeds and the map disagree on (check-trails, Nov 30, 2026)', async () => {
  const { nameParts, isOpenName } = await import('../public/views.js');
  const same = (map, feed) => isOpenName(map, [nameParts(feed)], true);
  assert.ok(same('High Five Express', 'High 5 Express')); // Mammoth
  assert.ok(same('Endeavor', 'Endeavour')); // Winter Park
  assert.ok(same('High Lonesome Express', 'Hi-Lonesome Express'));
  assert.ok(same('Powderhorn 2', 'Powderhorn II')); // Solitude
  assert.ok(same('Aerial Tramway', 'The Tram')); // Heavenly
  assert.ok(same('Quicksilver Gondola', 'Quicksilver CV Side')); // Park City
  assert.ok(same('Ninety-Nine 90 Express', '9990 Express'));
  assert.ok(same('Mott Canyon', 'Mott'));
  assert.ok(same('Midway Chair 5', 'Chair 5')); // Bear Mountain
  assert.ok(same('Payday Hi-Speed Six-Pack', 'Payday'));
  assert.ok(!same('Chair 2 All-Mountain Xpress', 'Chair 1'));
  assert.ok(!same('Chair 20', 'Chair 2'));
  assert.ok(!same('Lift 2', 'Lift 3'));
});

test('report time: worked out once per zone and hour, the same answer as before (the app re-rendered it thousands of times a view switch)', async () => {
  const { reportAnchor, dateFormat } = await import('../public/views.js');
  assert.equal(dateFormat('en-US', { timeZone: 'America/Denver', hour: 'numeric' }), dateFormat('en-US', { timeZone: 'America/Denver', hour: 'numeric' }));
  const at = (iso, tz = 'America/Denver') => new Date(reportAnchor({ tz, now: Date.parse(iso) })).toISOString();
  assert.equal(at('2026-12-01T13:30:00Z'), '2026-11-30T14:00:00.000Z'); // 6:30 AM MST: yesterday's 7 AM
  assert.equal(at('2026-12-01T14:30:00Z'), '2026-12-01T14:00:00.000Z'); // 7:30 AM: this morning's
  assert.equal(at('2026-12-01T14:45:00Z'), '2026-12-01T14:00:00.000Z'); // (same hour, kept answer)
  assert.equal(at('2026-12-01T16:00:00Z', 'America/Los_Angeles'), '2026-12-01T15:00:00.000Z'); // 8 AM PST
});
