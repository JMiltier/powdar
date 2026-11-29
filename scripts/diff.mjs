// What a change would do to the numbers people see, before it ships: the local build (public/data)
// against the live site, or against a saved build (BASE=<folder of co.json, ut.json…>), every resort,
// every view (−7d, −3d, −1d, +3d, +7d, base), biggest changes first. MIN=2: only changes of 2″ or more.
// To see a code change alone, build the old and new code from the same downloads:
//   git stash; FETCH_CACHE=/tmp/fc npm run build; cp -r public/data /tmp/before
//   git stash pop; FETCH_CACHE=/tmp/fc npm run build; BASE=/tmp/before node scripts/diff.mjs
// (Same NOW for both: the views depend on the time of day. NOW=<ms> pins it.)
import { readFile } from 'node:fs/promises';
import * as NEW from '../public/views.js';
const { pastViews } = NEW;
// (BASE_VIEWS=<file>: the old build's numbers through the old display code, e.g.
// `git show HEAD:public/views.js > /tmp/views-old.mjs`, so a change to the display code shows too.)
const OLD = process.env.BASE_VIEWS ? await import(process.env.BASE_VIEWS) : NEW;
const oldViews = OLD.pastViews;

const LIVE = process.env.LIVE_URL ?? 'https://jmiltier.github.io/powdar/';
const MIN = Number(process.env.MIN ?? 1);
const now = Number(process.env.NOW ?? Date.now());
const areas = ['co', 'ut', 'tahoe', 'mammoth', 'socal'];
const views = (d, r, fn = pastViews, mod = NEW) => {
  const ctx = { today: d.today, tz: d.tz ?? 'America/Denver', now, generated: d.generated };
  const v = fn(r, ctx);
  const fw = mod.ahead ? mod.ahead(r, ctx) : null; // (+3d, +7d as shown, where the display code works them out)
  return { '−7d': v.d7.v, '−3d': v.d3.v, '−1d': v.d1.v, '+3d': fw?.n72 ?? r.forecast?.next72 ?? null, '+7d': fw?.n7 ?? r.forecast?.next7 ?? null, base: r.report?.depth ?? null, status: r.status?.label ?? null };
};
const rows = [];
for (const a of areas) {
  const local = JSON.parse(await readFile(new URL(`../public/data/${a}.json`, import.meta.url), 'utf8'));
  const live = process.env.BASE ? JSON.parse(await readFile(`${process.env.BASE}/${a}.json`, 'utf8')) : await (await fetch(`${LIVE}data/${a}.json?t=${now}`)).json();
  const was = new Map(live.resorts.map((r) => [r.id, views(live, r, oldViews, OLD)]));
  for (const r of local.resorts) {
    const before = was.get(r.id);
    if (!before) continue;
    const after = views(local, r);
    for (const k of Object.keys(after)) {
      const x = before[k];
      const y = after[k];
      if (x == null && y == null) continue;
      if (k === 'status') { if (x !== y) rows.push({ a, id: r.id, k, x, y, d: 99 }); continue; } // (status changes first)
      const d = (y ?? 0) - (x ?? 0);
      if (Math.abs(d) >= MIN || (x == null) !== (y == null)) rows.push({ a, id: r.id, k, x, y, d });
    }
  }
}
rows.sort((p, q) => Math.abs(q.d) - Math.abs(p.d));
console.log(rows.length ? `${rows.length} changes of ${MIN}″ or more (local build vs ${process.env.BASE ? 'the saved build' : 'live'}):` : `No changes of ${MIN}″ or more.`);
for (const r of rows) console.log(r.k === 'status' ? `  ${r.a.padEnd(8)}${r.id.padEnd(20)}status  "${r.x}" → "${r.y}"` : `  ${r.a.padEnd(8)}${r.id.padEnd(20)}${r.k.padEnd(5)}${String(r.x ?? '–').padStart(6)} → ${String(r.y ?? '–').padEnd(6)}(${r.d > 0 ? '+' : ''}${Math.round(r.d * 10) / 10})`);
