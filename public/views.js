// The past views' numbers (−1d, −3d, −7d), one copy for both the app (public/app.js) and the build's
// audit (src/audit.js), so what's checked is exactly what's shown. Every function takes the resort and
// a context: { today: 'YYYY-MM-DD' (the data's), tz: the area's time zone, now: ms }.

const HOUR = 3_600_000;
export const REPORT_HOUR = 7;
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
// ("…06:54:18.757032-07:00": six digits of seconds, which not every browser reads; a bare date is 7 AM.)
export const isoMs = (iso) => {
  const s = String(iso ?? '');
  return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T14:00:00Z` : s.replace(/(\.\d{3})\d+/, '$1'));
};

// Date formatters, made once each: building one is slow (a fraction of a millisecond, many times that
// on a phone), and the map asks for the same few thousands of times a render. → Intl.DateTimeFormat
const formats = new Map();
export function dateFormat(locale, options) {
  const key = `${locale} ${JSON.stringify(options)}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat(locale, options)));
  return f;
}

// This morning's report time: the latest 7 AM in the area. Resorts' morning reports give the 24 hours
// to about then, and the models' estimates are reckoned to it too (src/report.js reportAnchor), so
// every number on the map covers the same hours. (The same all hour long: kept per zone and hour.)
const anchors = new Map();
export function reportAnchor({ tz, now }) {
  const start = Math.floor(now / HOUR) * HOUR;
  const key = `${tz} ${start}`;
  if (anchors.has(key)) return anchors.get(key);
  const hours = dateFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' });
  let t = start;
  for (let i = 0; i < 26 && Number(hours.format(new Date(t))) !== REPORT_HOUR; i++) t -= HOUR;
  if (anchors.size > 50) anchors.clear();
  anchors.set(key, t);
  return t;
}

// The models' estimates to this morning's report time: { h24, h72, h168 } (the build gives today's and
// tomorrow's; the one that matches now), adjusted to the neighbors' reports where the build could
// (src/report.js calibrateNearby). Or null.
export function modelPast(r, ctx) {
  const list = r.forecast?.nearby?.past?.length ? r.forecast.nearby.past : r.forecast?.past;
  if (!list?.length) return r.forecast?.past24 != null ? { h24: r.forecast.past24, h72: null, h168: null } : null;
  const a = reportAnchor(ctx);
  return list.find((p) => Math.abs(p.asOf - a) < HOUR) ?? list[0];
}

// A resort's report while it's this morning's (or later): posted since 3 AM on the day of this
// morning's report time. An older one is the day before's, not the last 24 hours.
export function reportCurrent(r, ctx) {
  const rep = r.report;
  if (!rep || rep.staleSince) return false;
  if (!rep.updated) return true; // (Ski Utah's list carries no time: it only shows today's)
  const t = isoMs(rep.updated);
  return !Number.isFinite(t) || t >= reportAnchor(ctx) - 4 * HOUR;
}

// The last 24 hours: the resort's current report, otherwise the models' estimate of the same hours (est.).
export function last24(r, ctx) {
  if (reportCurrent(r, ctx) && r.report.new24 != null) return { v: r.report.new24, est: false };
  const m = modelPast(r, ctx)?.h24;
  return { v: m ?? null, est: m != null };
}

// The day this morning's report time falls on: the last whole report day is the one before it.
export function anchorDay(ctx) {
  return dateFormat('en-CA', { timeZone: ctx.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(reportAnchor(ctx)));
}
// Where a resort's past days end: after its latest report, if it has posted this morning (most do by
// 5–6 AM, before the 7 AM report time); otherwise at this morning's report time. So its days line up
// with its own 48 hours and 7 days at any hour. (By the calendar day alone, its days and its own totals
// ran a day apart until 7 AM: Wolf Creek, Nov 28, 2026, "2″ over the week" against its own 14″; by the
// 7 AM time alone, the night's snow at resorts that had posted at 5 AM went missing until 7.)
export function windowEnd(r, ctx) {
  const at = anchorDay(ctx);
  const last = (r.snowLog ?? []).reduce((m, e) => (e.date > m ? e.date : m), '');
  if (!last) return at;
  const next = addDays(last, 1); // (a report covers the day before the day it's posted)
  return next > at ? (next < ctx.today ? next : ctx.today) : at;
}

// The last n report days (7 AM to 7 AM) before this morning's report time, oldest first: what the resort
// reported where it did (its snow log, src/report.js snowLog), otherwise the models' estimate (est: true).
export function pastSnow(r, n, ctx) {
  const end = windowEnd(r, ctx);
  const logged = new Map((r.snowLog ?? []).map((e) => [e.date, e.snow]));
  const near = r.forecast?.nearby?.days ?? {};
  const model = new Map((r.forecast?.pastDays ?? []).map((d) => [d.date, near[d.date] ?? d.snow]));
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(end, i - n);
    if (logged.has(date)) return { date, snow: logged.get(date), est: false };
    const m = model.get(date);
    return { date, snow: m ?? null, est: m != null };
  });
}

