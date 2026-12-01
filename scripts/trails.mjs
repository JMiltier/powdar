// Each resort's runs and lifts for its trail map (public/trails/<id>.json), from OpenSkiMap's export of
// OpenStreetMap ski data (openskimap.org; © OpenStreetMap contributors, ODbL). Trails change little:
// run once a season, or when a resort adds terrain. Downloads ~1 GB (worldwide), keeps ~1 MB.
//   node scripts/trails.mjs            (downloads to /tmp/osm first if the files aren't there)
// Each file: { area: OpenSkiMap's ski area name, runs: [{ n: name, l: level, g: groomed, c: [[lat, lon]…] }],
// lifts: [{ n, t: type, c }] }, coordinates to 5 decimals (about a meter), lines simplified.
import { createReadStream, existsSync, mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { execFileSync } from 'node:child_process';
import { RESORTS } from '../src/resorts.js';
import { UT_RESORTS } from '../src/resorts-ut.js';
import { TAHOE_RESORTS, MAMMOTH_RESORTS, SOCAL_RESORTS } from '../src/resorts-ca.js';
import { TRAIL_LABELS } from '../src/trail-labels.js';
import { nameParts, isOpenName } from '../public/views.js';

const DIR = '/tmp/osm';
const SRC = 'https://tiles.openskimap.org/geojson';
mkdirSync(DIR, { recursive: true });
for (const f of ['runs', 'lifts']) {
  if (!existsSync(`${DIR}/${f}.geojson`)) execFileSync('curl', ['-s', '--compressed', '-o', `${DIR}/${f}.geojson`, `${SRC}/${f}.geojson`], { stdio: 'inherit' });
}
const resorts = [...RESORTS, ...UT_RESORTS, ...TAHOE_RESORTS, ...MAMMOTH_RESORTS, ...SOCAL_RESORTS];
// Where OpenSkiMap's ski area for a resort goes by a name ours doesn't match.
const AREA_NAMES = {
  palisades: ['Palisades Tahoe', 'Olympic Valley'],
  'alpine-meadows': ['Alpine Meadows'],
  'arapahoe-basin': ['Arapahoe Basin'],
  'woodward-park-city': ['Woodward Park City', 'Gorgoza'],
};

const km = ([a1, o1], [a2, o2]) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((a2 - a1) * rad) / 2) ** 2 + Math.cos(a1 * rad) * Math.cos(a2 * rad) * Math.sin(((o2 - o1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const words = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !['ski', 'resort', 'mountain', 'area', 'the', 'at', 'tahoe', 'mt', 'mount'].includes(w));
const similar = (a, b) => {
  const A = new Set(words(a));
  const B = words(b);
  return B.length && A.size ? B.filter((w) => A.has(w)).length / Math.max(A.size, B.length) : 0;
};
// The western US (our areas), for a quick first filter.
const inWest = ([lon, lat]) => lon > -125 && lon < -104 && lat > 32 && lat < 42.5;
const lines = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : []);

// Douglas–Peucker on [lon, lat], tolerance in degrees (~8 m).
function simplify(pts, tol = 0.00008) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts.at(-1)];
  let max = 0;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = dx || dy ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
    const d = Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
    if (d > max) { max = d; idx = i; }
  }
  return max > tol ? [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)] : [a, b];
}
const r5 = (v) => Math.round(v * 1e5) / 1e5;
const LEVEL = { novice: 'green', easy: 'green', intermediate: 'blue', advanced: 'black', expert: 'double', freeride: 'double', extreme: 'double' };

async function* features(file) {
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    if (!line.startsWith('{"type":"Feature"')) continue;
    yield JSON.parse(line.replace(/,\s*$/, ''));
  }
}

// Read both files once, keeping western features with their ski areas.
const kept = { runs: [], lifts: [] };
const areas = new Map(); // id → { name, pts: [] }
for (const kind of ['runs', 'lifts']) {
  for await (const f of features(`${DIR}/${kind}.geojson`)) {
    const segs = lines(f.geometry);
    if (!segs.length || !inWest(segs[0][0])) continue;
    const p = f.properties;
    if (kind === 'runs' && !(p.uses ?? []).includes('downhill')) continue;
    if (p.status && !['operating', null].includes(p.status)) continue;
    const ids = (p.skiAreas ?? []).map((a) => a.properties?.id ?? a.id).filter(Boolean);
    for (const a of p.skiAreas ?? []) {
      const id = a.properties?.id ?? a.id;
      if (!id) continue;
      if (!areas.has(id)) areas.set(id, { name: a.properties?.name ?? null, pts: [] });
      const e = areas.get(id);
      if (e.pts.length < 40) e.pts.push([segs[0][0][1], segs[0][0][0]]);
    }
    kept[kind].push({ ids, segs, p });
  }
  console.log(`${kind}: ${kept[kind].length} in the West`);
}
for (const e of areas.values()) e.at = [e.pts.reduce((s, x) => s + x[0], 0) / e.pts.length, e.pts.reduce((s, x) => s + x[1], 0) / e.pts.length];

