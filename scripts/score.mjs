// How good the forecasts have been: every source, their middle, and how often the resorts' reports
// landed in the range, from the archive of what the site published (archive.sh on the Mac mini).
//   node scripts/score.mjs [archive folder]
// Resort-days with snow forecast (1″+ by any source) or reported. Try a change to the blend here first,
// learning only from days before each forecast, and keep it only if it wins on most days, not one storm.
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { homedir } from 'node:os';
import { fullSpread, spread } from '../src/report.js';

const dir = process.argv[2] ?? `${homedir()}/Library/Application Support/Powdar/archive`;
const reported = new Map(); // 'id|date' → inches (the latest word on each day)
const forecasts = new Map(); // 'id|date|lead' → { area, id, date, lead, by, factor } (the first copy seen)
for (const day of readdirSync(dir).sort()) {
  for (const f of readdirSync(`${dir}/${day}`).filter((x) => /-(co|ut|tahoe|mammoth|socal)\.json\.gz$/.test(x)).sort()) {
    let d;
    try { d = JSON.parse(gunzipSync(readFileSync(`${dir}/${day}/${f}`))); } catch { continue; }
    for (const r of d.resorts) {
      for (const e of r.snowLog ?? []) if (e.snow != null) reported.set(`${r.id}|${e.date}`, e.snow);
      for (const e of r.forecastLog ?? []) {
        const k = `${r.id}|${e.date}|${e.lead}`;
        if (!forecasts.has(k)) forecasts.set(k, { area: d.state, id: r.id, ...e, factor: r.forecast?.correction?.factor ?? 1 });
      }
    }
  }
}
const UNSCALED = new Set(['nws', 'ncep_nbm_conus']); // (as src/report.js applies the correction)
const rows = [...forecasts.values()].map((e) => ({
  ...e, got: reported.get(`${e.id}|${e.date}`),
  scaled: Object.entries(e.by).map(([id, v]) => (UNSCALED.has(id) ? v : v * e.factor)),
})).filter((e) => e.got != null && e.scaled.length >= 4);
const snowy = rows.filter((e) => e.got >= 1 || Math.max(...Object.values(e.by)) >= 1);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const line = (name, set, of) => {
  const off = set.map((e) => [of(e), e.got]).filter(([v]) => v != null).map(([v, got]) => v - got);
  if (off.length) console.log(`  ${name.padEnd(32)} off by ${mean(off.map(Math.abs)).toFixed(2)}″  leans ${mean(off) >= 0 ? '+' : ''}${mean(off).toFixed(2)}″  (${off.length})`);
};
console.log(`${snowy.length} snowy forecasts of ${rows.length}, ${new Set(snowy.map((e) => e.date)).size} days`);
for (const lead of [1, 2, 3]) {
  const set = snowy.filter((e) => e.lead === lead);
  console.log(`${lead} day${lead > 1 ? 's' : ''} ahead`);
  for (const id of new Set(set.flatMap((e) => Object.keys(e.by)))) line(id, set, (e) => e.by[id]);
  line('middle, corrected', set, (e) => spread(e.scaled).mid);
  for (const area of new Set(set.map((e) => e.area))) line(`  ${area}`, set.filter((e) => e.area === area), (e) => spread(e.scaled).mid);
}
const wet = rows.filter((e) => spread(e.scaled).hi >= 0.5);
for (const [name, fn] of [['middle half', spread], ['full spread (shown)', fullSpread]]) {
  const inside = wet.filter((e) => { const s = fn(e.scaled); return e.got >= s.lo - 0.5 && e.got <= s.hi + 0.5; });
  console.log(`Range, ${name}: held the report ${Math.round((100 * inside.length) / wet.length)}% of ${wet.length} times`);
}