// A resort's own 72-hour or 7-day total, unless it's more than its day-by-day reports can account for:
// with every day reported, much over their sum; otherwise wildly over the reported days plus the
// estimate of the rest (Northstar, Nov 26, 2026: "7 days 39.8″" over six reported days of 0″ and one
// estimated at ~11″; its page said 18″ later the same morning). Under the days' sum it stands: then the
// log has counted something twice (Beaver Creek, Nov 23: 20.5″ logged, its own 13.8″).
// How much more than its days a total may be: 6″ or half again their sum, the estimate for any days it
// didn't report (generously), or half again what the models saw over the span, whichever is most. (A
// report missed or revised late, or a resort counting its week a little differently, leaves a few
// inches between them: Wolf Creek's 14″ over days logged at 10″, Brighton's 9″ over 3″, Nov 28, stand.
// A total many times anything reported or modeled is a page fault: Northstar's 39.8″, Nov 26.)
export function ownFits(r, n, own, ctx) {
  const days = pastSnow(r, n, ctx);
  const logged = days.filter((d) => !d.est && d.snow != null);
  const sum = logged.reduce((a, d) => a + d.snow, 0);
  if (!logged.length || own <= sum) return true;
  const rest = days.filter((d) => d.est || d.snow == null).reduce((a, d) => a + (d.snow ?? 0), 0);
  const near = r.forecast?.nearby?.days ?? {};
  const model = new Map((r.forecast?.pastDays ?? []).map((d) => [d.date, near[d.date] ?? d.snow]));
  const modelSpan = days.reduce((a, d) => a + (model.get(d.date) ?? 0), 0);
  return own - sum <= Math.max(6, 0.5 * sum, 2.5 * rest, 1.5 * modelSpan);
}

// The resort's own figure for the span while its report is current (and its days account for it); with
// nothing it reported in the span, the models' total for the same hours; otherwise its reported days
// added up, the models' estimate of each report day filling any it didn't report (est.).
export function pastSpan(r, n, own, ctx) {
  if (own != null && reportCurrent(r, ctx) && ownFits(r, n, own, ctx)) return { v: own, est: false };
  const rolling = n === 3 ? modelPast(r, ctx)?.h72 : modelPast(r, ctx)?.h168;
  const end = windowEnd(r, ctx);
  if (rolling != null && !(r.snowLog ?? []).some((e) => e.date >= addDays(end, -n) && e.date < end)) return { v: rolling, est: true };
  const days = pastSnow(r, n, ctx);
  if (days.every((d) => d.snow == null)) return { v: null, est: false };
  return { v: Math.round(days.reduce((a, d) => a + (d.snow ?? 0), 0) * 10) / 10, est: days.some((d) => d.est || d.snow == null) };
}

// The last 3 and 7 days. Each holds the span before it (the last 3 days include the last 24 hours, the
// week the last 3 days), so they never read less than it: −1d ≤ −3d ≤ −7d. The 3 days also stay
// within the resort's own current figures: at least its 48 hours, at most its 7 days.
export function pastTotal(r, n, ctx) {
  const own = n === 3 ? r.report?.new72 : r.report?.new7d;
  const inner = n === 3 ? last24(r, ctx) : pastTotal(r, 3, ctx);
  let span = pastSpan(r, n, own, ctx);
  if (n === 3 && span.v != null && reportCurrent(r, ctx)) {
    const { new48, new7d } = r.report;
    if (new7d != null && span.v > new7d) span = { v: new7d, est: false };
    if (new48 != null && span.v < new48) span = { v: new48, est: span.est };
  }
  return inner.v != null && (span.v == null || inner.v > span.v) ? { v: inner.v, est: inner.est || span.est } : span;
}

// All three at once: { d1, d3, d7 }, each { v, est }.
export const pastViews = (r, ctx) => ({ d1: last24(r, ctx), d3: pastTotal(r, 3, ctx), d7: pastTotal(r, 7, ctx) });