// Each resort's ski area: the best name match within 10 km, nearer breaking ties.
mkdirSync(new URL('../public/trails/', import.meta.url), { recursive: true });
let total = 0;
for (const r of resorts) {
  const names = AREA_NAMES[r.id] ?? [r.name, r.short];
  const cands = [...areas.entries()].map(([id, e]) => ({ id, e, d: km(r.at, e.at), s: Math.max(...names.map((n) => similar(n, e.name))) }))
    .filter((c) => c.d < 10 && c.s > 0).sort((a, b) => b.s - a.s || a.d - b.d);
  const best = cands[0];
  if (!best) { console.log(`  ${r.id}: no ski area found`); continue; }
  const pick = (kind) => kept[kind].filter((f) => f.ids.includes(best.id));
  const runs = pick('runs').flatMap((f) => f.segs.map((c) => ({
    n: f.p.name ?? null, l: LEVEL[f.p.difficulty] ?? null, ...(f.p.grooming && f.p.grooming !== 'backcountry' ? {} : {}),
    c: simplify(c).map(([lon, lat]) => [r5(lat), r5(lon)]),
  }))).filter((x) => x.c.length >= 2);
  // (Lifts bottom to top, by their own elevations: the trail map's ways down end at a lift's bottom.)
  const upward = (c) => (c.length > 1 && c[0].length >= 3 && c.at(-1).length >= 3 && c[0][2] > c.at(-1)[2] ? [...c].reverse() : c);
  const lifts = pick('lifts').flatMap((f) => f.segs.map((c) => ({
    n: f.p.name ?? null, t: f.p.liftType ?? null, c: simplify(upward(c)).map(([lon, lat]) => [r5(lat), r5(lon)]),
  })));
  // Junctions: simplifying drops the points where one run meets another partway along, and a run's end
  // then seems to stop short of the run it joins (the trail map's network joins points, public/views.js
  // waysThrough). So each run and lift end within 25 m of another line gets a point added there.
  const lines = [...runs, ...lifts];
  const toM = (p, q) => Math.hypot((p[0] - q[0]) * 111_000, (p[1] - q[1]) * 111_000 * Math.cos((p[0] * Math.PI) / 180));
  for (const line of lines) {
    for (const end of [line.c[0], line.c.at(-1)]) {
      for (const other of runs) {
        if (other === line) continue;
        let best = null;
        for (let k = 0; k < other.c.length - 1; k++) {
          const [a, b] = [other.c[k], other.c[k + 1]];
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const t = dx || dy ? Math.max(0, Math.min(1, ((end[0] - a[0]) * dx + (end[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
          const q = [a[0] + t * dx, a[1] + t * dy];
          const d = toM(end, q);
          if (t > 0.02 && t < 0.98 && d <= 25 && (!best || d < best.d)) best = { k, q, d };
        }
        if (best) other.c.splice(best.k + 1, 0, [r5(best.q[0]), r5(best.q[1])]);
      }
    }
  }
  // The curated names (src/trail-labels.js) at their lift's end: its lowest point for a base village,
  // its highest for an area at the top (by the lifts' own elevations).
  const labels = [];
  for (const [n, end, liftName] of TRAIL_LABELS[r.id] ?? []) {
    const pts = pick('lifts').filter((f) => isOpenName(f.p.name, [nameParts(liftName)])).flatMap((f) => f.segs.flat()).filter((pt) => pt.length >= 3);
    if (!pts.length) { console.log(`  ${r.id}: no lift "${liftName}" for "${n}"`); continue; }
    const at = pts.reduce((m, pt) => ((end === 'top' ? pt[2] > m[2] : pt[2] < m[2]) ? pt : m));
    labels.push({ n, k: end === 'bottom' ? 'base' : 'area', c: [r5(at[1]), r5(at[0])] });
  }
  // (The places already found stay until a new list replaces them: Overpass is often busy.)
  const url = new URL(`../public/trails/${r.id}.json`, import.meta.url);
  const before = existsSync(url) ? JSON.parse((await import('node:fs')).readFileSync(url, 'utf8')) : null;
  const json = JSON.stringify({ area: best.e.name, runs, lifts, ...(labels.length ? { labels } : {}), ...(before?.places ? { places: before.places } : {}) });
  total += json.length;
  await writeFile(new URL(`../public/trails/${r.id}.json`, import.meta.url), json);
  console.log(`  ${r.id.padEnd(20)} ${String(best.e.name).padEnd(28)} ${best.d.toFixed(1)} km  runs ${runs.length}  lifts ${lifts.length}  ${(json.length / 1024).toFixed(0)} KB`);
}
console.log(`Wrote ${(total / 1024).toFixed(0)} KB of trail maps.`);

// Landmarks for orientation: the towns, villages and neighborhoods around each resort and its named
// peaks (OpenStreetMap, through Overpass; one request for every resort). Each file gets places:
// [{ n: name, k: 'town' | 'village' | 'hamlet' | 'area' | 'peak', c: [lat, lon] }]. If Overpass is
// down, the places already in a file stay.
const files = resorts.map((r) => ({ r, url: new URL(`../public/trails/${r.id}.json`, import.meta.url) })).filter(({ url }) => existsSync(url));
const boxOf = (d) => {
  const pts = [...d.runs, ...d.lifts].flatMap((x) => x.c);
  const lat = pts.map((p) => p[0]);
  const lon = pts.map((p) => p[1]);
  return [Math.min(...lat), Math.min(...lon), Math.max(...lat), Math.max(...lon)];
};
const trails = await Promise.all(files.map(async (f) => ({ ...f, d: JSON.parse(await (await import('node:fs/promises')).readFile(f.url, 'utf8')) })));
const PAD = 0.025; // (asked for generously; kept by distance to the terrain itself, below)
const clauses = trails.filter((t) => t.d.runs.length || t.d.lifts.length).flatMap((t) => {
  const [a, b, c, d] = boxOf(t.d);
  const box = [a - PAD, b - PAD, c + PAD, d + PAD].join(',');
  return [`node["place"~"^(town|village|hamlet|suburb|neighbourhood|quarter|locality)$"](${box});`, `node["natural"="peak"]["name"](${[a, b, c, d].join(',')});`];
}).join('');
let osm = null;
for (let attempt = 0; attempt < 6 && !osm; attempt++) {
  for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      const res = await fetch(ep, { method: 'POST', body: `data=${encodeURIComponent(`[out:json][timeout:180];(${clauses});out body;`)}`, headers: { 'User-Agent': 'Powdar/1.0 (github.com/JMiltier/powdar)', 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(200_000) });
      const text = await res.text();
      if (text.startsWith('{')) { osm = JSON.parse(text); break; }
    } catch { /* the next one, or wait and try again */ }
  }
  if (!osm) await new Promise((res) => setTimeout(res, 15_000));
}
if (!osm) console.log('Overpass unreachable: places left as they were.');
else {
  const KIND = { town: 'town', village: 'village', hamlet: 'hamlet', suburb: 'area', neighbourhood: 'area', quarter: 'area', locality: 'area' };
  for (const t of trails) {
    // Kept by how near they are to the resort's own lifts and runs: a town or village within 2 km (the
    // base villages: Keystone's sits beyond the runs' corner), a hamlet, neighborhood or peak within 1 km
    // (not the next valley's: Brighton and Solitude, over the ridge from Park City).
    const pts = [...t.d.runs, ...t.d.lifts].flatMap((x) => x.c);
    const near = (e) => Math.min(...pts.map((p) => km(p, [e.lat, e.lon])));
    const reach = (e) => (e.tags.natural === 'peak' ? 1 : ['town', 'village'].includes(e.tags.place) ? 2 : 1);
    const seen = new Set();
    t.d.places = osm.elements
      .filter((e) => e.tags?.name && !/^\d+$/.test(e.tags.name) && pts.length && near(e) <= reach(e))
      .map((e) => ({ n: e.tags.name, k: e.tags.natural === 'peak' ? 'peak' : KIND[e.tags.place], c: [r5(e.lat), r5(e.lon)] }))
      .filter((p) => p.k && !seen.has(p.n) && seen.add(p.n));
    await writeFile(t.url, JSON.stringify(t.d));
  }
  console.log(`Places: ${trails.reduce((n, t) => n + t.d.places.length, 0)} towns, villages and peaks.`);
}
