// Every resort's trail map against its live data, all at once: what the map would show wrong.
//   node scripts/check-trails.mjs            (the live site's data; LOCAL=1 for public/data)
// For each resort: feed lifts and open runs the map can't place by name, open runs still not joined to a
// lift in service (after public/views.js servedTerrain and waysThrough), lift and run totals far under
// what the map holds (a feed listing only the open part), and labels without their lift.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { servedTerrain, waysThrough, nameParts, isOpenName } from '../public/views.js';

const LIVE = 'https://jmiltier.github.io/powdar/';
const areas = ['co', 'ut', 'tahoe', 'mammoth', 'socal'];
const meters = (p, q) => Math.hypot((p[0] - q[0]) * 111_000, (p[1] - q[1]) * 111_000 * Math.cos((p[0] * Math.PI) / 180));
export function checkResort(r, t) {
  const issues = [];
  const runList = r.lifts?.runList ?? [];
  const lifts = r.lifts?.lifts ?? [];
  const mapRunNames = [...new Set(t.runs.map((x) => x.n).filter(Boolean))];
  const mapLiftNames = [...new Set(t.lifts.map((x) => x.n).filter(Boolean))];
  const noLift = lifts.filter((l) => !mapLiftNames.some((n) => isOpenName(n, [nameParts(l.name)], true)) && !/carpet|tubing|conveyor|platter|tow|t-bar|sun kid|magic/i.test(l.name));
  if (noLift.length) issues.push(`lifts not on the map: ${noLift.map((l) => l.name).join('; ')}`);
  const noRun = runList.filter((x) => !mapRunNames.some((n) => isOpenName(n, [nameParts(x.name)])));
  if (runList.length && noRun.length / runList.length > 0.3) issues.push(`open runs not on the map: ${noRun.length} of ${runList.length} (${noRun.slice(0, 5).map((x) => x.name).join('; ')})`);
  // Totals: a feed listing only part of the mountain.
  const total = (x) => x?.total ?? null;
  if (total(r.report?.lifts) && total(r.report.lifts) < mapLiftNames.length * 0.5) issues.push(`lift total ${r.report.lifts.total}, the map has ${mapLiftNames.length} lifts`);
  if (total(r.report?.trails) && total(r.report.trails) < mapRunNames.length * 0.4) issues.push(`run total ${r.report.trails.total}, the map has ${mapRunNames.length} named runs`);
  // Joined up: every open run reaching a lift in service.
  if (runList.length) {
    const open = runList.map((x) => nameParts(x.name));
    const ran = new Set(r.lifts?.ranNames ?? []);
    const on = lifts.filter((l) => ['open', 'hold', 'scheduled'].includes(l.status) || ran.has(l.name)).map((l) => nameParts(l.name));
    const s = servedTerrain(t.runs, t.lifts, (n) => isOpenName(n, open), (n) => isOpenName(n, on, true));
    const inService = t.lifts.filter((_, i) => s.lifts[i]);
    if (!inService.length) issues.push('open runs, but no lift in service on the map');
    else {
      const rides = inService.filter((l) => ['gondola', 'cable_car', 'mixed_lift', 'funicular'].includes(l.t));
      const bottoms = [...inService.map((l) => l.c[0]), ...rides.map((l) => l.c.at(-1))];
      const ways = waysThrough(t.runs, s.runs, bottoms, inService.map((l) => l.c.at(-1)));
      const opened = new Set(ways.map((w) => `${w.seg}`));
      const pts = [...t.runs.flatMap((x, i) => (s.runs[i] ? x.c : [])), ...ways.flatMap((w) => t.runs[w.seg].c.slice(w.from, w.to + 1)), ...bottoms];
      const stuck = t.runs.map((x, i) => ({ x, i })).filter(({ x, i }) => s.runs[i] && !opened.has(`${i}`))
        .filter(({ x, i }) => !pts.some((q) => meters(q, x.c.at(-1)) <= 35 && !x.c.includes(q)) && !bottoms.some((q) => meters(q, x.c.at(-1)) <= 35));
      if (stuck.length) issues.push(`open runs ending away from any lift: ${[...new Set(stuck.map(({ x }) => x.n ?? '(unnamed)'))].slice(0, 6).join('; ')}`);
    }
  }
  return issues;
}
const local = process.env.LOCAL === '1';
let n = 0;
for (const a of areas) {
  const d = local ? JSON.parse(await readFile(new URL(`../public/data/${a}.json`, import.meta.url), 'utf8')) : await (await fetch(`${LIVE}data/${a}.json?t=${Date.now()}`)).json();
  for (const r of d.resorts) {
    const f = new URL(`../public/trails/${r.id}.json`, import.meta.url);
    if (!existsSync(f)) { console.log(`${a} ${r.id}: no trail map`); n++; continue; }
    const t = JSON.parse(await readFile(f, 'utf8'));
    const issues = checkResort(r, t);
    if (issues.length) { n += issues.length; console.log(`${a.padEnd(7)} ${r.id}\n${issues.map((i) => `   · ${i}`).join('\n')}`); }
  }
}
console.log(n ? `${n} issues.` : 'All trail maps check out.');