// ---------- The forward views (+3d, +7d), meeting the past ones with no gap ----------
// The past views end at a resort's latest report (or this morning's report time where it has none
// current); the forward ones start there. Snow that has fallen since, which no report covers yet, is in
// +3d and +7d (an estimate, from the forecasts' hour-by-hour), until the next report takes it into −1d.
// (Before, +3d began at the current hour: a storm that fell after the morning's reports and was over by
// evening showed nowhere on the map. Colorado, Nov 28, 2026: 7–8″ at A-Basin and Loveland.)
const round1 = (v) => Math.round(v * 10) / 10;
// Midnight starting a day ('YYYY-MM-DD') in a time zone, as ms.
function zoneMidnight(ymd, tz) {
  const noon = Date.parse(`${ymd}T12:00:00Z`);
  const p = Object.fromEntries(dateFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(noon)).map((x) => [x.type, x.value]));
  const dayShift = `${p.year}-${p.month}-${p.day}` === ymd ? 0 : (`${p.year}-${p.month}-${p.day}` < ymd ? -1 : 1);
  return noon - ((Number(p.hour) + dayShift * 24) * 60 + Number(p.minute)) * 60_000;
}
// The forecasts' snow between two moments, from the build's hour by hour (−24 h … +24 h around it),
// signed: from a later moment back to an earlier one counts negative.
function hourlyBetween(r, a, b) {
  const h = r.forecast?.hourly;
  if (!h || a === b) return 0;
  const [lo, hi, sign] = a < b ? [a, b, 1] : [b, a, -1];
  let s = 0;
  h.v.forEach((v, i) => {
    const t0 = h.from + i * HOUR;
    const o = Math.min(hi, t0 + HOUR) - Math.max(lo, t0);
    if (o > 0 && v) s += (v * o) / HOUR;
  });
  return sign * s;
}
// Where the forward views start: the resort's latest report while it's current (its −1d runs to just
// then, before 7 AM or after), otherwise this morning's report time (never after now). Exactly where the
// past ends, so no hour falls between them.
export function forwardStart(r, ctx) {
  const t = reportCurrent(r, ctx) && r.report?.updated ? isoMs(r.report.updated) : null;
  return Math.min(ctx.now, Number.isFinite(t) ? t : reportAnchor(ctx));
}
// Where +1d ends: the next report time, 7 AM, at least 12 hours after the start, so it's always a whole
// report day: what the next morning's report should say. (Just after a 5:47 AM report the 7 AM an hour
// later would make it an hour long; at midnight, before the morning's reports, it ends at 7 AM today:
// the night the coming report will count.)
export function nextReportTime(start, ctx) {
  // (The latest 7 AM at or before 12 + 24 hours on: the first one at least 12 hours after the start.)
  return reportAnchor({ tz: ctx.tz, now: start + 36 * HOUR - 1 });
}
// +1d and +3d as shown: from forwardStart (what has fallen since the report, estimated, then the
// forecast) to the next report time, and on through the two report days after it. Each report day is
// the build's middle of the sources' totals for it (forecast.reportDays); the edge from the resort's own
// report time to the day's 7 AM start comes from the hour by hour.
// → { n24, n24Range, n72, n72Range, since, until (the next report time, ms) }, or null.
export function ahead(r, ctx) {
  const f = r.forecast;
  if (!f) return null;
  const start = forwardStart(r, ctx);
  const until = nextReportTime(start, ctx);
  const since = round1(Math.max(0, hourlyBetween(r, start, ctx.now)));
  const day = (from) => f.reportDays?.find((d) => Math.abs(d.from - from) < HOUR && d.mid != null) ?? null;
  const first = day(until - 24 * HOUR);
  if (!first) {
    // (Data from before report days: the build's next 72 hours, moved to start at forwardStart.)
    const add72 = ctx.generated ? hourlyBetween(r, start, Date.parse(ctx.generated) - HOUR) : 0;
    const n72 = f.next72 == null ? null : round1(Math.max(0, f.next72 + add72));
    return { n24: null, n24Range: null, n72, n72Range: f.next72Range ? f.next72Range.map((v) => round1(Math.max(0, v + add72))) : null, since, until };
  }
  const edge = hourlyBetween(r, start, until - 24 * HOUR); // (start before the day's 7 AM: add; after: take off)
  const later = [day(until), day(until + 24 * HOUR)];
  const at = (k) => round1(Math.max(0, first[k] + edge));
  const n24 = at('mid');
  const sum3 = (k) => (later.every(Boolean) ? round1(Math.max(at(k), at(k) + later[0][k] + later[1][k])) : null);
  return {
    n24,
    n24Range: [at('lo'), at('hi')],
    n72: sum3('mid'),
    n72Range: later.every(Boolean) ? [sum3('lo'), sum3('hi')] : null,
    since,
    until,
  };
}

