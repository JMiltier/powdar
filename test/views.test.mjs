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

test('views: snow after the morning report counts in +3d and +7d until the next report (Colorado, Nov 28)', async () => {
  const { ahead, forwardStart } = await import('../public/views.js');
  // 12:30 AM Nov 29; the last report 7 AM Nov 28; 8″ fell through the day; the forecast from here on, 0″.
  const now = Date.parse('2026-11-29T07:30:00Z');
  const from = Date.parse('2026-11-28T07:00:00Z');
  const v = Array.from({ length: 48 }, (_, i) => { const t = from + i * 3_600_000; return t >= Date.parse('2026-11-28T14:00:00Z') && t < Date.parse('2026-11-29T06:00:00Z') ? 0.5 : 0; }); // (7 AM to 11 PM)
  const r = { report: { new24: 4, updated: '2026-11-28T06:47:00-07:00' }, forecast: { next72: 0, next72Range: [0, 0], next7: 3, next7Range: [2, 5], hourly: { from, v } } };
  const ctx = { today: '2026-11-29', tz: 'America/Denver', now, generated: '2026-11-29T07:05:00Z' };
  assert.equal(new Date(forwardStart(r, ctx)).toISOString(), '2026-11-28T13:47:00.000Z'); // (the report's time: its −1d runs to then)
  const a = ahead(r, ctx);
  assert.equal(a.n72, 8); // the day's 8″, nowhere else on the map (6:47–7 AM: none in this storm)
  assert.equal(a.n7, 3 + 8); // (+7d: the build's days from midnight, plus 7 AM–midnight's 8″)
  assert.equal(a.since, 8);
});