// ---------- Trail map names ----------
// A run or lift on the trail map (OpenStreetMap's name) against the resort's list of open ones (its
// own names): compared loosely, case, punctuation and lift words aside ("Montezuma Express Lift" =
// "Montezuma Express"); a run's part ("Lower", "Upper") kept apart, so only that part lights up.
const PART = /\b(upper|lower|middle|mid)\b/g; // (not "top": Vail's Mountain Top Express)
// (Vail's feeds number their lifts, "Mountaintop Express #4"; OpenStreetMap writes "Mountain Top Express
// Lift": the numbers and the spacing don't count.)
// Lift names vary more: "Centennial Express: Chair 6", "Broadway Express 1", "Bonanza Hi-Speed Six-Pack",
// "Iron Mtn. Express", "Mt. Judah" for "Mount Judah".
// (Notes in parentheses aside, "666 (formerly No Mercy)", "Harris Park (glades)", but a part kept: "Coffee Pot (Lower)".)
const looseName = (s) => String(s ?? '').toLowerCase().replace(/:.*$/, '').replace(/#\s*\d+/g, ' ').replace(/\(([^)]*)\)/g, (_, x) => (/\b(upper|lower|middle|mid)\b/.test(x) ? ` ${x} ` : ' ')).replace(/&/g, 'and').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ')
  .replace(/\bmtn\b/g, 'mountain').replace(/\bmt\b/g, 'mount').replace(/\bxpress\b/g, 'express')
  // (Spellings that differ between a resort's feed and the map: High 5 and High Five, Endeavour and
  // Endeavor, Hi-Lonesome, Powderhorn II, The Tram and Aerial Tramway, Park City's Quicksilver CV Side.)
  .replace(/\bninety nine 90\b/g, '9990').replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b(?! pack)/g, (w) => String(NUMBER_WORDS.indexOf(w) + 1))
  .replace(/\b(ii|iii|iv)\b/g, (w) => String(['ii', 'iii', 'iv'].indexOf(w) + 2)).replace(/our\b/g, 'or').replace(/\bhi\b(?! speed)/g, 'high')
  .replace(/\b(aerial )?tram(way)?\b/g, 'tram').replace(/\b(cv|mv) side\b/g, ' ')
  .replace(/\b(lift|chair|chairlift|charilift|express|quad|triple|double|six pack|hi speed|high speed|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export function nameParts(s) {
  const n = looseName(s);
  const part = (n.match(PART) ?? [])[0] ?? null;
  return { base: n.replace(PART, ' ').replace(/\s+/g, ''), part, words: n.split(' ') };
}
// loose (lifts): also a trailing number on one side only ("Broadway Express 1"), one name held in the
// other ("Silver Queen" in "Silver Queen Gondola"; at least 5 letters, or 4 at the start: "Mott" and
// "Mott Canyon"; within one resort), and a bare number that's a word of the other ("Chair 5" and
// "Midway Chair 5"). Runs stay exact: "Ramshorn" isn't "Ramshorn Ridge".
export function isOpenName(name, open, loose = false) {
  if (!name) return false;
  const a = nameParts(name);
  const same = (x, y) => x.base === y.base || (loose && (
    (x.base.replace(/\d+$/, '') === y.base.replace(/\d+$/, '') && x.base.replace(/\d+$/, '').length >= 4)
    || (Math.min(x.base.length, y.base.length) >= 5 && (x.base.includes(y.base) || y.base.includes(x.base)))
    || (Math.min(x.base.length, y.base.length) >= 4 && (x.base.startsWith(y.base) || y.base.startsWith(x.base)))
    || (/^\d+$/.test(x.base) && (y.words ?? []).includes(x.base)) || (/^\d+$/.test(y.base) && (x.words ?? []).includes(y.base))));
  return open.some((b) => b.base && a.base && same(a, b) && (!a.part || !b.part || a.part === b.part));
}

// The nearest point on a line (screen points [{ x, y }…]) to a point: → { d: distance, x, y }. For
// picking a run or lift on the trail map by the nearest line within a fingertip, not an exact hit.
export function nearestOnLine(pts, p) {
  let best = { d: Infinity, x: p.x, y: p.y };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
    const x = a.x + t * dx;
    const y = a.y + t * dy;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < best.d) best = { d, x, y };
  }
  if (pts.length === 1) best = { d: Math.hypot(p.x - pts[0].x, p.y - pts[0].y), x: pts[0].x, y: pts[0].y };
  return best;
}

// ---------- Trail map: open terrain as a connected whole ----------
// Which runs and lifts are open, as one network: the resort's open runs (by name) and its lifts in
// service today, plus the unnamed connectors open terrain needs. OpenStreetMap splits runs into pieces,
// many unnamed (cat-tracks, merges, the last stretch to a lift), and only named ones can match the
// resort's list; left closed, an open run seems to stop mid-mountain with no way back to a lift
// (Keystone, Nov 30, 2026). An unnamed piece is open when its top meets open terrain (an open run or a
// lift in service) and its bottom does too; repeated, so chains of them fill in. Named runs the resort
// doesn't list stay closed: its list is the authority. Runs are drawn downhill (first point the top).
// runs, lifts: [{ n, c: [[lat, lon]…] }]; runOpen(name), liftOn(name): the resort's word on each.
// → { runs: [bool], lifts: [bool], inferred: Set of run indexes opened as connectors }.
export function servedTerrain(runs, lifts, runOpen, liftOn) {
  const R = runs.map((r) => Boolean(r.n) && runOpen(r.n));
  const Lo = lifts.map((l) => Boolean(l.n) && liftOn(l.n));
  const inferred = new Set();
  const meters = (p, q) => Math.hypot((p[0] - q[0]) * 111_000, (p[1] - q[1]) * 111_000 * Math.cos((p[0] * Math.PI) / 180));
  const NEAR = 35; // (a junction, as mapped)
  const liftEnds = () => lifts.flatMap((l, i) => (Lo[i] ? [l.c[0], l.c.at(-1)] : []));
  for (let pass = 0; pass < 12; pass++) {
    const open = [...runs.flatMap((r, i) => (R[i] ? r.c : [])), ...liftEnds()];
    let changed = false;
    runs.forEach((r, i) => {
      if (R[i] || r.n) return;
      const meets = (p) => open.some((q) => meters(p, q) <= NEAR);
      if (meets(r.c[0]) && meets(r.c.at(-1))) { R[i] = true; inferred.add(i); changed = true; }
    });
    if (!changed) break;
  }
  return { runs: R, lifts: Lo, inferred };
}

// Every open run has to lead somewhere: downhill to a lift in service (or onto an open run that does),
// and down from a lift in service to its own top. Where the open runs and connectors don't show that
// (the way down to Keystone's Ruby Express crosses a run its list doesn't name, Nov 30, 2026), the
// shortest way through the trail network is opened: along open runs first, then unnamed pieces, named
// closed runs only where nothing else joins up, and only the stretch actually used. Runs are drawn
// downhill; going against that costs four times as much (the odd one drawn backwards).
// Lifts are drawn bottom to top: the way down from a run ends at a lift's bottom (or the top of a
// gondola or tram, which rides down: early season at Vail, the way home), the way up to it starts at a
// lift's top. → [{ seg: run index, from: vertex, to: vertex }]: the stretches to draw open.
export function waysThrough(runs, open, liftBottoms, liftTops = []) {
  const meters = (p, q) => Math.hypot((p[0] - q[0]) * 111_000, (p[1] - q[1]) * 111_000 * Math.cos((p[0] * Math.PI) / 180));
  const NEAR = 35;
  // Every vertex; vertices this close are one junction (a grid of ~25 m cells to find neighbors).
  const verts = runs.flatMap((r, s) => r.c.map((p, k) => ({ p, s, k })));
  const parent = verts.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const key = (p) => [Math.floor(p[0] / 0.00025), Math.floor(p[1] / 0.0003)];
  const grid = new Map();
  verts.forEach((v, i) => {
    const [a, b] = key(v.p);
    for (let x = a - 1; x <= a + 1; x++) for (let y = b - 1; y <= b + 1; y++) {
      for (const j of grid.get(`${x},${y}`) ?? []) if (meters(v.p, verts[j].p) <= NEAR) parent[find(i)] = find(j);
    }
    const g = `${a},${b}`;
    if (!grid.has(g)) grid.set(g, []);
    grid.get(g).push(i);
  });
  const id = new Map();
  let at = 0;
  verts.forEach((v) => { v.node = find(verts.indexOf(v)); });
  for (const v of verts) if (!id.has(v.node)) id.set(v.node, at++);
  const nodeOf = new Map(verts.map((v) => [`${v.s}:${v.k}`, id.get(v.node)]));
  // Edges both ways: downhill at its length (less on open runs, unnamed pieces), uphill four times that.
  const out = Array.from({ length: at }, () => []);
  const into = Array.from({ length: at }, () => []);
  runs.forEach((r, s) => {
    const weight = open[s] ? 0.15 : r.n ? 1 : 0.6;
    for (let k = 0; k < r.c.length - 1; k++) {
      const a = nodeOf.get(`${s}:${k}`);
      const b = nodeOf.get(`${s}:${k + 1}`);
      if (a === b) continue;
      const len = meters(r.c[k], r.c[k + 1]) * weight;
      const e = { s, k };
      out[a].push({ to: b, cost: len, e }); out[b].push({ to: a, cost: len * 4, e });
      into[b].push({ to: a, cost: len, e }); into[a].push({ to: b, cost: len * 4, e });
    }
  });
  const nodesNear = (pts) => { const set = new Set(); for (const v of verts) if (pts.some((q) => meters(v.p, q) <= NEAR)) set.add(id.get(v.node)); return set; };
  const bottoms = nodesNear(liftBottoms);
  const tops = nodesNear(liftTops);
  // Shortest way from a node to any target, over out (downhill) or into (uphill) edges, within ~4 km.
  function route(start, edges, isTarget, skip) {
    if (isTarget(start)) return [];
    const dist = new Map([[start, 0]]);
    const via = new Map();
    const heap = [[0, start]];
    while (heap.length) {
      heap.sort((x, y) => x[0] - y[0]);
      const [d, n] = heap.shift();
      if (d > (dist.get(n) ?? Infinity) || d > 1500) continue; // (further than that over closed runs: likely a ride down instead)
      if (isTarget(n)) { const path = []; for (let m = n; via.has(m); m = via.get(m).from) path.push(via.get(m).e); return path; }
      for (const { to, cost, e } of edges[n]) {
        if (e.s === skip) continue; // (never back over the run itself)
        const nd = d + cost;
        if (nd < (dist.get(to) ?? Infinity)) { dist.set(to, nd); via.set(to, { from: n, e }); heap.push([nd, to]); }
      }
    }
    return null;
  }
  const opened = new Set(); // "s:k" edges opened by a way through
  const openNodes = (lifts) => {
    const set = new Set(lifts);
    runs.forEach((r, s) => { if (open[s]) r.c.forEach((_, k) => set.add(nodeOf.get(`${s}:${k}`))); });
    for (const e of opened) { const [s, k] = e.split(':').map(Number); set.add(nodeOf.get(`${s}:${k}`)); set.add(nodeOf.get(`${s}:${k + 1}`)); }
    return set;
  };
  for (let s = 0; s < runs.length; s++) {
    if (!open[s]) continue;
    const r = runs[s];
    const mine = new Set(r.c.map((_, k) => nodeOf.get(`${s}:${k}`)));
    // (Its own points don't count as somewhere to get to.)
    for (const [startK, edges, lifts] of [[r.c.length - 1, out, bottoms], [0, into, tops]]) {
      const targets = openNodes(lifts);
      const start = nodeOf.get(`${s}:${startK}`);
      const isTarget = (n) => targets.has(n) && (!mine.has(n) || lifts.has(n) || runs.some((o, j) => j !== s && open[j] && o.c.some((_, k) => nodeOf.get(`${j}:${k}`) === n)));
      const path = route(start, edges, isTarget, s);
      for (const e of path ?? []) if (!open[e.s]) opened.add(`${e.s}:${e.k}`);
    }
  }
  // Contiguous stretches per run.
  const bySeg = new Map();
  for (const e of opened) { const [s, k] = e.split(':').map(Number); if (!bySeg.has(s)) bySeg.set(s, []); bySeg.get(s).push(k); }
  const ways = [];
  for (const [s, ks] of bySeg) {
    ks.sort((a, b) => a - b);
    let from = ks[0];
    for (let i = 1; i <= ks.length; i++) {
      if (i === ks.length || ks[i] !== ks[i - 1] + 1) { ways.push({ seg: s, from, to: ks[i - 1] + 1 }); from = ks[i]; }
    }
  }
  return ways;
}
