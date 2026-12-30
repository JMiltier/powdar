import { createSnowMap, CREDITS, satTile, SNOW_RAMP, SNOW_COLOR, CAST_AMOUNTS } from './map.js?v=__V__';
import { weatherIcon, UI } from './icons.js?v=__V__';
import * as V from './views.js?v=__V__';
// The page and this code can come from two deploys (GitHub serves the newest file whatever ?v= asks for,
// and phones keep the page for 10 minutes): then both are fetched afresh and the page reopened, once,
// before anything is drawn.
if (/^[0-9a-f]{8}$/.test('__V__') && document.documentElement.dataset.v !== '__V__') {
  let tried = true;
  try { tried = sessionStorage.getItem('cs:matched') === '__V__'; sessionStorage.setItem('cs:matched', '__V__'); } catch { /* no storage: leave it */ }
  if (!tried) {
    const signal = AbortSignal.timeout(5000);
    const fresh = await Promise.all(['./', import.meta.url].map((u) => fetch(u, { cache: 'reload', signal }).then((r) => r.ok && r.arrayBuffer()))).catch(() => [false]);
    if (fresh.every(Boolean)) {
      location.reload();
      await new Promise(() => {});
    }
  }
}
// A total that's the mountain's size from its trail map, not its own feed's (src/report.js withMountainSize): ~25.
const tot = (x) => `${x.about ? '~' : ''}${x.total}`;

// One data file per area (data/app/co.json…: the build's data without what only the build reads,
// src/slim.js), plus an index of states for the picker.
const dataUrl = (code) => `data/app/${code.toLowerCase()}.json`;
const STATES_URL = 'states.json';
// Colorado only for now. Set to true (and build with US_STATES=1) to bring back the state picker and
// every other state's map.
const ALL_STATES = false;
// The ski areas, each its own tight map: pinch out on one for the West, then tap another. at: where
// its bubble sits on the West map (side: right of that spot, left, or C centered on it); box: where
// its resorts are.
const AREAS = [
  { code: 'CO', name: 'Colorado', at: [36.95, -106.6], home: [[37, -109.05], [41, -102.05]], box: [[37.4, -108.2], [40.55, -105.4]] },
  { code: 'UT', name: 'Utah', at: [41.95, -112.9], home: [[37, -114.05], [42, -109.05]], box: [[37.6, -112.95], [42.0, -111.4]] },
  { code: 'TAHOE', name: 'Tahoe', at: [39.05, -119.6], box: [[38.15, -120.42], [39.4, -119.85]] },
  { code: 'MAMMOTH', name: 'Mammoth', at: [37.3, -118.75], box: [[37.6, -119.12], [37.8, -118.98]] },
  { code: 'SOCAL', name: 'SoCal', at: [33.95, -117.25], box: [[34.18, -117.72], [34.4, -116.83]] },
];
// Every area (or, nationwide, state) with resorts. Anything else in the address or storage is ignored
// (e.g. an old bad "#half").
const STATE_CODES = !ALL_STATES ? new Set(AREAS.map((a) => a.code)) : new Set(["CO", "AK", "AZ", "CA", "CT", "IA", "ID", "IL", "IN", "MA", "MD", "ME", "MI", "MN", "MO", "MT", "NC", "ND", "NH", "NJ", "NM", "NV", "NY", "OH", "OR", "PA", "SD", "TN", "UT", "VA", "VT", "WA", "WI", "WV", "WY"]);
const validCode = (c) => (c && STATE_CODES.has(String(c).toUpperCase()) ? String(c).toUpperCase() : null);
const STORE = {
  data: 'cs:data', favs: 'cs:favs', metric: 'cs:metric', snowDepth: 'cs:snowCover', layer: 'cs:layer', openOnly: 'cs:openOnly', favsOnly: 'cs:favsOnly', pass: 'cs:pass', sort: 'cs:sort', order: 'cs:order', unit: 'cs:unit', dist: 'cs:dist', labels: 'cs:labels', snowStyle: 'cs:snowStyle2', panel: 'cs:panel',
  state: 'cs:state', states: 'cs:states', theme: 'cs:theme',
};
const RELOAD_AFTER_MS = 10 * 60_000;
const WIDE = window.matchMedia('(min-width: 900px)');
const DARK = window.matchMedia('(prefers-color-scheme: dark)');

// Light, dark, or "auto" (follow the phone). index.html applies the saved choice before first paint.
function applyTheme(pick) {
  let choice = pick ?? 'auto';
  try {
    if (pick) localStorage.setItem(STORE.theme, pick);
    else choice = localStorage.getItem(STORE.theme) ?? 'auto';
  } catch { /* storage blocked: this visit only */ }
  const dark = choice === 'dark' || (choice === 'auto' && DARK.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#161e29' : '#ffffff';
  state.map?.setTheme(); // (only called once `state` exists: at startup's end and on changes)
  west?.setTheme();
  for (const b of document.querySelectorAll('[data-theme-pick]')) b.setAttribute('aria-pressed', String(b.dataset.themePick === choice));
}

const SURFACE = {
  P: 'Powder', PDR: 'Powder', PP: 'Packed powder', 'P/PP': 'Powder & packed powder', MG: 'Machine groomed',
  MMS: 'Machine-made snow', MM: 'Machine-made snow', HP: 'Hard pack', SC: 'Spring conditions', SPR: 'Spring conditions', WP: 'Wet packed',
  VC: 'Variable', LG: 'Loose granular', LSGR: 'Loose granular', FG: 'Frozen granular', WG: 'Wet granular', ICY: 'Icy',
};
const SOURCE_NAMES = {
  nws: 'National Weather Service', ecmwf_ifs025: 'European ECMWF', gfs_seamless: 'American GFS/HRRR', gem_seamless: 'Canadian GEM', icon_seamless: 'German ICON', ncep_nbm_conus: 'NOAA Blend (NBM)', ukmo_global_deterministic_10km: 'UK Met Office',
};

// What the map and list show. `steps` are the upper bounds of each color level.
const METRICS = {
  // The resort's own report while it's current, otherwise the weather models' estimate (last24).
  new24: {
    kind: 'snow', get: (r) => last24(r).v, est: (r) => last24(r).est,
    steps: [1, 3, 6, 12], top: 'Most, last 24 hrs',
  },
  // The last 3 days: the resort's own 72-hour figure where it gives one (Wolf Creek), otherwise its
  // last three reported days added up, the models' estimate filling any day it didn't report (est.).
  // The last week, the same way: the resort's own 7-day total, else its reported days added up, the
  // models filling any day it didn't report (est.). (Measured, unlike a 14-day forecast: worth a view.)
  past7: {
    kind: 'snow', get: (r) => past7(r).v, est: (r) => past7(r).est,
    steps: [2, 6, 12, 24], top: 'Most, last 7 days',
  },
  past72: {
    kind: 'snow', get: (r) => past72(r).v, est: (r) => past72(r).est,
    steps: [1, 3, 6, 12], top: 'Most, last 3 days',
  },
  // What the next morning's report should say: from the resort's latest report to the next 7 AM (what's
  // fallen since, estimated, and what's forecast); +3d, that and the two report days after it
  // (public/views.js ahead). (The old +7d is gone: days 4–7 were too unsure to rank resorts by.)
  next24: { kind: 'snow', get: (r) => r.forecast?.next24, range: (r) => r.forecast?.next24Range, steps: [1, 3, 6, 12], top: 'Most by morning' },
  next72: { kind: 'snow', get: (r) => r.forecast?.next72, range: (r) => r.forecast?.next72Range, steps: [1, 3, 6, 12], top: 'Most, next 3 days' },

  // Snowpack at the nearest SNOTEL station as a % of normal for the date.
  season: { kind: 'season', get: (r) => station(r)?.pct ?? null },
  // Base depth: the resort's own report when it gives one (usually once open), otherwise the natural
  // snow on the ground (naturalDepth: the nearest snow station's measurement, else NOAA's
  // modelled snow depth at the resort (marked est.).
  base: {
    kind: 'base', get: (r) => r.report?.depth ?? naturalDepth(r)?.v ?? null, est: (r) => r.report?.depth == null,
    steps: [6, 12, 24, 48], top: 'Deepest base',
  },
  dates: { kind: 'dates' },
};

const $ = (sel) => document.querySelector(sel);
// The address says what's open, so it can be shared: #co (the list), #co/keystone (a resort),
// #co/colorado (the state overview).
const routeParts = () => decodeURIComponent(location.hash.slice(1)).toLowerCase().split('/');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: fine */ }
};

const state = {
  data: null,
  loadedAt: 0,
  favs: new Set(read(STORE.favs, [])),
  metric: METRICS[read(STORE.metric, 'new24')] ? read(STORE.metric, 'new24') : 'new24',
  openOnly: read(STORE.openOnly, false),
  favsOnly: read(STORE.favsOnly, false),
  pass: read(STORE.pass, 'all'), // 'all', 'epic', 'ikon', 'indy' or 'other'
  snowStyle: read(STORE.snowStyle, 'color'), // how snow on the ground is drawn (tap its key to cycle)
  unit: read(STORE.unit, 'F'), // temperatures in 'F' or 'C' (the data is always °F)
  // What the map shows of the resorts: 'all' (labels and dots), 'dots' (to see the weather) or 'none'
  // (just the map). (An older saved true/false means all/dots.)
  marks: ((v) => (v === true ? 'all' : v === false ? 'dots' : ['all', 'dots', 'none'].includes(v) ? v : 'all'))(read(STORE.labels, 'all')),
  dist: read(STORE.dist, 'imperial'), // snow, depth and wind: 'imperial' (in, mph) or 'metric' (cm, km/h)
  sort: read(STORE.sort, 'value'),
  order: read(STORE.order, []), // the user's own order (sort "mine"), resort ids // the list: 'name' (A–Z), 'value' (the map view's number) or 'open'
  // The map overlay: 'snow' (on the ground; the default), 'radar', 'outlook' or 'none'.
  layer: read(STORE.layer, null) ?? (read(STORE.snowDepth, true) ? 'snow' : 'none'),
  outlookSeason: null, // e.g. "NDJ 2026-2027", once the outlook has loaded
  radar: { time: null, playing: false, count: 0 }, // the radar loop's current frame
  cast: { day: 1, amount: 1, areas: null }, // the snow forecast's period and amount
  tempView: read('cs:tempView', 'season'), // the temperature chart: 'season' (the default) or 'close' (4 weeks)
  openDay: null, // the forecast day opened in a resort's page (YYYY-MM-DD)
  openHour: null, // the hour picked on its hourly chart (0–23), or null for now (noon on other days)
  satDate: null, // the satellite views' day (YYYY-MM-DD), newest real one by default
  satLatest: null,
  selected: null,
  sheet: 'peek',
  pastSeason: null, // a past season like '2024-25' to show in the season chart, or null for this one
  panelOpen: read(STORE.panel, true), // wide screens: the resort list on the left
  map: null,
  // Which state: from the address, else the one picked last time on this device. A first-time visitor
  // gets the state picker (Colorado shows behind it).
  code: validCode(routeParts()[0]) ?? validCode(read(STORE.state, null)) ?? 'CO',
  firstVisit: ALL_STATES && !validCode(routeParts()[0]) && !validCode(read(STORE.state, null)),
  states: read(STORE.states, null), // the picker's list
};

// ---------- formatting ----------

// Snow, depth, snow water and wind in the chosen units (the data is always inches and mph).
const metric = () => state.dist === 'metric';
// Snow: 0 → 0″, a dusting → <1″, otherwise whole inches (or centimeters).
function inches(v) {
  if (v == null) return '–';
  if (!metric()) return v === 0 ? '0″' : v < 1 ? '<1″' : `${Math.round(v)}″`;
  const cm = v * 2.54;
  return v === 0 ? '0 cm' : cm < 1 ? '<1 cm' : `${Math.round(cm)} cm`;
}
// A depth (base, snow on the ground): whole inches or centimeters.
const depth = (v) => (v == null ? '–' : metric() ? `${Math.round(v * 2.54)} cm` : `${Math.round(v)}″`);
// A bare number for tight spots (the snow-by-day bars): inches or centimeters, no unit.
const snowNum = (v) => Math.round(metric() ? v * 2.54 : v);
// Snow water (the snowpack charts): tenths of an inch, or millimeters.
const water = (v) => (metric() ? `${Math.round(v * 25.4)} mm` : `${v.toFixed(1)}″`);
// "2–5″", or nothing when the forecasts agree (or it's all under an inch).
function rangeText(range) {
  if (!range) return '';
  const [lo, hi] = range.map((v) => Math.round(metric() ? v * 2.54 : v));
  return hi >= 1 && hi !== lo ? `${lo}–${hi}${metric() ? ' cm' : '″'}` : '';
}
// "20:00" → "8 PM", "16:30" → "4:30 PM".
const hourText = (hm) => {
  const [h, m] = hm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};
// The area's own time zone (Colorado and Utah: Mountain; California: Pacific).
const areaZone = () => state.data?.tz ?? 'America/Denver';
const denverHour = () => Number(V.dateFormat('en-US', { timeZone: areaZone(), hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
const monthDay = (ymd) => V.dateFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${ymd}T12:00:00Z`));
const weekday = (ymd, today) => (ymd === today ? 'Today' : V.dateFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${ymd}T12:00:00Z`)));

// "10:42 AM" in Colorado time.
const clock = (iso) => V.dateFormat('en-US', { timeZone: areaZone(), hour: 'numeric', minute: '2-digit' }).format(new Date(typeof iso === 'number' ? iso : isoMs(iso)));

function timeAgo(iso) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  return hrs < 48 ? `${hrs} hr ago` : `${Math.round(hrs / 24)} days ago`;
}

function level(value, steps) {
  if (value == null) return 'none';
  if (value === 0) return 0;
  const i = steps.findIndex((s) => value < s);
  return i === -1 ? steps.length + 1 : i + 1;
}

// "Season Oct 28 – May 10", or as much of it as we know.
// The resort's website as people say it: "vail.com", "skiloveland.com".
const siteName = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'Website'; } };
// The usual "opens in a new tab" icon: a box with an arrow leaving it.
const EXT_ICON = '<svg class="ext-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ---------- filters ----------
// Which multi-resort pass each Colorado resort is on, 2026–27 (the rest are "Other": their own passes).
// Telluride is 7 days on Epic; Aspen Snowmass's four mountains share 7 days on Ikon.
const PASSES = {
  epic: ['vail', 'beaver-creek', 'breckenridge', 'keystone', 'crested-butte', 'telluride', 'park-city'],
  ikon: ['arapahoe-basin', 'copper-mountain', 'winter-park', 'steamboat', 'eldora', 'aspen-mountain', 'aspen-highlands', 'buttermilk', 'snowmass',
    'alta', 'snowbird', 'brighton', 'solitude', 'deer-valley', 'snowbasin'],
  indy: ['loveland', 'sunlight', 'powderhorn', 'granby-ranch', 'echo-mountain', 'howelsen-hill'],
};
const PASS_NAMES = { all: 'All', epic: 'Epic', ikon: 'Ikon', indy: 'Indy', other: 'Other' };
const passOf = (r) => Object.keys(PASSES).find((p) => PASSES[p].includes(r.id)) ?? 'other';
const filtering = () => state.openOnly || state.favsOnly || state.pass !== 'all';
function matches(r) {
  return (!state.openOnly || isOpenish(r)) && (!state.favsOnly || state.favs.has(r.id)) && (state.pass === 'all' || passOf(r) === state.pass);
}
// The chip says what's on: "Filter", or e.g. "Ikon · Open · ★".
function syncFilters() {
  const parts = [state.pass !== 'all' && PASS_NAMES[state.pass], state.openOnly && 'Open', state.favsOnly && '★'].filter(Boolean);
  const btn = $('#filter-btn');
  btn.querySelector('span').textContent = parts.length ? parts.join(' · ') : 'Filter';
  btn.classList.toggle('on', parts.length > 0);
  $('#f-open').checked = state.openOnly;
  $('#f-favs').checked = state.favsOnly;
  for (const b of document.querySelectorAll('[data-pass]')) b.setAttribute('aria-pressed', String(b.dataset.pass === state.pass));
}
function openFilters(open) {
  const pop = $('#filters');
  pop.hidden = !open;
  $('#filter-btn').setAttribute('aria-expanded', String(open));
  if (!open) return;
  // Below the chip when there's room, otherwise above it.
  const r = $('#filter-btn').getBoundingClientRect();
  const h = pop.offsetHeight;
  pop.style.right = `${Math.max(8, innerWidth - r.right)}px`;
  pop.style.top = r.bottom + 8 + h < innerHeight ? `${r.bottom + 8}px` : `${Math.max(8, r.top - 8 - h)}px`;
}

// ---------- map view ----------
// Satellite views ('sat', 'satsnow') are a background photo with no overlay; the rest are an overlay
// on the shaded relief.
const SAT_VIEWS = ['sat', 'satsnow'];
const isoDay = (d) => d.toISOString().slice(0, 10);
const addDays = (iso, n) => isoDay(new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5));
// The newest day with a real picture: today's (UTC) once the satellite has passed over Colorado
// (early afternoon), else yesterday's. An empty day's tile is a tiny all-black image.
async function latestSatDay() {
  const today = isoDay(new Date());
  try {
    const url = satTile('sat', today).replace('{z}/{y}/{x}', '7/48/26');
    const res = await fetch(url);
    if (res.ok && (await res.blob()).size > 6000) return today;
  } catch { /* fall through */ }
  return addDays(today, -1);
}
// The map showing now: the West's, while it's open, or the area's. (Only that one draws its layer.)
const shownMap = () => (west && !$('#west').hidden ? west : state.map);
async function applyLayer() {
  const m = shownMap();
  if (!m) return;
  if (SAT_VIEWS.includes(state.layer)) {
    m.setLayer('none');
    if (!state.satLatest) {
      state.satLatest = await latestSatDay();
      state.satDate ??= state.satLatest;
      render();
    }
    m.setBase(state.layer, state.satDate);
  } else {
    m.setBase('terrain');
    m.setSnowStyle(state.snowStyle);
    m.setLayer(state.layer);
  }
}
function stepSatDay(n) {
  const next = addDays(state.satDate, n);
  if (next > state.satLatest || next < addDays(state.satLatest, -30)) return;
  state.satDate = next;
  shownMap()?.setBase(state.layer, next);
  render();
}
const satDayText = (iso) => (iso ? V.dateFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)) : 'Latest');

// ---------- map overlay ----------

// Pop-up menus close as soon as you touch anywhere else, scroll the list or drag the panel (a scroll
// or drag isn't a click, so they used to stay open, floating over the list).
const POPUPS = [['#filters', '#filter-btn', () => openFilters(false)], ['#layers', '#snow-btn', () => openLayers(false)],
  ['#credits', '#info-btn', () => { $('#credits').hidden = true; $('#info-btn').setAttribute('aria-expanded', 'false'); }]];
function closePopups(except) {
  for (const [pop, , close] of POPUPS) if (pop !== except && !$(pop).hidden) close();
}
document.addEventListener('pointerdown', (e) => {
  for (const [pop, btn, close] of POPUPS) {
    if (!$(pop).hidden && !e.target.closest(`${pop}, ${btn}`)) close();
  }
}, true);
$('#sheet-body').addEventListener('scroll', () => closePopups(), { passive: true });
$('#grab').addEventListener('pointerdown', (e) => { if (!e.target.closest('#filter-btn')) closePopups(); });

function openLayers(open) {
  $('#layers').hidden = !open;
  $('#snow-btn').setAttribute('aria-expanded', String(open));
  if (open) shownMap()?.warmRadar();
}

const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>';
// "3:05 PM": the frame's own time (the newest is usually several minutes old, so never "now").
function radarTimeText() {
  const { time, loading, failed } = state.radar;
  if (!time) return loading ? 'Loading…' : failed ? 'No radar' : 'Latest';
  return V.dateFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(time));
}
function syncRadarKey() {
  const btn = $('#radar-play');
  if (!btn) return;
  btn.innerHTML = state.radar.playing ? PAUSE_ICON : PLAY_ICON;
  btn.setAttribute('aria-label', state.radar.playing ? 'Pause' : 'Play the last hour');
  btn.disabled = state.radar.count < 2;
  $('#radar-time').textContent = radarTimeText();
}

// "NDJ 2026-2027" → "Nov–Jan".
const MONTH_LETTERS = ['JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ', 'DJF'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function seasonSpan(valid) {
  const i = MONTH_LETTERS.indexOf(String(valid ?? '').slice(0, 3));
  return i < 0 ? 'next 3 months' : `${MONTH_NAMES[i]}–${MONTH_NAMES[(i + 2) % 12]}`;
}

const SNOW_STYLES = ['color', 'shaded', 'volume', 'contours'];
const SNOW_STYLE_NAMES = { color: 'Colors', shaded: 'Shaded', volume: 'Volume', contours: 'Contours' };

// The key along the bottom of the map, for whichever overlay is showing.
function legendFor(layer) {
  if (SAT_VIEWS.includes(layer)) {
    const newest = state.satDate && state.satDate >= state.satLatest;
    return `<button type="button" class="day-step" data-sat-step="-1" aria-label="Day before">‹</button>
      <span class="radar-time">${esc(satDayText(state.satDate))}</span>
      <button type="button" class="day-step" data-sat-step="1" aria-label="Day after" ${newest ? 'disabled' : ''}>›</button>
      <span class="legend-keys">${layer === 'satsnow' ? '<i class="sw-mini sw-cyan"></i><span>Snow</span><i class="sw-mini sw-white"></i><span>Cloud</span>' : '<span>NASA satellite photo</span>'}</span>`;
  }
  if (layer === 'snowcast') {
    const { day, amount, areas, any = true } = state.cast;
    const amt = (v) => (metric() ? `${Math.round(v * 2.54)} cm` : `${v}″`);
    const period = ['Next 24h', '24–48h', '48–72h'][day - 1];
    return `<button type="button" class="day-step" data-cast-day="-1" aria-label="Earlier" ${day <= 1 ? 'disabled' : ''}>‹</button>
      <span class="radar-time">${period}</span>
      <button type="button" class="day-step" data-cast-day="1" aria-label="Later" ${day >= 3 ? 'disabled' : ''}>›</button>
      ${any ? '' : '<span class="muted">None expected</span>'}
      <button type="button" class="snow-style" data-cast-amount ${any ? '' : 'hidden'} aria-label="Chance of at least ${amount} inches; tap for another amount">${amt(amount)}+<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8a5 5 0 0 1 8.6-3.5M13 8a5 5 0 0 1-8.6 3.5M11.5 2v2.7H8.8M4.5 14v-2.7h2.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <span class="legend-keys cast-key" ${any ? '' : 'hidden'}>${areas === 0 ? `<span class="muted">None at ${amt(amount)}+</span>`
        : '<i class="c1"></i><i class="c2"></i><i class="c3"></i><span>10–70%+</span>'}</span>`;
  }
  if (layer === 'radar') {
    return `<button type="button" class="radar-play" id="radar-play" aria-label="Play the last hour" ${state.radar.count > 1 ? '' : 'disabled'}>${state.radar.playing ? PAUSE_ICON : PLAY_ICON}</button>
      <span class="radar-time" id="radar-time">${radarTimeText()}</span>
      <span class="legend-keys"><span>Light</span><i class="ramp ramp-radar" aria-hidden="true"></i><span>Heavy</span><i class="sw-mini sw-cloud" aria-hidden="true"></i><span>Clouds</span></span>`;
  }
  if (layer === 'outlook') {
    return `<span class="legend-title">${esc(seasonSpan(state.outlookSeason))} outlook</span><span class="legend-keys"><span>Drier</span><i class="ramp ramp-outlook" aria-hidden="true"></i><span>Wetter</span><span class="muted">· ${esc(seasonSpan(state.outlookSeason))}</span></span>`;
  }
  // What the colors are (not the view's new snow; tap to change how they're drawn), then depth steps colored as the map draws them.
  const ramp = state.snowStyle === 'color' ? SNOW_COLOR : SNOW_RAMP;
  const step = (cls, label) => {
    const [r, g, b, a] = ramp[cls];
    return `<span class="depth-step"><i style="background:linear-gradient(rgba(${r},${g},${b},${(a / 255).toFixed(2)}),rgba(${r},${g},${b},${(a / 255).toFixed(2)})),#6f7886"></i>${label}</span>`;
  };
  const next = SNOW_STYLES[(SNOW_STYLES.indexOf(state.snowStyle) + 1) % SNOW_STYLES.length];
  return `<button type="button" class="snow-style" data-snow-cycle aria-label="Snow on the ground, drawn as: ${SNOW_STYLE_NAMES[state.snowStyle]}. Tap for ${SNOW_STYLE_NAMES[next]}.">Snow on ground<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8a5 5 0 0 1 8.6-3.5M13 8a5 5 0 0 1-8.6 3.5M11.5 2v2.7H8.8M4.5 14v-2.7h2.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    <span class="legend-keys depth-steps">${(metric() ? ['3 cm', '10 cm', '30 cm', '60 cm', '1.5 m', '2.4 m+'] : ['1″', '4″', '1′', '2′', '5′', '8′+']).map((t, k) => step([0, 2, 3, 4, 6, 7][k], t)).join('')}</span>`;
}

// ---------- webcams ----------
// A swipeable strip of each resort's cams (current stills, refreshed every few minutes); tap one for a
// full-size view with a link to the live camera or the resort's cam page.
const CAM_EVERY_MS = 120000;
const camBucket = () => Math.floor(Date.now() / CAM_EVERY_MS); // a fresh frame every 2 minutes
const camSrc = (url) => `${url}${url.includes('?') ? '&' : '?'}t=${camBucket()}`;
function camsSection(r, notes) {
  const c = r.cams;
  if (!c) return '';
  // No stills: live video streams (or just the resort's cam page) as buttons that open them.
  if (!c.cams?.length) {
    const links = c.video?.length ? c.video : c.page ? [{ name: 'Resort cams', live: c.page }] : [];
    if (!links.length) return '';
    notes.push(`Webcams: ${sourceLink(c.page ?? links[0].live, `${r.name}’s cams`)} (live video).`);
    return `
    <h3 class="section">Cams <span class="section-note">live video on the resort's player</span></h3>
    <div class="cam-links">${links.map((v) => `<a class="cam-link" href="${esc(v.live)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>${esc(v.name)}</a>`).join('')}</div>`;
  }
  notes.push(`Webcams: ${sourceLink(c.page, `${r.name}’s cams`)}, refreshed every couple of minutes while open.`);
  // The snow stake first: the quickest read of how much fell.
  const order = c.cams.map((cam, i) => i).sort((a, b) => /stake/i.test(c.cams[b].name) - /stake/i.test(c.cams[a].name));
  return `
    <h3 class="section">Cams <span class="section-note">latest from the mountain</span></h3>
    <div class="cams" role="list">${order.map((i) => [c.cams[i], i]).map(([cam, i]) => `
      <button type="button" class="cam" role="listitem" data-cam="${i}" aria-label="${esc(cam.name)} webcam">
        <img src="${esc(camSrc(cam.image))}" alt="" loading="lazy" decoding="async" onerror="this.closest('.cam').hidden = true">
        <span>${esc(cam.name)}</span>
        <em class="cam-age" data-cam-age="${i}">${cam.updated ? esc(shortAgo(cam.updated)) : ''}</em>
      </button>`).join('')}
    </div>`;
}
// "5 min ago" / "2 hr ago" (short, for a badge).
const shortAgo = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`;
};
// For cameras with a real "taken at" time, read it straight from the camera's server where it allows
// (fresher than the update's note of it).
function refreshCamAges(r) {
  r.cams?.cams?.forEach((cam, i) => {
    fetch(camSrc(cam.image), { method: 'HEAD', cache: 'no-store' }).then((res) => {
      const lm = res.ok && res.headers.get('last-modified');
      // (A "modified" time of right now is made up by the server, not when the picture was taken.)
      if (!lm || Math.abs(Date.now() - Date.parse(lm)) < 15000) return;
      cam.updated = new Date(lm).toISOString();
      const el = document.querySelector(`[data-cam-age="${i}"]`);
      if (el && state.selected === r.id) el.textContent = shortAgo(cam.updated);
    }).catch(() => {});
  });
}
// While a resort's cams are on screen, swap in the newest frames every couple of minutes (each loads
// in the background first, so a picture never blanks), and re-read when they were taken.
let camBucketShown = camBucket();
setInterval(() => {
  if (document.visibilityState !== 'visible' || camBucket() === camBucketShown) return;
  camBucketShown = camBucket();
  const r = state.data?.resorts.find((x) => x.id === state.selected);
  if (!r?.cams?.cams?.length) return;
  for (const img of document.querySelectorAll('.cam img, #cam-view img')) {
    const next = img.src.replace(/([?&])t=\d+/, `$1t=${camBucketShown}`);
    if (next === img.src) continue;
    const pre = new Image();
    pre.onload = () => { img.src = next; };
    pre.src = next;
  }
  refreshCamAges(r);
}, 20000);
function openCam(r, i) {
  const c = r.cams?.cams?.[i];
  if (!c) return;
  const box = $('#cam-view');
  box.innerHTML = `
    <div class="cam-view-inner">
      <img src="${esc(camSrc(c.image))}" alt="${esc(`${r.name}: ${c.name} webcam`)}">
      <div class="cam-view-bar">
        <span><b>${esc(r.name)}</b> · ${esc(c.name)}${c.updated ? ` · ${esc(shortAgo(c.updated))}` : ''}</span>
        <span>${c.live ? `<a href="${esc(c.live)}" target="_blank" rel="noopener">Live video${EXT_ICON}</a>` : ''}
          <a href="${esc(r.cams.page)}" target="_blank" rel="noopener">All cams${EXT_ICON}</a></span>
      </div>
      <button type="button" class="cam-close" data-cam-close aria-label="Close">×</button>
    </div>`;
  box.hidden = false;
  // A step in the history too: the back gesture closes the cam, not the page.
  if (!history.state?.cam) history.pushState({ ...history.state, cam: true }, '', location.hash);
}
function closeCam() {
  if (history.state?.cam) return history.back(); // (followRoute hides it)
  $('#cam-view').hidden = true;
}

function seasonText(r, today) {
  const { open, close, when, planned } = r.dates ?? {};
  if (open && close) return `Season ${monthDay(open)} – ${monthDay(close)}`;
  if (open) {
    // The pill already says when it opens; once past the date, say what happened.
    if (r.status.state === 'soon') return '';
    if (r.status.state === 'late') return `Was set for ${when ?? monthDay(open)}`;
    if (r.status.state === 'likely') return `Set to open ${when ?? monthDay(open)}`;
    return `Opened ${when ?? monthDay(open)}`;
  }
  if (close) return `Closes ${monthDay(close)}`;
  return '';
}

// One resort's value for the current metric, as both the map bubble and the list show it.
function valueFor(r, metricKey = state.metric) {
  const m = METRICS[metricKey];
  if (m.kind === 'dates') {
    const { state: s, date } = r.status;
    const close = r.dates?.close;
    const daysOut = date ? (Date.parse(date) - Date.parse(dayIn())) / 864e5 : 0;
    // Short on the map; the list and details say how much is open.
    // (Open: a check in the green chip, "Open" for screen readers; short like the rest.)
    if (s === 'open') return { text: '✓', long: 'open', sub: r.status.pct != null ? `${r.status.pct}% of runs` : '', level: 'open', sort: 1e5 + (r.status.pct ?? 0) };
    if (s === 'likely') return { text: '✓?', long: 'probably open', level: 'likely', sort: 9e4 };
    // (Shaded by how soon: deepest this week, palest a month or more out, so the order reads at a glance.)
    // (Days to go, "5d": short like the snow views' numbers, so every view's labels are the same size and
    // never move; the date itself is in the list and the details.)
    if (s === 'soon') return { text: daysOut <= 0 ? 'Now' : `${Math.round(daysOut)}d`, long: daysOut <= 0 ? 'opens today' : `opens ${r.dates?.when ?? monthDay(date)}`, level: `soon soon-${daysOut <= 7 ? 1 : daysOut <= 14 ? 2 : daysOut <= 28 ? 3 : 4}`, sort: 8e4 - daysOut };
    if (s === 'late') return { text: 'Late', level: 'late', sort: 7e4 };
    return { text: s === 'done' ? 'Closed' : 'TBA', long: s === 'done' ? 'closed for the season' : 'opening day not announced', level: 'tba', sort: 0 };
  }
  // Base at an open resort that doesn't report one (Vail Resorts' mountains): the natural snow
  // says ~0 while the resort skis on machine-made snow, so say "not reported" rather than 0″.
  if (m.kind === 'base' && r.report?.depth == null && isOpenish(r) && (naturalDepth(r)?.v ?? 0) < 6) {
    return { text: '–', sub: 'not reported', level: 'tba', sort: -0.5 };
  }
  if (m.kind === 'season') {
    const pct = m.get(r);
    // A station whose normal is still near zero (early season, lower elevations): say so rather than
    // dropping the label.
    if (pct == null && station(r)) return { text: 'Early', level: 'tba', sort: -0.5 };
    return { text: pct == null ? '–' : `${pct}%`, level: seasonLevel(pct), sort: pct ?? -1 };
  }
  const v = m.get(r) ?? null;
  return {
    text: v == null ? '–' : m.kind === 'base' ? depth(v) : inches(v),
    sub: m.est?.(r) ? (v >= 0.5 ? 'est.' : '') : m.range ? rangeText(m.range(r)) : '',
    level: level(v, m.steps),
    sort: v ?? -1,
  };
}

// A resort's snowpack: its station's, or, where it has more than one nearby, their average (see
// mergeStations). Cached per resort for the current data.
const mergedStations = new WeakMap();
// Natural snow on the ground: what the resort's snow station(s) measured (a reading from the last 3
// days), else NOAA's snow model (SNODAS). The model runs far under the stations early in the season
// (Nov 22, 2026: 0.4″ at Keystone and ~1″ at Grizzly Peak, where the station measured 5″), so a
// measurement comes first. → { v, from: 'station' | 'noaa', st? } or null.
function naturalDepth(r) {
  const st = station(r);
  if (st?.latest?.depth != null && st.latest.date >= addDays(state.data.today, -3)) return { v: st.latest.depth, from: 'station', st };
  if (r.noaa?.depth != null) return { v: r.noaa.depth, from: 'noaa' };
  return null;
}
function station(r) {
  if (!r.station) return null;
  const sp = state.data.snowpack ?? {};
  const list = (r.stations ?? [r.station]).map((t) => sp[t] && { id: t, ...sp[t] }).filter(Boolean);
  if (list.length < 2) return sp[r.station] ?? null;
  const hit = mergedStations.get(r);
  if (hit?.data === state.data) return hit.st;
  const st = mergeStations(list);
  mergedStations.set(r, { data: state.data, st });
  return st;
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
// Several [day, value] lines averaged day by day (only where every one of them has a value).
function averageLines(lines) {
  const days = [...new Set(lines.flatMap((l) => l.map((p) => p[0])))].sort((a, b) => a - b);
  return days.map((d) => {
    const vs = lines.map((l) => l.find((p) => p[0] === d)?.[1] ?? valueOn(l, d));
    return vs.every((v) => v != null) ? [d, Math.round(mean(vs) * 100) / 100] : null;
  }).filter(Boolean);
}
// Stations averaged: this season and normal line by line, % of normal from the averaged water and
// normal, the normal peak from the averaged normal. Temperatures stay the main station's (its
// normals are what they're compared with).
function mergeStations(list) {
  const normal = averageLines(list.map((s) => s.normal));
  const peakAt = normal.reduce((b, p) => (!b || p[1] > b[1] ? p : b), null);
  const swe = mean(list.map((s) => s.latest.swe));
  const norm = list.every((s) => s.latest.normal != null) ? mean(list.map((s) => s.latest.normal)) : null;
  const depths = list.map((s) => s.latest.depth).filter((v) => v != null);
  return {
    name: list.map((s) => s.name).join(' + '),
    stations: list,
    latest: { date: list[0].latest.date, swe, normal: norm, depth: depths.length ? Math.round(mean(depths)) : null },
    pct: list.every((s) => s.pct != null) && norm ? Math.round((swe / norm) * 100) : null,
    peak: peakAt ? { swe: Math.round(peakAt[1] * 10) / 10, date: addDays(`${state.data.today.slice(0, 4) - (state.data.today.slice(5) < '10-01' ? 1 : 0)}-10-01`, peakAt[0]) } : null,
    season: averageLines(list.map((s) => s.season)),
    normal,
    temps: list[0].temps,
  };
}

// Color band for "% of normal": well below → below → normal → above → well above.
function seasonLevel(pct) {
  if (pct == null) return 'none';
  if (pct < 70) return 'pk-low';
  if (pct < 90) return 'pk-below';
  if (pct <= 110) return 'pk-normal';
  if (pct <= 130) return 'pk-above';
  return 'pk-high';
}

// A plain-words sky icon from the Weather Service's short forecast.

// Buttons depend on what the state has: Dates only where opening dates exist (Colorado); Season where
// there are snow stations, NOAA snow Depth where there aren't.
function availableMetrics() {
  const rs = state.data?.resorts ?? [];
  const hasDates = rs.some((r) => r.dates?.open || r.dates?.close);
  // (Snowpack vs normal isn't a map view any more: it's on every resort row and page, and the overview.)
  // (No 14-day view: past a week, the forecast can tell a stormy pattern from a dry one but not the
  // inches at a resort. That signal is the "stormy pattern" note instead: see stormy().)
  return ['past7', 'past72', 'new24', 'next24', 'next72', 'base', ...(hasDates ? ['dates'] : [])];
}
// Until a view is picked: the last 24 hours if anywhere got an inch, else by morning, else the next 3
// days (whichever first has an inch to show). Settled once per visit, so it doesn't change underfoot.
let opened = read(STORE.metric, null) != null;
function openingView() {
  if (opened || !state.data?.resorts?.length) return;
  opened = true;
  const has = (k) => state.data.resorts.some((r) => (METRICS[k].get(r) ?? 0) >= 1);
  state.metric = ['new24', 'next24', 'next72'].find(has) ?? 'new24';
}
function syncRibbon() {
  openingView();
  const avail = availableMetrics();
  if (state.metric === 'depth') state.metric = 'base'; // its old name
  if (state.metric === 'next14' || state.metric === 'next7') state.metric = 'next72'; // (the old 14- and 7-day views)
  if (!avail.includes(state.metric)) state.metric = 'new24';
  document.querySelector('[data-metric="dates"]').hidden = !avail.includes('dates');
}

const isOpenish = (r) => r.status.state === 'open' || r.status.state === 'likely';

// Pinned first, then by the current metric.
// all: every resort regardless of "Open now" (the map always shows them all, so it never moves).
function ordered(all = false) {
  return state.data.resorts
    .filter((r) => all || (matches(r) && (state.sort !== 'mine' || state.favs.has(r.id))))
    .map((r) => ({ r, v: valueFor(r) }))
    // The most of what the map shows first, unless asked otherwise; favorites and filters never reorder anything.
    .sort((a, b) => (state.sort === 'value' ? b.v.sort - a.v.sort : state.sort === 'open' ? openRank(b.r) - openRank(a.r)
      : state.sort === 'mine' ? myRank(a.r) - myRank(b.r) : 0)
      || a.r.name.localeCompare(b.r.name));
}

// ---------- rendering ----------

// A stormy pattern next week (days 8–14): three-quarters of the ensemble runs (the European, American
// and Canadian models each run 20–50 times) bring this resort at least 6″ that week. Amounts that far
// out aren't trustworthy, but agreement on a storm cycle is.
const STORMY_IN = 6;
const stormy = (r) => r.forecast?.week2?.sources === 'ensemble' && (r.forecast.week2.range?.[0] ?? 0) >= STORMY_IN;
// An area's: most of its resorts (with a week-2 outlook) stormy.
function areaStormy(d) {
  const known = (d?.resorts ?? []).filter((r) => r.forecast?.week2?.sources === 'ensemble');
  return known.length > 0 && known.filter(stormy).length / known.length >= 0.5;
}

const legendHtml = (layer) => legendFor(layer);

const buildStale = (data) => Date.now() - Date.parse(data?.generated ?? 0) > 3_600_000;

// The headline speaks for the pass and ★ filters now on (every resort when nothing matches).
function headlineResorts(data) {
  const shown = data.resorts.filter(matches);
  return shown.length ? shown : data.resorts;
}
// A quiet view with snow on the way: the headline names it, and a tap goes to the next 3 days.
function snowComing(data) {
  if (state.metric === 'next72') return null;
  const next = METRICS.next72.get;
  const best = headlineResorts(data).reduce((a, r) => ((next(r) ?? 0) > (a ? next(a) : 0) ? r : a), null);
  if (!best || next(best) < 1) return null;
  const when = state.metric === 'next24' ? 'Quiet until morning' : 'No new snow';
  return `${when} · <button type="button" class="coming" data-goto-metric="next72" aria-label="Next 3 days: ${esc(best.name)} ${esc(inches(next(best)))}. Show the 3-day forecast">+3d: <strong>${esc(best.name)} ${inches(next(best))}</strong></button>`;
}

function renderHeadline() {
  const data = state.data;
  // (The area's stormy-pattern chip, beside the name in the sheet's header: always in view, never cut
  // off, and nothing on the map moves for it. On the West, each area's row says it instead.)
  $('#stormy').hidden = !areaStormy(data);
  const m = METRICS[state.metric];
  const resorts = headlineResorts(data);
  let text;
  if (m.kind === 'dates') {
    const open = resorts.filter((r) => r.status.state === 'open').length;
    const next = resorts.filter((r) => r.status.state === 'soon').sort((a, b) => a.status.date.localeCompare(b.status.date))[0];
    text = `<strong>${open} open</strong>${next ? ` · next: <strong>${esc(next.name)}</strong> ${esc(next.status.label.replace('Opens ', ''))}` : ''}`;
  } else {
    const best = [...resorts].sort((a, b) => (m.get(b) ?? -1) - (m.get(a) ?? -1))[0];
    const v = best && m.get(best);
    if (m.kind === 'base') {
      text = v ? `${m.top}: <strong>${esc(best.name)} ${depth(v)}</strong>` : 'No snow on the ground yet';
    } else if (m.kind === 'season') {
      const pcts = resorts.map((r) => m.get(r)).filter((p) => p != null);
      const above = pcts.filter((p) => p > 110).length;
      const below = pcts.filter((p) => p < 90).length;
      text = pcts.length
        ? `<strong>${above} above normal</strong> · ${below} below · top: <strong>${esc(best.name)} ${v}%</strong>`
        : 'Too early in the season to compare snowpack with normal';
    } else {
      const quiet = { new24: 'No new snow in the last 24 hrs', next24: 'No real snow by morning', next72: 'No real snow in the next 3 days', past72: 'No new snow in the last 3 days', past7: 'No new snow in the last 7 days' };
      text = v >= 1 ? `${state.metric === 'next24' ? `Most ${byMorning(best.forecast)}` : m.top}: <strong>${esc(best.name)} ${inches(v)}</strong>` : snowComing(data) ?? quiet[state.metric];
    }
  }
  // When the data is from rides along at the end (tap it to refresh, as the old "Updated" line did).
  // (Over an hour old, it says so in amber: the updates have stalled, so the forecasts are behind.)
  $('#headline').innerHTML = `<span class="hl-text">${text}</span> <button type="button" class="when${buildStale(data) ? ' stale' : ''}" data-refresh title="Refresh now" aria-label="Updated ${esc(timeAgo(data.generated))}. Refresh now">· <span class="when-text">${esc(timeAgo(data.generated))}</span><svg class="refresh-ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
}

// "Open · 3 of 24 lifts · 2% of runs", "Opens Fri, Nov 20", …
// "Mine": the starred resorts only, in the user's order (ones they haven't placed yet go last, A–Z).
const myRank = (r) => { const i = state.order.indexOf(r.id); return i < 0 ? 1e6 : i; };

// Open first: open, then probably open, opening soon (soonest first), then the rest.
function openRank(r) {
  const s = r.status.state;
  if (s === 'open') return 4;
  if (s === 'likely') return 3;
  if (s === 'soon') return 2 - (r.status.date ? Date.parse(r.status.date) / 1e14 : 0.5);
  return 0;
}

// Short status for a card's pill: "Open", "Opens Nov 21", "TBA"…
function shortStatus(r) {
  const s = r.status;
  if (s.state === 'open') return 'Open';
  if (s.state === 'likely') return 'Open?';
  if (s.state === 'soon') return s.label.replace(/^Opens (\w{3}, )?/, 'Opens ');
  if (s.state === 'late') return 'Delayed';
  if (s.state === 'done') return 'Closed';
  return 'Opens TBA';
}
const METRIC_LABEL = { new24: 'Most −1d', past72: 'Most −3d', past7: 'Most −7d', next24: 'Most +1d', next72: 'Most +3d', base: 'Deepest', season: 'Snowpack', dates: 'Opening' };

function rowSub(r) {
  const s = r.status;
  if (s.state !== 'open') return s.label;
  const lifts = r.report?.lifts;
  return ['Open', lifts?.total ? `${lifts.open} of ${tot(lifts)} lifts` : null, s.pct != null ? `${s.pct}% of runs` : null].filter(Boolean).join(' · ');
}

// Snow by day, like a ski app's list but both ways: the last 5 days (what fell, model estimates; the
// resort's own report for the last 24 hours where it has one), today, and the next 4 (forecast), as
// small bars with day letters and the inches above any bar with an inch or more.
// The last n days' snow, oldest first: what the resort reported where it did (r.snowLog, and this
// morning's 24-hour figure for yesterday), otherwise the weather models' estimate (est: true).
// The last n days' total: the resort's own figure for them (own) when its report is current, else its
// reported days added up, the models' estimate filling any day it didn't report.
// The past views (−1d, −3d, −7d) come from public/views.js, the same code the build's audit checks
// (src/audit.js), in this area's context: the data's day, its time zone, now.
const viewCtx = () => ({ today: state.data.today, tz: areaZone(), now: Date.now() });
// Today in the area by this phone's clock, never before the data's own day (a phone set wrong can't
// take the forecast backwards). For what's shown as "Today", and the forecast's first day (applyAhead).
function dayIn(d = state.data) {
  const now = V.dateFormat('en-CA', { timeZone: d?.tz ?? areaZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return d?.today && now < d.today ? d.today : now;
}
const reportAnchor = () => V.reportAnchor(viewCtx());
const reportCurrent = (r) => V.reportCurrent(r, viewCtx());
const last24 = (r) => V.last24(r, viewCtx());
const pastSnow = (r, n) => V.pastSnow(r, n, viewCtx());
const past72 = (r) => V.pastTotal(r, 3, viewCtx());
const past7 = (r) => V.pastTotal(r, 7, viewCtx());
// +1d and +3d start where the past views end (public/views.js ahead): what's fallen since the resort's
// latest report counts in them until the next report takes it into −1d. Applied to an area's data
// when it loads, and again each hour (crossing a report time moves them); the build's totals kept in .build.
// "by 7 AM" (this morning's report still to come) or "by Mon 7 AM".
function byMorning(f) {
  if (!f?.until) return 'by morning';
  const day = V.dateFormat('en-CA', { timeZone: areaZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(f.until));
  const today = V.dateFormat('en-CA', { timeZone: areaZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return day === today ? 'by 7 AM' : `by ${V.dateFormat('en-US', { timeZone: areaZone(), weekday: 'short' }).format(new Date(f.until))} 7 AM`;
}
function applyAhead(d) {
  if (!d?.resorts) return;
  const ctx = { today: d.today, tz: d.tz ?? 'America/Denver', now: Date.now(), generated: d.generated };
  // Past midnight before the next update, the forecast's days start at the real today: the day just
  // gone drops off and the next is "Today" (the data's own day was still yesterday's: Keystone at
  // 12:20 AM, Dec 3, 2026, "Today" on Wednesday's forecast).
  const today = dayIn(d);
  for (const r of d.resorts) {
    const f = r.forecast;
    if (!f) continue;
    if (Array.isArray(f.days)) {
      f.allDays ??= f.days;
      const ahead = f.allDays.filter((x) => x.date >= today);
      f.days = ahead.length ? ahead : f.allDays;
    }
    f.build ??= { next72: f.next72, next72Range: f.next72Range };
    const a = V.ahead(r, { ...ctx, generated: d.generated });
    Object.assign(f, { next24: a.n24, next24Range: a.n24Range, next72: a.n72, next72Range: a.n72Range, since: a.since, until: a.until });
  }
}

// Snow on the way down now, from the forecasts' hour-by-hour estimate
// (the build's, read at this moment, so it holds between updates): a resort's report comes once a
// morning, and a storm keeps going after it.
const HOUR_MS = 3_600_000;
function modelSnowBetween(r, a, b) {
  const h = r.forecast?.hourly;
  if (!h || b > h.from + h.v.length * HOUR_MS || a < h.from) return null;
  let s = 0;
  h.v.forEach((v, i) => {
    const t0 = h.from + i * HOUR_MS;
    const o = Math.min(b, t0 + HOUR_MS) - Math.max(a, t0);
    if (o > 0 && v) s += (v * o) / HOUR_MS;
  });
  return s;
}
// Snowing now: the hour just gone and the one coming bring 0.2″ or more between them.
const snowingNow = (r) => (modelSnowBetween(r, Date.now() - HOUR_MS, Date.now() + HOUR_MS) ?? 0) >= 0.2;
// One line under a resort page's three big numbers. (Snow since the last report is in both totals ahead,
// but not in the day columns, which start at midnight: said here so the two add up.)
function fallenLine(r) {
  const since = r.forecast?.since;
  const text = since >= 0.5
    ? `both forecasts include ${inches(Math.max(1, Math.round(since)))} since ${clock(V.forwardStart(r, viewCtx()))}`
    : '';
  const now = snowingNow(r) ? 'Snowing now' : '';
  return now || text ? `<p class="fallen">${now ? `<b>${now}</b>${text && ` · ${esc(text)}`}` : esc(text.replace(/^b/, 'B'))}</p>` : '';
}

// A resort page's "Last 7 days": a bar per day with its total, the resort's own numbers solid and the
// models' estimates (where the resort didn't report) lighter and marked.
function pastStrip(r) {
  const days = pastSnow(r, 7);
  if (days.every((d) => d.snow == null)) return '';
  const max = Math.max(4, ...days.map((d) => d.snow ?? 0));
  const total = r.report?.new7d ?? days.reduce((a, d) => a + (d.snow ?? 0), 0);
  const allReported = r.report?.new7d != null || days.every((d) => !d.est);
  return `
    <h3 class="section">Last 7 days <span class="section-note">${esc(inches(total))} ${allReported ? 'reported by the resort' : 'with model estimates'}</span></h3>
    <div class="past-days">${days.map((d) => {
      const v = d.snow ?? 0;
      const h = v > 0.2 ? Math.max(5, Math.round((v / max) * 36)) : 3;
      const day = V.dateFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d.date}T12:00:00Z`));
      return `<span class="pd${d.est ? ' est' : ''}${v > 0.2 ? ' snow' : ''}" title="${esc(d.date)}${d.est ? ' (estimate)' : ''}">
        <em>${d.snow == null ? '–' : v >= 0.5 ? inches(v) : v > 0 ? '<1' : ''}</em><i style="height:${h}px"></i><small>${day}</small></span>`;
    }).join('')}</div>
    ${days.some((d) => d.est) ? '<p class="fine">Lighter bars: the weather models’ estimate, where the resort didn’t report</p>' : ''}`;
}

function miniDays(r) {
  const f = r.forecast;
  const future = (f?.days ?? []).slice(0, 5);
  if (!future.length) return '';
  const past = pastSnow(r, 5);
  const all = [...past, ...future].map((d) => d.snow ?? 0);
  const max = Math.max(4, ...all);
  const bar = (d, kind) => {
    const v = d.snow ?? 0;
    const h = v > 0.2 ? Math.max(4, Math.round((v / max) * 16)) : 3;
    const letter = V.dateFormat('en-US', { weekday: 'narrow', timeZone: 'UTC' }).format(new Date(`${d.date}T12:00:00Z`));
    return `<span class="rd ${kind}${v > 0.2 ? ' snow' : ''}"><em>${v >= 1 ? (metric() ? snowNum(v) : `${Math.round(v)}″`) : ''}</em><i style="height:${h}px"></i><small>${esc(letter)}</small></span>`;
  };
  const label = (d) => `${weekday(d.date, dayIn())} ${d.snow >= 0.5 ? inches(d.snow) : 'none'}`;
  // One row: the last 5 days, today (highlighted), the next 4.
  return `<span class="rr-days" aria-label="Last 5 days: ${past.map(label).join(', ')}. Today and the next 4: ${future.map(label).join(', ')}">${
    past.map((d) => bar(d, 'past')).join('')}${future.map((d, i) => bar(d, i === 0 ? 'next today' : 'next')).join('')}</span>`;
}

// Each resort as a card: status, then the numbers that matter side by side (the map's current view
// highlighted).
function cardSub(r) {
  const s = r.status;
  const lifts = r.report?.lifts ?? (r.lifts?.total ? { open: r.lifts.open, total: r.lifts.total } : null);
  const parts = s.state === 'open'
    ? [lifts?.total ? `${lifts.open}/${tot(lifts)} lifts` : null, r.report?.trails?.total ? `${r.report.trails.open}/${tot(r.report.trails)} runs` : null]
    : [seasonText(r, state.data.today) || null];
  return [...parts, PASS_NAMES[passOf(r)] !== 'Other' ? PASS_NAMES[passOf(r)] : null].filter(Boolean).join(' · ');
}
function renderList() {
  const views = availableMetrics();
  const sortBar = `
    <div class="list-tools" role="group" aria-label="Sort resorts">
      <span>Sort</span>
      <button type="button" data-sort="name" aria-pressed="${state.sort === 'name'}">A–Z</button>
      <button type="button" data-sort="value" aria-pressed="${state.sort === 'value'}">${esc(METRIC_LABEL[state.metric] ?? 'Value')}</button>
      <button type="button" data-sort="open" aria-pressed="${state.sort === 'open'}">Open first</button>
      <button type="button" data-sort="mine" aria-pressed="${state.sort === 'mine'}" aria-label="My starred resorts">★ Mine</button>
    </div>`;
  const rows = ordered().map(({ r }) => {
    const fav = state.favs.has(r.id);
    const open = r.status.state === 'open';
    const head = `
      <span class="rr-head">
        <span class="row-name">${esc(r.name)}</span>${fav ? `<span class="card-fav" aria-label="Favorite">${UI.starFilled}</span>` : ''}${r.night ? `<span class="row-night" title="Night skiing to ${esc(hourText(r.night.until))}" aria-label="Night skiing to ${esc(hourText(r.night.until))}">${UI.moon}</span>` : ''}
        <span class="pill pill-${esc(r.status.state)}">${esc(shortStatus(r))}</span>
      </span>`;
    // Three numbers on every row, the first following the map's view (highlighted), then base, then
    // lifts open (open resorts) or snowpack vs normal (the rest, which have no lifts to count).
    const lifts = r.report?.lifts?.total || r.report?.lifts?.open ? r.report.lifts : r.lifts?.total ? r.lifts : null;
    const lead = ['dates', 'base'].includes(state.metric) ? 'new24' : state.metric;
    const v = valueFor(r, lead);
    const LABEL = { new24: '24 hr', past72: 'Last 3d', past7: 'Last 7d', next24: 'By morning', next72: 'Next 3d', season: 'Pack' };
    const base = valueFor(r, 'base');
    const third = open
      ? { text: lifts ? (lifts.total ? `${lifts.open}/${tot(lifts)}` : `${lifts.open}`) : '–', label: 'Lifts', on: false }
      : lead === 'season'
        ? { text: valueFor(r, 'next72').text, label: 'Next 3d', on: false }
        : { text: valueFor(r, 'season').text, label: 'Pack', on: state.metric === 'season' };
    return `
    <button type="button" class="row rrow${open ? '' : ' rrow-closed'}" data-open="${esc(r.id)}">
      ${head}
      <span class="rr-main">
        <span class="rr-stats">
          <span class="rs${state.metric === lead ? ' on' : ''}"><b>${esc(v.text)}</b><small>${LABEL[lead]}</small></span>
          <span class="rs${state.metric === 'base' ? ' on' : ''}"><b>${esc(base.text)}</b><small>Base</small></span>
          <span class="rs${third.on ? ' on' : ''}"><b>${esc(third.text)}</b><small>${third.label}</small></span>
        </span>
        ${miniDays(r)}
      </span>
    </button>`;
  }).join('');
  $('#list').innerHTML = picksRow() + overviewCard() + sortBar + (rows || (state.sort === 'mine' && !state.data.resorts.some((r) => state.favs.has(r.id))
    ? `<p class="empty">No starred resorts in ${esc(stateName())} yet. Open a resort and tap its ☆ to add it here. <button type="button" class="link" data-sort="value">Show all</button></p>` : '')
    || `<p class="empty">${state.openOnly && !state.favsOnly && state.pass === 'all' ? 'Nothing open yet.' : 'No resorts match these filters.'} <button type="button" class="link" data-clear-filters>Show all</button></p>`);
}

// Wind for a day column: the strongest gust of the ski day at mid-mountain (d.gust), or without it the
// strongest steady speed in the Weather Service's wording ("10 to 15 mph"), with its direction (the
// night's when only the night is left today). windy: enough to make lifts cold or put them on hold.
function dayWind(d) {
  const text = d.wind ?? d.nightWind;
  const nums = String(text ?? '').match(/\d+/g)?.map(Number);
  const steady = nums?.length ? Math.max(...nums) : null;
  const dir = (d.wind ? d.windDir : d.nightWindDir) ?? '';
  if (d.gust != null) return { short: `gusts ${windNum(d.gust)}`, windy: d.gust >= 35, text: `gusts to ${windNum(d.gust)} ${windUnit()}` };
  return { short: steady != null ? `${dir} ${windNum(steady)}` : '', windy: steady >= 25, text: windText(text ?? '') };
}
const windUnit = () => (metric() ? 'km/h' : 'mph');
const windNum = (mph) => Math.round(metric() ? mph * 1.609 : mph);
const windText = (text) => (metric() ? String(text).replace(/(\d+)/g, (n) => windNum(Number(n))).replace('mph', 'km/h') : text);
const longDay = (iso) => V.dateFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
// ---------- hour by hour ----------
// Each resort's hourly forecast at mid-mountain (data/app/hours/, src/report.js hourlyChart), fetched when
// its page opens. A newer one replaces it quietly; without a signal the last one stays.
const hoursOf = new Map(); // 'CO/vail' → { gen, h, failed }
function loadHours(r) {
  const key = `${state.code}/${r.id}`;
  const gen = state.data.generated;
  const had = hoursOf.get(key);
  if (had?.gen === gen) return had;
  const entry = { gen, h: had?.h ?? null, failed: false, loading: true };
  hoursOf.set(key, entry);
  fetch(`data/app/hours/${state.code.toLowerCase()}/${r.id}.json?t=${Date.parse(gen)}`)
    .then((res) => (res.ok ? res.json() : null))
    .then((h) => { if (h) entry.h = h; }, () => { entry.failed = true; })
    .then(() => {
      entry.loading = false;
      if (entry.failed) entry.gen = null; // (tried again the next time the page is drawn)
      if (state.selected === r.id && state.openDay) render();
    });
  return entry;
}
// One day of it: [{ hour, t, f, g, c, d, s }], by the area's own clock.
function dayHours(h, date) {
  const f = V.dateFormat('en-CA', { timeZone: areaZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const out = [];
  h.t.forEach((t, i) => {
    const p = Object.fromEntries(f.formatToParts(new Date(h.from + i * 3_600_000)).map((x) => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}` === date && t != null) out.push({ hour: Number(p.hour), t, f: h.f[i], g: h.g[i], c: h.c[i], d: h.d?.[i], s: h.s[i] });
  });
  return out;
}
const hourName = (h) => `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`;
const hourSnow = (v) => {
  if (v == null) return '–';
  const n = metric() ? v * 2.54 : v;
  const unit = metric() ? ' cm' : '″';
  return n < 0.005 ? `0${unit}` : n < 0.05 ? `<0.1${unit}` : `${n.toFixed(1)}${unit}`;
};
// The charts share one axis, an hour every 15 units: x is the middle of the hour.
const HR = { w: 360, step: 15, h: 230, temp: [28, 70], gust: [120, 146], arrow: 158, snow: [190, 212] };
const hrX = (hour) => (hour + 0.5) * HR.step;
const hrLine = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
// The wind's direction: its 8-point name (where it comes from), and an arrow the way it blows, drawn
// around 0,0.
const COMPASS = [['N', 'north'], ['NE', 'northeast'], ['E', 'east'], ['SE', 'southeast'], ['S', 'south'], ['SW', 'southwest'], ['W', 'west'], ['NW', 'northwest']];
const compass = (d) => COMPASS[Math.round(d / 45) % 8];
const WIND_ARROW = 'M0 6V-5M-4 -1.2L0 -5.6L4 -1.2';
let hourChart = null; // the one on the page: { hours, y } (for the readout)
function hourlyBlock(r, d) {
  hourChart = null;
  const { h, loading, failed } = loadHours(r);
  const hours = h ? dayHours(h, d.date) : [];
  if (!hours.length) return loading ? '<p class="muted small hr-wait">Loading the hours…</p>' : failed ? '<p class="muted small">The hourly charts need a signal.</p>' : '';
  const scale = (lo, hi, [top, bottom]) => (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const temps = hours.flatMap((x) => [x.t, x.f]).filter((v) => v != null);
  const lo = Math.min(...temps);
  const y = {
    t: scale(lo, Math.max(...temps, lo + 20), HR.temp),
    g: scale(0, Math.max(40, ...hours.map((x) => x.g ?? 0)), HR.gust),
    s: scale(0, Math.max(0.4, ...hours.map((x) => x.s ?? 0)), HR.snow),
  };
  hourChart = { hours, y };
  const now = d.date === dayIn() ? denverHour() : null;
  const line = (k, scaleOf) => hrLine(hours.filter((x) => x[k] != null).map((x) => [hrX(x.hour), scaleOf(x[k])]));
  // (A number every three hours; the readout has every hour's.)
  const marks = hours.filter((x) => x.hour % 3 === 1);
  const num = (x, yy, text) => `<text x="${hrX(x.hour)}" y="${yy.toFixed(1)}">${text}</text>`;
  const gusts = hours.filter((x) => x.g != null);
  const blowing = marks.filter((x) => x.g != null && x.d != null);
  const snowing = hours.some((x) => x.s >= 0.005);
  const sky = marks.map(({ hour }) => {
    const part = hours.filter((x) => x.hour >= hour - 1 && x.hour <= hour + 1);
    const c = part.reduce((a, x) => a + (x.c ?? 50), 0) / part.length;
    const night = hour < 6 || hour >= 18;
    if (part.reduce((a, x) => a + (x.s ?? 0), 0) >= 0.05) return weatherIcon('snow');
    return c >= 60 ? weatherIcon('cloudy') : night ? (c >= 35 ? weatherIcon('cloudy') : UI.moon) : weatherIcon(c >= 25 ? 'partly' : 'sunny');
  });
  const noSnow = hours.every((x) => x.s == null) ? 'timing unclear' : 'none';
  const bottom = snowing ? HR.h : HR.snow[0] + 6;
  return `
    <div class="hr-read" aria-hidden="true"></div>
    <div class="hr-chart" data-hours tabindex="0" role="slider" aria-label="Forecast by the hour, mid-mountain" aria-valuemin="0" aria-valuemax="23">
      <div class="hr-sky" aria-hidden="true">${sky.map((i) => `<span>${i}</span>`).join('')}</div>
      <svg viewBox="0 0 ${HR.w} ${bottom}" aria-hidden="true">
        <rect class="hr-ski" x="${9 * HR.step}" y="0" width="${7 * HR.step}" height="${bottom - 16}" rx="6"/>
        <path class="hr-line hr-f" d="${line('f', y.t)}"/><path class="hr-line hr-t" d="${line('t', y.t)}"/>
        <g class="hr-num">${marks.map((x) => num(x, y.t(x.t) - 6, deg(x.t))).join('')}</g>
        <g class="hr-num hr-sub">${marks.filter((x) => x.f != null && Math.round(toUnit(x.f)) !== Math.round(toUnit(x.t))).map((x) => num(x, y.t(x.f) + 14, deg(x.f))).join('')}</g>
        ${gusts.length ? `<path class="hr-area" d="${line('g', y.g)}L${hrX(gusts.at(-1).hour)} ${HR.gust[1]}L${hrX(gusts[0].hour)} ${HR.gust[1]}Z"/>
        <path class="hr-line hr-g" d="${line('g', y.g)}"/>
        <g class="hr-num">${marks.filter((x) => x.g != null).map((x) => num(x, y.g(x.g) - 6, windNum(x.g))).join('')}</g>
        <g class="hr-arrows">${blowing.map((x) => `<path transform="translate(${hrX(x.hour)} ${HR.arrow}) rotate(${(x.d + 180) % 360})" d="${WIND_ARROW}"/>`).join('')}</g>` : ''}
        ${snowing ? `<line class="hr-base" x1="0" x2="${HR.w}" y1="${HR.snow[1]}" y2="${HR.snow[1]}"/>
        ${hours.filter((x) => x.s >= 0.005).map((x) => {
          const top = Math.min(y.s(x.s), HR.snow[1] - 1.5);
          const tall = HR.snow[1] - top;
          const c = Math.min(4, tall);
          return `<path class="hr-bar" d="M${x.hour * HR.step + 1.5} ${HR.snow[1]}v${(c - tall).toFixed(1)}q0 ${-c} ${c} ${-c}h${12 - 2 * c}q${c} 0 ${c} ${c}v${(tall - c).toFixed(1)}z"/>`;
        }).join('')}` : ''}
        ${now ? `<rect class="hr-past" x="0" y="0" width="${now * HR.step}" height="${bottom - 16}"/>` : ''}
        <text class="hr-title" x="4" y="11">Temperature, ${unitLabel()}</text>
        ${gusts.length ? `<text class="hr-title" x="4" y="${HR.gust[0] - 20}">Gusts, ${windUnit()}${blowing.length ? ', and which way the wind blows' : ''}</text>` : ''}
        <text class="hr-title" x="4" y="${HR.snow[0] - 14}">Snow by the hour${snowing ? '' : `: ${noSnow}`}</text>
        <line class="hr-cursor" y1="14" y2="${bottom - 15}"/>
        <circle class="hr-dot hr-f" r="4"/><circle class="hr-dot hr-t" r="4"/><circle class="hr-dot hr-g" r="4"/>
        <g class="hr-axis">${marks.map((x) => num(x, bottom - 3, hourName(x.hour))).join('')}</g>
      </svg>
    </div>`;
}
// The hour picked: a line through the charts, and its numbers above them (also the charts' key).
function showHour() {
  const el = $('#detail [data-hours]');
  if (!el || !hourChart) return;
  const { hours, y } = hourChart;
  const want = state.openHour ?? (state.openDay === dayIn() ? denverHour() : 12);
  const x = hours.reduce((a, b) => (Math.abs(b.hour - want) < Math.abs(a.hour - want) ? b : a));
  const line = el.querySelector('.hr-cursor');
  line.setAttribute('x1', hrX(x.hour));
  line.setAttribute('x2', hrX(x.hour));
  for (const [k, at] of [['t', y.t], ['f', y.t], ['g', y.g]]) {
    const dot = el.querySelector(`.hr-dot.hr-${k}`);
    dot.style.display = x[k] == null ? 'none' : '';
    if (x[k] != null) { dot.setAttribute('cx', hrX(x.hour)); dot.setAttribute('cy', at(x[k])); }
  }
  const cells = [['t', deg(x.t), 'Temp'], ['f', deg(x.f), 'Feels like'], ['g', x.g == null ? '–' : `${windNum(x.g)} ${windUnit()}`, x.d == null || x.g == null ? 'Gusts' : `${compass(x.d)[0]} gusts`], ['s', hourSnow(x.s), 'Snow']];
  $('#detail .hr-read').innerHTML = `<b class="hr-when">${hourName(x.hour)}</b>${cells.map(([k, v, label]) => `<span><b>${v}</b><small><i class="hr-key hr-${k}"></i>${label}</small></span>`).join('')}`;
  el.setAttribute('aria-valuenow', x.hour);
  el.setAttribute('aria-valuetext', `${hourName(x.hour)}: ${cells.map(([k, v, label]) => (k === 'g' ? `Gusts ${v}${x.d == null || x.g == null ? '' : ` from the ${compass(x.d)[1]}`}` : `${label} ${v}`)).join(', ')}`);
}
function pickHour(e) {
  const el = e.target.closest?.('[data-hours]');
  if (!el) return;
  const box = el.getBoundingClientRect();
  state.openHour = Math.max(0, Math.min(23, Math.floor(((e.clientX - box.left) / box.width) * 24)));
  showHour();
}
// A day's full forecast, opened by tapping its row: the hours, the numbers the row doesn't
// have, then the forecasters' own words for the day and the night (National Weather Service, as written).
function dayMore(r, d) {
  if (!d) return '';
  const words = [d.detail && ['Day', d.detail], d.nightDetail && ['Night', d.nightDetail]].filter(Boolean);
  const range = d.snow >= 0.5 && rangeText([d.snowLo, d.snowHi]);
  const facts = [
    range ? ['Snow', esc(range)] : null,
    d.pop != null || d.nightPop != null ? ['Chance', [d.pop != null && `${d.pop}%`, d.nightPop != null && `${d.nightPop}% tonight`].filter(Boolean).join(', ')] : null,
    // (The forecasters' words have the steady wind already.)
    !words.length && d.wind ? ['Wind', `${esc(d.windDir ?? '')} ${esc(windText(d.wind))}`] : null,
    d.uv != null ? ['UV', `${d.uv} ${UV_WORDS[uvLevel(d.uv)]}`] : null,
  ].filter(Boolean);
  const notes = [
    d.feel != null || d.gust != null ? 'Hours, gusts and feels like (9 am to 4 pm) are for mid-mountain; ridges are often colder and windier. High and low are often nearer the base.' : '',
    words.length ? `Day and night: National Weather Service, as written${state.unit === 'C' || metric() ? ' (°F, inches, mph)' : ''}.` : '',
  ].filter(Boolean).join(' ');
  return `
    <div class="day-more">
      ${hourlyBlock(r, d)}
      ${facts.length ? `<dl class="dm-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt> <dd>${v}</dd></div>`).join('')}</dl>` : ''}
      ${words.map(([k, t]) => `<p class="dm-words"><b>${k}</b> ${esc(t)}</p>`).join('')}
      ${notes ? `<p class="source">${notes}</p>` : ''}
    </div>`;
}

// The strongest sun of the week, when it's enough to burn (each day's is in its details).
function uvNote(days) {
  const top = days.reduce((a, d) => ((d.uv ?? 0) > (a?.uv ?? 5) ? d : a), null);
  return top ? ` · <b class="uv-note">UV up to ${top.uv} (${UV_WORDS[uvLevel(top.uv)]})</b>` : '';
}
// The next 7 days, a row each: high and low, how warm and how cold the ski day feels, gusts and new snow.
// The open day's hours follow its own row.
function dayRows(r, f, today) {
  const pair = (hi, lo) => `<b>${deg(hi)}</b><i>${lo == null || deg(lo) === deg(hi) ? '' : deg(lo)}</i>`;
  const feels = f.days.some((d) => d.feel != null);
  const gusty = f.days.some((d) => d.gust != null);
  const row = (d) => {
    const w = dayWind(d);
    const wind = gusty ? (d.gust == null ? '–' : windNum(d.gust)) : esc(w.short) || '–';
    const hi = d.feelHi ?? d.feel;
    const feel = d.feel == null ? null : deg(hi) === deg(d.feel) ? deg(hi) : `${deg(d.feel)} to ${deg(hi)}`;
    const snow = d.snow > 0 ? inches(d.snow) : '';
    const say = [d.sky ?? d.night, `high ${deg(d.hi)}, low ${deg(d.lo)}`, feel && `feels like ${feel}`, w.text && `wind ${w.text}`, snow ? `${snow} of snow` : 'no snow'].filter(Boolean).join(', ');
    const open = state.openDay === d.date;
    return `
      <button type="button" class="day${d.snow >= 1 ? ' has-snow' : ''}" data-day="${esc(d.date)}" aria-expanded="${open}" aria-label="${esc(`${longDay(d.date)}: ${say}`)}">
        <span class="day-name">${weekday(d.date, today)}</span>
        <span class="day-sky" title="${esc(d.sky ?? d.night ?? '')}">${weatherIcon(d.sky ?? d.night) || ''}</span>
        <span class="day-pair">${pair(d.hi, d.lo)}</span>
        ${feels ? `<span class="day-pair day-feel">${d.feel == null ? '<b>–</b><i></i>' : pair(hi, d.feel)}</span>` : ''}
        <span class="day-wind${w.windy ? ' windy' : ''}">${wind}</span>
        <span class="day-snow">${snow}</span>
      </button>
      ${open ? dayMore(r, d) : ''}`;
  };
  return `<div class="days${feels ? '' : ' no-feel'}">
      <div class="day-head" aria-hidden="true"><span></span><span></span><span>High / low</span>${feels ? '<span>Feels like</span>' : ''}<span>${gusty ? 'Gusts' : 'Wind'}</span><span>Snow</span></div>
      ${f.days.map(row).join('')}
    </div>`;
}

function renderDetail(r) {
  const today = dayIn();
  const f = r.forecast;
  const rep = r.report;
  const fav = state.favs.has(r.id);
  const stat = (num, label, sub = '') => `<div class="stat"><b>${num}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;

  if (f) loadHours(r); // (ready by the time a day is tapped)
  const bars = f ? `
    <div class="season-title"><h3 class="section" data-nojump>Next 7 days</h3><button type="button" class="hr-open" data-hourly aria-expanded="${Boolean(state.openDay)}">Hourly</button></div>
    ${dayRows(r, f, today)}
    ${f.week2 ? `<p class="week2"><b>Days 8–14</b> about ${inches(f.week2.mid)} more${rangeText(f.week2.range) ? ` <span class="muted">(${rangeText(f.week2.range)})</span>` : ''}${stormy(r) ? ' · <span class="stormy-note">stormy pattern likely</span>' : ''}</p>` : ''}
    <p class="fine">${unitLabel()} · ${f.days.some((d) => d.gust != null) ? `gusts in ${windUnit()}, at mid-mountain` : `wind ${windUnit()}`}${uvNote(f.days)} · Tap a day for its hours</p>` : '<p class="muted">Forecast unavailable right now.</p>';

  // Where every number comes from, gathered at the very bottom for anyone curious.
  const notes = [];
  if (r.night) {
    notes.push(r.night.source === 'lifts'
      ? `Night skiing: from ${esc(r.name)}’s lift hours for today (${esc(r.night.lifts.join(', '))}).`
      : `Night skiing: ${sourceLink(r.night.source, `${r.name}’s published schedule`)}.`);
  }

  // How much of the mountain is open, as simple bars.
  const meter = (label, open, total) => (total ? `
    <div class="meter"><span>${label}</span><b>${open} of ${total}</b>
      <i style="--pct:${Math.max(open ? 2 : 0, Math.round((open / total) * 100))}%"></i></div>` : '');
  // Which runs are open, where the resort lists them (collapsed): by area where it has several, then
  // easiest first.
  const runList = r.lifts?.runList ?? [];
  const LEVELS = ['green', 'blue', 'black', 'double', 'park'];
  const LEVEL_WORDS = { green: 'Easiest', blue: 'Intermediate', black: 'Advanced', double: 'Expert', park: 'Terrain park' };
  const levelIcon = (lv) => ({
    green: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.6" fill="#1f9d55"/></svg>',
    blue: '<svg viewBox="0 0 12 12"><rect x="1.6" y="1.6" width="8.8" height="8.8" fill="#2f6fde"/></svg>',
    black: '<svg viewBox="0 0 12 12"><path d="M6 .8 11.2 6 6 11.2.8 6z" fill="currentColor"/></svg>',
    double: '<svg viewBox="0 0 20 12"><path d="M5.5.8 10.6 6 5.5 11.2.4 6zM14.5.8 19.6 6l-5.1 5.2L9.4 6z" fill="currentColor"/></svg>',
    park: '<svg viewBox="0 0 12 12"><rect x="1" y="2.5" width="10" height="7" rx="3.5" fill="#e07b16"/></svg>',
  }[lv] ?? '');
  const areas = [...new Set(runList.map((x) => x.area ?? ''))];
  const rank = (x) => (LEVELS.includes(x.level) ? LEVELS.indexOf(x.level) : LEVELS.length); // (unknown last)
  const sortedRuns = [...runList].sort((a, b) => (areas.length > 1 ? areas.indexOf(a.area ?? '') - areas.indexOf(b.area ?? '') : 0)
    || rank(a) - rank(b) || a.name.localeCompare(b.name));
  const runRow = (x) => `<li class="run"><i class="run-lvl" role="img" aria-label="${LEVEL_WORDS[x.level] ?? 'Difficulty not given'}" title="${LEVEL_WORDS[x.level] ?? ''}">${levelIcon(x.level)}</i><span>${esc(x.name)}</span>${x.groomed ? '<small>groomed</small>' : ''}</li>`;
  const runRows = sortedRuns.map((x, i) => `${areas.length > 1 && (i === 0 || sortedRuns[i - 1].area !== x.area) ? `<li class="run-area">${esc(x.area ?? 'Other')}</li>` : ''}${runRow(x)}`).join('');
  // The snow report's numbers, on their own (the terrain is with the trail map, below).
  const report = rep && (rep.depth != null || rep.new24 != null || rep.new48 != null || rep.staleSince || rep.seasonTotal != null || rep.surface) ? `
    <h3 class="section">Snow report</h3>
    <ul class="report">
      ${rep.depth != null ? `<li><span>Base depth</span><b>${depth(rep.depth)}</b></li>` : ''}
      ${rep.staleSince || rep.new24 != null || rep.new48 != null ? `<li><span>Reported new snow</span><b>${rep.staleSince ? `no report since ${esc(monthDay(String(rep.staleSince).slice(0, 10)))}` : [rep.new24 != null ? `${inches(rep.new24)} 24 hr` : '', rep.new48 != null ? `${inches(rep.new48)} 48 hr` : '', rep.new7d != null ? `${inches(rep.new7d)} 7 days` : ''].filter(Boolean).join(' · ')}</b></li>` : ''}
      ${rep.seasonTotal != null ? `<li><span>Season snowfall so far</span><b>${inches(rep.seasonTotal)}</b></li>` : ''}
      ${rep.surface ? `<li><span>Surface</span><b>${esc(SURFACE[rep.surface] ?? rep.surface)}</b></li>` : ''}
    </ul>
    ${rep.message ? `<p class="message">“${esc(rep.message.length > 260 ? `${rep.message.slice(0, 257).trimEnd()}…` : rep.message)}”</p>` : ''}` : '';
  // Live lift-by-lift status (when the resort publishes it): open, on hold and scheduled first.
  const L = r.lifts;
  const LIFT_WORDS = { open: 'Open', hold: 'On hold', scheduled: 'Scheduled', closed: 'Closed' };
  const liftRow = (l) => `<li class="lift lift-${esc(l.status)}"><i aria-hidden="true"></i><span>${esc(l.name)}</span>
    <small>${LIFT_WORDS[l.status]}${l.hours && l.status !== 'closed' ? ` · ${esc(l.hours)}` : ''}</small></li>`;
  const activeLifts = L ? L.lifts.filter((l) => l.status !== 'closed') : [];
  const closedLifts = L ? L.lifts.filter((l) => l.status === 'closed') : [];
  const recent = (iso) => iso && Date.now() - Date.parse(iso) < 2 * 864e5;
  // Open terrain: the trail map (every run and lift, the open ones picked out: trailMap below), how much
  // is open, then the lifts and open runs as lists, collapsed.
  const liftCount = L ? (!L.open && !L.hold && !L.scheduled && L.ranToday
    ? `closed for the night · ${L.ranToday} ran today`
    : `${L.open} of ${tot(L)} open${L.hold ? ` · ${L.hold} on hold` : ''}${L.scheduled ? ` · ${L.scheduled} scheduled` : ''}`) : '';
  // The counts and the lists in one: each bar opens to its list (every lift with its status and hours;
  // the open runs by area), where the resort publishes one.
  const bar = (label, open, total, approx) => `<span class="meter"><span>${label}</span><b>${open} of ${approx ? '~' : ''}${total}</b>
      <i style="--pct:${Math.max(open ? 2 : 0, Math.round((open / total) * 100))}%"></i></span>`;
  const liftTotal = rep?.lifts?.total || L?.total;
  const liftOpen = rep?.lifts?.total ? rep.lifts.open ?? 0 : L ? Math.max(L.open + (L.hold ?? 0), L.ranToday ?? 0) : 0;
  const liftsBlock = !liftTotal ? '' : L ? `<details class="meter-more"><summary>${bar('Lifts', liftOpen, liftTotal, rep?.lifts?.total ? rep.lifts.about : L?.about)}</summary>
      <p class="meter-note">${esc(liftCount)}</p>
      <ul class="lifts">${[...activeLifts, ...closedLifts].map(liftRow).join('')}</ul></details>` : `<div class="meter-plain">${bar('Lifts', liftOpen, liftTotal, rep?.lifts?.total ? rep.lifts.about : L?.about)}</div>`;
  const runTotal = rep?.trails?.total;
  const runsBlock = !runTotal ? '' : runList.length ? `<details class="meter-more"><summary>${bar('Runs', rep.trails.open ?? 0, runTotal, rep.trails.about)}</summary>
      <ul class="lifts runs">${runRows}</ul></details>` : `<div class="meter-plain">${bar('Runs', rep.trails.open ?? 0, runTotal, rep.trails.about)}</div>`;
  const known = Array.isArray(r.lifts?.runList);
  // (Where the resort publishes only how many runs are open, or nothing: the map can't show which, so
  // it says so, and draws every run alike, muted, instead of looking all open: Purgatory, Nov 30, 2026.)
  const unknownNote = known ? '' : `<span class="tk-note">Which runs are open isn’t published${rep?.trails?.total ? `: ${rep.trails.open ?? 0} of ${rep.trails.about ? '~' : ''}${rep.trails.total} are` : ''}</span>`;
  const liftSection = `
    <h3 class="section">Open terrain</h3>
    <div class="trail-map" data-trail="${esc(r.id)}" role="img" aria-label="Trail map of ${esc(r.name)}${known ? ', open runs and lifts highlighted' : ''}"></div>
    <p class="trail-pick" aria-live="polite"></p>
    <p class="trail-key">${[['lv-green', 'easiest'], ['lv-blue', 'intermediate'], ['lv-black', 'advanced'], ['lv-double', 'expert'], ['tk-lift', 'lift']]
      .map(([k, word]) => `<span class="tk-item"><i class="tk-line ${k}" aria-hidden="true"></i>${word}</span>`).join('')}${unknownNote}</p>
    ${liftsBlock}
    ${runsBlock}
    ${L ? `<p class="source">Checked ${esc(clock(L.checked))}${recent(L.updated) ? ` · changed ${esc(timeAgo(L.updated))}` : ''}</p>` : ''}`;
  if (L) notes.push(`Lifts: live from ${sourceLink(L.page, `${r.name}’s lift status`)}.`);

  const { v: new24, est: new24Est } = last24(r);
  const new24Label = new24Est ? 'last 24 hrs (est.)' : 'last 24 hrs';

  const sources = f?.sources?.map((s) => SOURCE_NAMES[s] ?? s) ?? [];
  $('#grab-detail').innerHTML = `
    <div class="detail-head">
      <button type="button" class="icon" data-back aria-label="Back to all resorts">${UI.back}</button>
      <div class="detail-title">
        <h2><span>${esc(r.name)}<a class="site-link" href="${esc(r.url)}" target="_blank" rel="noopener" aria-label="${esc(r.name)} website (${esc(siteName(r.url))})" title="${esc(siteName(r.url))}">${EXT_ICON}</a></span>
          <span class="pill pill-${esc(r.status.state)}">${esc(r.status.label)}</span></h2>
        ${seasonText(r, today) || r.night ? `<p>${esc(seasonText(r, today))}${seasonText(r, today) && r.night ? ' · ' : ''}${r.night ? `<span class="night">${UI.moon}Night skiing to ${esc(hourText(r.night.until))}</span>` : ''}</p>` : ''}
      </div>
      <button type="button" class="icon star" data-fav="${esc(r.id)}" aria-pressed="${fav}" aria-label="${fav ? 'Unpin' : 'Pin'} ${esc(r.name)}">${fav ? UI.starFilled : UI.star}</button>
    </div>`;
  const top = `
    <div class="stats">
      ${stat(inches(new24), new24Label, '')}
      ${stat(inches(f?.next24), esc(byMorning(f)), rangeText(f?.next24Range))}
      ${stat(inches(f?.next72), 'next 3 days', rangeText(f?.next72Range))}
    </div>
    ${fallenLine(r)}
    ${surfaceLine(r)}
    ${bars}
    ${pastStrip(r)}
  `;
  if (f) notes.push(`Snow forecast: the middle of ${sources.length > 1 ? `${sources.length} forecasts (${esc(sources.join(', '))})` : 'the National Weather Service forecast'}${sources.length > 1 ? `, via ${sourceLink('https://www.weather.gov', 'NWS')} and ${sourceLink('https://open-meteo.com', 'Open-Meteo')}` : ''}. The small range runs from the lowest forecast to the highest (one far above the rest is capped); the resorts’ own reports have landed inside it about 8 times in 10.${state.data.sources.modelsReused ? ` Model forecast from ${esc(timeAgo(state.data.sources.modelsAt))}.` : ''}`);
  const nameOf = (id) => state.data.resorts.find((x) => x.id === id)?.name ?? id;
  const nameList = (ids) => ids.map(nameOf).join(ids.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ', and $1');
  if (f?.nearby?.from?.length) notes.push(`Estimates of past days here (marked est.) are scaled by how far off the weather models were at ${esc(nameList(f.nearby.from))} those same days, from their own snow reports (nearby resorts share storms, and the models’ misses; the nearer, the more they count).`);
  // The sources' record here: their next-day forecasts against what the resorts then reported.
  const rec = state.data.sources?.skill?.[1];
  const scored = rec ? Object.entries(rec).filter(([, x]) => x.n >= 5).sort((a, b) => a[1].mae - b[1].mae) : [];
  if (scored.length >= 2) {
    const fmt = ([id, x]) => `${esc(SOURCE_NAMES[id] ?? id)} off by ${inches(x.mae).replace('<1″', 'under 1″')}${Math.abs(x.bias) >= 0.5 ? ` (${x.bias > 0 ? 'high' : 'low'})` : ''}`;
    notes.push(`Track record: next-day forecasts against the ${esc(state.data.stateName ?? 'area')} resorts’ own reports, the last two weeks (${scored[0][1].n} resort-days): ${scored.map(fmt).join(', ')}, on average.${state.data.sources.weighted ? ' The next 3 days lean toward the more accurate ones.' : ''}`);
  }
  if (f?.correction?.nearby?.length && f.correction.factor !== 1) notes.push(`Model correction: the weather models are scaled ×${f.correction.factor} here, borrowed from ${esc(nameList(f.correction.nearby))} nearby (from their own snow reports against the models), until ${esc(r.name)} reports its own.`);
  else if (f?.correction?.factor && f.correction.factor !== 1) notes.push(`Model correction: the weather models (not the Weather Service forecast) are scaled ×${f.correction.factor} here, from ${esc(r.name)}’s own snow reports against the models’ estimates over the last ${f.correction.days} days (${inches(f.correction.reported)} reported, ${inches(f.correction.modeled)} modeled); trusted only as the evidence builds (several snowy days and plenty of snow), kept between 0.6 and 2×, and never applied to NOAA’s Blend, which NOAA corrects itself.`);
  if (f?.week2?.runs) notes.push(`Days 4–14 also draw on ${f.week2.runs} ensemble runs (European, American and Canadian models, each run many times from slightly different starts; ${sourceLink('https://open-meteo.com/en/docs/ensemble-api', 'Open-Meteo')}): days 4–7 average their middle with the forecasts above, days 8–14 are their middle alone, the range the middle half of the runs.`);
  if (f?.days.some((d) => d.uv != null)) notes.push(`UV index: each day’s peak, from ${sourceLink('https://open-meteo.com', 'Open-Meteo')}. At ski-area elevations, with snow reflecting it back, sunburn comes fast even on cold days.`);
  if (f) notes.push(`Weather: ${sourceLink(`https://forecast.weather.gov/MapClick.php?lat=${r.at[0]}&lon=${r.at[1]}`, 'National Weather Service forecast')}.`);
  const cams = camsSection(r, notes);
  const season = seasonSection(r, notes);
  const temps = tempSection(r, notes);
  if (report) notes.push(`Snow report: ${rep.source ? sourceLink(rep.source, `${r.name}’s snow report`) : sourceLink('https://www.coloradoski.com/snow-report/', 'Colorado Ski Country USA')}${rep.updated ? `, updated ${esc(timeAgo(rep.updated))}` : ''}.`);
  if (r.dates?.planned && r.dates.open) notes.push('Opening date as announced by the resort.');

  notes.push(`Trail map: runs and lifts from ${sourceLink('https://openskimap.org', 'OpenSkiMap')} (© ${sourceLink('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} contributors); open ones from the resort’s live status, matched by name. ${sourceLink(r.url, 'The resort’s own trail map')}.`);
  // The trail map drawn for this resort already, from the same lifts and runs (a view switch, the
  // clock ticking over): kept as it is, zoom and picked run included, instead of drawn again.
  const kept = $(`.trail-map[data-trail="${r.id}"]`);
  const keptParts = kept && kept.dataset.sig === trailSig(r) ? ['.trail-pick', '.trail-key'].map((sel) => kept.parentElement.querySelector(sel)) : null;
  $('#detail').innerHTML = `<nav class="jumps" aria-label="Sections"></nav>${top}
    ${cams}
    ${liftSection}
    ${report}
    ${season}
    ${temps}
    ${notes.length ? `<details class="about"${aboutOpen ? ' open' : ''}><summary><h3 class="section">About the data</h3></summary><ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul></details>` : ''}`;
  fillJumps();
  if (r.cams?.cams?.length) refreshCamAges(r);
  const fresh = $(`.trail-map[data-trail="${r.id}"]`);
  if (!keptParts) dropTrailMap();
  if (keptParts && fresh) {
    fresh.replaceWith(kept);
    // (Its caption and key too: the map's taps write to that caption.)
    ['.trail-pick', '.trail-key'].forEach((sel, k) => { const now = kept.parentElement.querySelector(sel); if (now && keptParts[k]) now.replaceWith(keptParts[k]); });
  } else trailMap(r);
}
// The resort page's sections as a row of chips that stays at the top: tap one to go there; the one
// being read is lit.
const JUMP_NAMES = { 'Last 7 days': 'Past week', 'Open terrain': 'Terrain', 'Snow report': 'Report', Temperature: 'Temps', 'About the data': 'Sources' };
let jumpHeads = [];
// (The sources stay folded until asked for, and open through a redraw once they are.)
let aboutOpen = false;
document.addEventListener('toggle', (e) => { if (e.target.matches?.('#detail .about')) aboutOpen = e.target.open; }, true);
function fillJumps() {
  const nav = $('#detail .jumps');
  // (The first is the top of the page, the forecast.)
  jumpHeads = [nav, ...document.querySelectorAll('#detail h3.section:not([data-nojump])')];
  nav.innerHTML = jumpHeads.map((h, k) => {
    const name = k ? h.firstChild.textContent.trim() : 'Forecast';
    return `<button type="button" data-jump="${k}">${esc(JUMP_NAMES[name] ?? name)}</button>`;
  }).join('');
  litJump = -1;
  lightJump();
}
let litJump = -1;
function lightJump() {
  const nav = $('#detail .jumps');
  if (!nav || $('#detail').hidden) return;
  const body = $('#sheet-body');
  const line = body.getBoundingClientRect().top + nav.offsetHeight + 24;
  let k = 0;
  for (let i = 1; i < jumpHeads.length; i++) if (jumpHeads[i].getBoundingClientRect().top <= line) k = i;
  if (body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2 && !jumpHeads.at(-1).closest('.about:not([open])')) k = jumpHeads.length - 1; // (the end: a short last section)
  if (k === litJump) return;
  litJump = k;
  nav.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-current', String(i === k)));
  const on = nav.children[k];
  nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2 });
}
function jumpTo(k) {
  const fold = k ? jumpHeads[k].closest('.about') : null;
  if (fold) fold.open = true;
  const body = $('#sheet-body');
  const nav = $('#detail .jumps');
  const top = k ? body.scrollTop + jumpHeads[k].getBoundingClientRect().top - body.getBoundingClientRect().top - nav.offsetHeight - 8 : 0;
  body.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
{
  let queued = false;
  $('#sheet-body').addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; lightJump(); });
  }, { passive: true });
}

// What a resort's trail map is drawn from: when it's the same, the map drawn already stands.
const trailSig = (r) => JSON.stringify([r.id, isDarkTheme(), r.lifts?.runList?.map((x) => x.name), r.lifts?.lifts?.map((l) => [l.name, l.status]), r.lifts?.ranNames, r.lifts?.levels]);

// ---------- trail map ----------
// A resort's runs and lifts (public/trails/<id>.json, scripts/trails.mjs: OpenStreetMap via OpenSkiMap)
// on a small map of its own, colored by difficulty; where the resort publishes what's open, the open
// runs and lifts bold, the rest faded. Pinch (or double-tap) to zoom; once zoomed in it pans, so a
// one-finger swipe over it at first still scrolls the page.
const trailCache = new Map();
// The trail map on screen (one at a time): the one before is taken down when another is drawn. A
// Leaflet map left behind is kept alive by its window listeners, with all its tiles and runs: browsing
// resort after resort, the page grew until Chrome closed it ("Can't open this page", Dec 2026).
let liveTrail = null; // { el, map }
function dropTrailMap(except = null) {
  if (!liveTrail || liveTrail.el === except) return;
  try { liveTrail.map.remove(); } catch { /* already gone */ }
  liveTrail = null;
}
let trailPick = null; // { id, kind, name, at }: the run or lift picked on a trail map
const isDarkTheme = () => document.documentElement.dataset.theme === 'dark';
const TRAIL_COLOR = { green: '#1f9d55', blue: '#2f6fde', black: '#1b1f24', double: '#1b1f24', park: '#e07b16' };
const { nameParts, isOpenName } = V; // (run and lift names matched loosely: public/views.js)
async function trailMap(r) {
  const el = $(`.trail-map[data-trail="${r.id}"]`);
  if (!el || !window.L) return;
  let data = trailCache.get(r.id);
  if (!data) {
    data = await fetch(`trails/${r.id}.json?v=__V__`).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    trailCache.set(r.id, data);
  }
  // (A redraw since this began: the new page has its own map; leave it alone.)
  if (!el.isConnected) return;
  el.dataset.sig = trailSig(r);
  if (!data) { el.parentElement.querySelectorAll('.trail-key, .trail-pick').forEach((x) => x.remove()); el.remove(); return; }
  const Lf = window.L;
  // (Shaped to the mountain: a tall resort like Keystone gets a taller frame, a wide one a shorter.)
  const pts = [...data.runs, ...data.lifts].flatMap((x) => x.c);
  if (pts.length) {
    const lat = pts.map((p) => p[0]);
    const lon = pts.map((p) => p[1]);
    const tall = (Math.max(...lat) - Math.min(...lat)) / ((Math.max(...lon) - Math.min(...lon)) * Math.cos((lat[0] * Math.PI) / 180) || 1);
    el.style.height = `${Math.round(Math.min(440, Math.max(220, el.clientWidth * tall + 24)))}px`;
  }
  // On a phone: two fingers zoom and move it (a pinch pans as it zooms), one finger always scrolls the
  // page. With a mouse: + and − to zoom, and dragging once zoomed in.
  const touch = matchMedia('(pointer: coarse)').matches;
  dropTrailMap(el);
  const map = Lf.map(el, { zoomControl: !touch, attributionControl: false, dragging: false, scrollWheelZoom: false, tap: true, zoomSnap: 0.25, maxZoom: 17 });
  liveTrail = { el, map };
  if (!touch) map.zoomControl.setPosition('topright');
  Lf.tileLayer(isDarkTheme() ? 'https://services.arcgisonline.com/arcgis/rest/services/Elevation/World_Hillshade_Dark/MapServer/tile/{z}/{y}/{x}' : 'https://services.arcgisonline.com/arcgis/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 17, detectRetina: true }).addTo(map);
  const openRuns = (r.lifts?.runList ?? []).map((x) => nameParts(x.name));
  // Lifts in service today: turning, on hold or scheduled now, or one that ran earlier today (after the
  // lifts stop for the night, the day's open runs still have the lifts that served them).
  const ranToday = new Set(r.lifts?.ranNames ?? []);
  const openLifts = (r.lifts?.lifts ?? []).filter((l) => ['open', 'hold', 'scheduled'].includes(l.status) || ranToday.has(l.name)).map((l) => nameParts(l.name));
  // Closed runs (and lifts) fade only where most of the open ones were found on the map by name: where
  // the map names them differently (Palisades, Nov 30, 2026: 37 of 96), fading the rest would show
  // open runs as closed. Then the ones found are bold and the rest stay as they are.
  const found = (open, items, loose = false) => { const names = items.map((x) => x.n).filter(Boolean); return open.length ? open.filter((o) => names.some((n) => isOpenName(n, [o], loose))).length / open.length : 1; };
  const runsKnown = Array.isArray(r.lifts?.runList) && found(openRuns, data.runs) >= 0.7;
  const liftsKnown = Boolean(r.lifts?.lifts?.length) && found(openLifts, data.lifts, true) >= 0.7;
  const runsPartly = Array.isArray(r.lifts?.runList) && !runsKnown;
  if (runsPartly || (r.lifts?.lifts?.length && !liftsKnown)) {
    const key = el.parentElement.querySelector('.trail-key');
    if (key) key.insertAdjacentHTML('beforeend', '<span class="tk-note">Not every open run or lift could be placed on the map: bold ones are open</span>');
  }
  // Everything drawn, kept for picking: { kind, name, level, open, c (lat/lons), layer }.
  const items = [];
  const bounds = [];
  // Open terrain as one connected network (public/views.js servedTerrain): the resort's open runs and
  // lifts in service, and the unnamed connectors between them, so no open run seems to stop short of
  // a lift. Closed (or unknown) underneath, open on top.
  const served = V.servedTerrain(data.runs, data.lifts, (n) => (runsKnown || runsPartly) && isOpenName(n, openRuns), (n) => isOpenName(n, openLifts, true));
  // And every open run joined up both ways: down to the bottom of a lift in service, and up from the top
  // of one. Where nothing open shows the way, the shortest one through the trails (views.js waysThrough),
  // just that stretch.
  const inService = data.lifts.filter((_, i) => served.lifts[i]);
  const ridesDown = (l) => ['gondola', 'cable_car', 'mixed_lift', 'funicular'].includes(l.t);
  const ways = runsKnown || runsPartly ? V.waysThrough(data.runs, served.runs, [...inService.map((l) => l.c[0]), ...inService.filter(ridesDown).map((l) => l.c.at(-1))], inService.map((l) => l.c.at(-1))) : [];
  const through = new Set(ways.map((w) => w.seg));
  // Expert runs as a double line, two rails like the trail map's ◆◆ (a wider line, the ground showing
  // down its middle), so they read apart from advanced at a glance, open or closed. (Not dashed: dashes
  // are closed lifts.)
  // A faded one (closed, or status unknown) is drawn whole in its own layer and the layer faded as one,
  // like the closed runs around it: fading the wide line and its middle separately left a bright stripe
  // down the middle that read as an open run (Keystone, Powderhorn, Dec 2, 2026).
  const ground = isDarkTheme() ? '#23272d' : '#ffffff';
  const fadedPane = (opacity) => {
    const name = `rails-${Math.round(opacity * 100)}`;
    if (!map.getPane(name)) {
      const pane = map.createPane(name);
      pane.style.opacity = String(opacity);
      pane.style.zIndex = '399'; // (under the open runs and the lifts)
    }
    return name;
  };
  const runLine = (c, level, color, { weight, opacity }) => {
    if (level !== 'double') return Lf.polyline(c, { color, weight, opacity, interactive: false }).addTo(map);
    const open = weight >= 4;
    const pane = opacity < 1 ? fadedPane(opacity) : 'overlayPane';
    const layer = Lf.polyline(c, { color, weight: open ? 7 : 4.5, opacity: 1, interactive: false, pane }).addTo(map);
    Lf.polyline(c, { color: ground, weight: open ? 2.6 : 1.7, opacity: 1, interactive: false, pane }).addTo(map);
    return layer;
  };
  // Advanced and expert as the resort marks them (its feed's levels, src/lifts.js summarizeLifts), over
  // the trail map's own, which leaves most expert runs as plain advanced.
  const ownLv = r.lifts?.levels && { black: r.lifts.levels.black.map(nameParts), double: r.lifts.levels.double.map(nameParts) };
  const levels = data.runs.map((run) => (!ownLv || !run.n || ['green', 'park'].includes(run.l) ? run.l
    : isOpenName(run.n, ownLv.double) ? 'double' : run.l === 'double' && isOpenName(run.n, ownLv.black) ? 'black' : run.l));
  const drawn = data.runs.map((run, i) => ({ run, open: served.runs[i], i })).sort((a, b) => a.open - b.open);
  for (const { run, open, i: ri } of drawn) {
    // (Black and expert runs light on the dark theme's relief, so they show.)
    const color = (isDarkTheme() && ['black', 'double'].includes(levels[ri])) ? '#dfe5ec' : TRAIL_COLOR[levels[ri]] ?? '#7a8594';
    const layer = runLine(run.c, levels[ri], color, runsKnown
      ? { weight: open ? 4 : 2, opacity: open ? 1 : 0.28 }
      : runsPartly ? { weight: open ? 4 : 2.5, opacity: open ? 1 : 0.8 }
      : { weight: 2, opacity: 0.5 }); // (which are open isn't published: all alike, muted)
    items.push({ kind: 'run', name: run.n, level: levels[ri], open, known: runsKnown || open, through: !open && through.has(ri), color, c: run.c, layer });
    bounds.push(...run.c);
  }
  for (const w of ways) {
    const run = data.runs[w.seg];
    const lv = levels[w.seg];
    const color = (isDarkTheme() && ['black', 'double'].includes(lv)) ? '#dfe5ec' : TRAIL_COLOR[lv] ?? '#7a8594';
    runLine(run.c.slice(w.from, w.to + 1), lv, color, { weight: 4, opacity: 1 });
  }
  const liftColor = isDarkTheme() ? '#ff6b6b' : '#d43a3a';
  for (const [li, lift] of data.lifts.entries()) {
    const open = served.lifts[li];
    // (Lifts in red, as trail maps draw them: never mistaken for a black run.)
    // (No lift list at all: every lift alike, muted, neither running nor closed.)
    const layer = Lf.polyline(lift.c, r.lifts?.lifts?.length
      ? { color: liftColor, weight: open ? 3 : 1.5, opacity: liftsKnown && !open ? 0.45 : 0.95, dashArray: liftsKnown && !open ? '3 4' : null, interactive: false }
      : { color: liftColor, weight: 1.8, opacity: 0.55, interactive: false }).addTo(map);
    items.push({ kind: 'lift', name: lift.n, type: lift.t, open, known: liftsKnown || open, color: liftColor, c: lift.c, layer });
    bounds.push(...lift.c);
  }
  if (!bounds.length) { el.remove(); return; }
  // (The frame takes in the towns and villages at the base too: they're what you orient by.)
  for (const p of data.places ?? []) if (p.k !== 'peak') bounds.push(p.c);
  map.fitBounds(bounds, { padding: [14, 14] });
  const fit = map.getZoom();
  const home = map.getCenter();
  map.setMinZoom(fit - 0.5);
  // (Pans only once zoomed in, taking over the touch then; zoomed back out, the whole mountain again
  // and a swipe over it scrolls the page.)
  map.on('zoomend', () => {
    const zoomed = map.getZoom() > fit + 0.2;
    el.classList.toggle('zoomed', zoomed);
    if (zoomed && !touch) map.dragging.enable();
    else if (!zoomed) {
      map.dragging.disable();
      if (Math.abs(map.getZoom() - fit) > 0.01 || !map.getCenter().equals(home)) map.setView(home, fit, { animate: false });
    }
  });

  // Landmarks for orientation: the towns, villages and neighborhoods around the resort and its named
  // peaks (scripts/trails.mjs), most important first, each where it fits without covering another (a
  // handful when the whole mountain shows; more once zoomed in). Never in the way of a tap.
  // First the resort's own names (src/trail-labels.js): its base villages at the bottom of the lifts
  // leaving them, its areas and lodges at the top of the lifts reaching them. Then the towns, villages and
  // peaks around it, less any that repeat one of those names or sit right on it.
  const PLACE_RANK = { base: 0, top: 1, town: 2, village: 3, hamlet: 4, area: 5, peak: 6 };
  const own = (data.labels ?? []).map((x) => ({ n: x.n, k: x.k === 'base' ? 'base' : 'top', c: x.c }));
  const dup = (p) => own.some((o) => nameParts(o.n).base === nameParts(p.n).base || Math.hypot((o.c[0] - p.c[0]) * 111, (o.c[1] - p.c[1]) * 85) < 0.4);
  const places = [...own, ...(data.places ?? []).filter((p) => !dup(p))].sort((a, b) => PLACE_RANK[a.k] - PLACE_RANK[b.k]);
  const placeLayer = Lf.layerGroup().addTo(map);
  function drawPlaces() {
    placeLayer.clearLayers();
    const size = map.getSize();
    const taken = [];
    const most = map.getZoom() > fit + 0.2 ? Infinity : 8;
    for (const p of places) {
      if (taken.length >= most) break;
      const pt = map.latLngToContainerPoint(p.c);
      const w = 14 + p.n.length * (p.k === 'peak' ? 5.6 : 7);
      // (Its name to the right of the mark, or to the left where the right runs off the map or into
      // another name: Breckenridge's town sits at the frame's edge.)
      const fits = (box) => box[0] >= 2 && box[2] <= size.x - 2 && box[1] >= 2 && box[3] <= size.y - 2
        && !taken.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]);
      // (Right of its mark first, then left, above, below: where the names crowd, as Vail's villages
      // along the valley floor do on a phone.)
      const name = w - 14;
      const spots = {
        right: [pt.x - 6, pt.y - 9, pt.x + w, pt.y + 9],
        left: [pt.x - w, pt.y - 9, pt.x + 6, pt.y + 9],
        above: [pt.x - name / 2 - 4, pt.y - 24, pt.x + name / 2 + 4, pt.y + 6],
        below: [pt.x - name / 2 - 4, pt.y - 6, pt.x + name / 2 + 4, pt.y + 24],
      };
      const side = Object.keys(spots).find((k) => fits(spots[k]));
      if (!side) continue;
      taken.push(spots[side]);
      const mark = p.k === 'peak' ? '<i class="tp-peak">▲</i>' : p.k === 'top' ? '<i class="tp-top"></i>' : '<i class="tp-dot"></i>';
      Lf.marker(p.c, { icon: Lf.divIcon({ className: `trail-place tp-${p.k} tp-${side}`, html: `${mark}<span>${esc(p.n)}</span>`, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(placeLayer);
    }
  }
  drawPlaces();
  map.on('zoomend moveend', drawPlaces);

  // Picking: a tap takes the nearest run or lift within a fingertip (no exact hit needed; where lines
  // cross, the nearer). It stays picked: the whole run (each piece by that name) haloed, its name
  // pinned where it was tapped, its details in the line under the map. A tap on open ground clears it.
  const pick = el.parentElement.querySelector('.trail-pick');
  const LIFT_TYPES = { chair_lift: 'chairlift', gondola: 'gondola', mixed_lift: 'gondola and chairs', cable_car: 'tram', drag_lift: 'surface lift', t_bar: 'T-bar', j_bar: 'J-bar', platter: 'platter', rope_tow: 'rope tow', magic_carpet: 'carpet', funicular: 'funicular' };
  const LEVEL_NAMES = { green: 'Easiest', blue: 'Intermediate', black: 'Advanced', double: 'Expert', park: 'Terrain park' };
  const chosen = Lf.layerGroup().addTo(map);
  const hint = () => {
    if (pick) pick.innerHTML = `<span class="muted">${touch ? 'Tap a run or lift for its name · two fingers to zoom' : 'Click a run or lift for its name · + and − to zoom'}</span>`;
  };
  function details(it) {
    const words = [];
    if (it.kind === 'run') {
      if (LEVEL_NAMES[it.level]) words.push(LEVEL_NAMES[it.level]);
      const own = (r.lifts?.runList ?? []).find((x) => isOpenName(it.name, [nameParts(x.name)]));
      if (it.through) words.push('way to the lift open');
      else if (it.known) words.push(it.open ? 'open' : 'closed');
      if (own?.groomed) words.push('groomed');
    } else {
      words.push(LIFT_TYPES[it.type] ?? 'lift');
      const own = (r.lifts?.lifts ?? []).find((l) => isOpenName(it.name, [nameParts(l.name)], true));
      if (own) words.push(own.status === 'closed' && ranToday.has(own.name) ? 'ran today' : ({ open: 'open', hold: 'on hold', scheduled: 'scheduled', closed: 'closed' })[own.status] ?? own.status);
      else if (it.known) words.push(it.open ? 'open' : 'closed');
      if (own?.hours && own.status !== 'closed') words.push(own.hours);
    }
    return words;
  }
  function choose(it, at) {
    chosen.clearLayers();
    trailPick = it ? { id: r.id, kind: it.kind, name: it.name, at } : null;
    if (!it) return hint();
    const same = it.name ? items.filter((x) => x.kind === it.kind && x.name === it.name) : [it];
    const halo = isDarkTheme() ? '#0b1118' : '#ffffff';
    for (const x of same) Lf.polyline(x.c, { color: halo, weight: 11, opacity: 0.9, interactive: false }).addTo(chosen);
    for (const x of same) Lf.polyline(x.c, { color: x.color, weight: 6, opacity: 1, interactive: false }).addTo(chosen);
    const label = it.name ?? (it.kind === 'run' ? 'Unnamed run' : 'Unnamed lift');
    Lf.tooltip({ permanent: true, direction: 'top', offset: [0, -8], className: 'trail-label', interactive: false })
      .setLatLng(at).setContent(esc(label)).addTo(chosen);
    if (pick) pick.innerHTML = `<b>${esc(label)}</b>${details(it).map((w) => ` · ${esc(w)}`).join('')}`;
  }
  map.on('click', (e) => {
    const p = e.containerPoint;
    let best = null;
    for (const it of items) {
      const near = V.nearestOnLine(it.c.map((ll) => map.latLngToContainerPoint(ll)), p);
      // (Open ones win a near tie: they're what people look for.)
      const d = near.d - (it.open ? 3 : 0);
      if (near.d <= 24 && (!best || d < best.d)) best = { it, d, at: map.containerPointToLatLng([near.x, near.y]) };
    }
    choose(best?.it ?? null, best?.at);
  });
  // (The same one again after the page redraws: a data refresh shouldn't drop what was picked.)
  const again = trailPick?.id === r.id ? items.find((x) => x.kind === trailPick.kind && x.name === trailPick.name) : null;
  if (again && trailPick.at) choose(again, trailPick.at);
  else hint();
}

// ---------- season chart ----------
// Snowpack (inches of water) this season vs the 1991–2020 normal, plus the next two weeks' forecast.

const SEASON_DAYS = 273; // Oct 1 → Jun 30
const MONTHS = ['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
const MONTH_STARTS = [0, 31, 61, 92, 123, 151, 182, 212, 243];

// This season (with its dashed 2-week projection) against normal; with a past season picked, that
// winter's line too, in its own color, so the two can be compared directly.
function seasonChart(st, ahead, past, bands) {
  const W = 320;
  const H = 128;
  const pad = { l: 4, r: 4, t: 20, b: 18 }; // room above for the "normal peak" label
  const last = st.season.at(-1);
  const proj = last && ahead?.length ? [last, ...ahead.map((w, i) => [last[0] + i + 1, last[1] + w])] : [];
  const shown = st.season;
  const maxY = Math.max(1, ...st.normal.map((p) => p[1]), ...shown.map((p) => p[1]), ...st.season.map((p) => p[1]), ...proj.map((p) => p[1]),
    ...(past ? past.points.map((p) => p[1]) : []), ...(bands ? bands.p90.map((p) => p[1]) : [])) * 1.08;
  const x = (d) => pad.l + (d / SEASON_DAYS) * (W - pad.l - pad.r);
  const y = (v) => H - pad.b - (v / maxY) * (H - pad.t - pad.b);
  const line = (pts) => pts.filter((p) => p[0] <= SEASON_DAYS).map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ');
  const area = st.normal.length ? `${line(st.normal)} L${x(Math.min(SEASON_DAYS, st.normal.at(-1)[0])).toFixed(1)} ${y(0)} L${x(st.normal[0][0]).toFixed(1)} ${y(0)} Z` : '';
  const months = MONTHS.map((m, i) => `<text x="${x(MONTH_STARTS[i] + 2).toFixed(1)}" y="${H - 4}">${m}</text>`).join('');
  const end = last;
  return `
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Snowpack this season${past ? ` and in ${past.season}` : ''} compared with normal">
      ${MONTH_STARTS.slice(1).map((d) => `<line class="grid" x1="${x(d)}" x2="${x(d)}" y1="${pad.t}" y2="${H - pad.b}"/>`).join('')}
      ${bands ? bandPaths(bands, x, y) : `<path class="normal" d="${area}"/>`}
      ${bands && st.normal.length ? `<path class="median" d="${line(st.normal)}"/>` : ''}
      ${past ? `<path class="halo" d="${line(past.points)}"/><path class="past" d="${line(past.points)}"/>` : ''}
      ${proj.length ? `<path class="halo" d="${line(proj)}"/><path class="proj" d="${line(proj)}"/>` : ''}
      <path class="halo" d="${line(shown)}"/><path class="now" d="${line(shown)}"/>
      ${end ? `<circle class="now-dot" cx="${x(end[0])}" cy="${y(end[1])}" r="3"/>
        <text class="now-label" text-anchor="end" x="${(x(end[0]) - 6).toFixed(1)}" y="${(y(end[1]) - 8).toFixed(1)}">now ${water(end[1])}</text>` : ''}
      ${proj.length > 1 ? (() => {
        const p = proj.at(-1);
        // Keep the label inside the chart: it flips to the left near the right edge.
        const flip = x(p[0]) > W - 70;
        return `<circle class="proj-dot" cx="${x(p[0])}" cy="${y(p[1])}" r="2.6"/>
          <text class="now-label" text-anchor="${flip ? 'end' : 'start'}" x="${(x(p[0]) + (flip ? -7 : 7)).toFixed(1)}" y="${(y(p[1]) - 6).toFixed(1)}">in 2 wks ${water(p[1])}</text>`;
      })() : ''}
      ${st.peak ? `<circle class="peak-dot" cx="${x(dayOfSeason(st.peak.date)).toFixed(1)}" cy="${y(st.peak.swe).toFixed(1)}" r="2.4"/>
        <text class="peak" x="${x(dayOfSeason(st.peak.date)).toFixed(1)}" y="${(y(st.peak.swe) - 6).toFixed(1)}">normal peak ${water(st.peak.swe)}</text>` : ''}
      ${months}
    </svg>`;
}

// Filled areas between percentile curves, driest to snowiest.
function bandPaths(b, x, y) {
  const strip = (lo, hi, cls) => {
    const top = hi.map((p) => `${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`);
    const bottom = [...lo].reverse().map((p) => `${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`);
    return `<path class="band ${cls}" d="M${top.join(' L')} L${bottom.join(' L')} Z"/>`;
  };
  const zero = b.p10.map(([d]) => [d, 0]);
  return strip(zero, b.p10, 'b-low') + strip(b.p10, b.p25, 'b-below') + strip(b.p25, b.p75, 'b-normal')
    + strip(b.p75, b.p90, 'b-above') + strip(b.p90, b.max, 'b-high');
}

function dayOfSeason(ymd) {
  const [yr, m] = ymd.split('-').map(Number);
  const start = Date.parse(`${m >= 10 ? yr : yr - 1}-10-01T12:00:00Z`);
  return Math.round((Date.parse(`${ymd}T12:00:00Z`) - start) / 864e5);
}

// ---------- Colorado overview ----------
// The whole state's winter at a glance: what's open, fresh snow and the week ahead, statewide snowpack
// and temperature against normal (public/history/colorado.json and public/temps/colorado.json, made by
// scripts/statewide.mjs), and each region's snowpack.
const OVERVIEW = 'overview';
// The state's own name, for its overview and headings ("Colorado", "Utah"), and its slug in links
// (#co/colorado, #ut/utah: the overview).
const stateName = () => state.data?.stateName ?? 'Colorado';
const stateSlug = () => stateName().toLowerCase();
// The area's snowpack normals (colorado.json…): undefined until asked for, then a promise while
// loading, then the data, or null for an area without them (asked once, never again).
let stateHistory;
function loadStateHistory() {
  if (stateHistory === undefined) {
    stateHistory = fetch(`history/${stateSlug()}.json`).then((res) => (res.ok ? res.json() : null)).catch(() => null)
      .then((d) => { stateHistory = d ?? null; if (state.selected === OVERVIEW) render(); return d; });
  }
  return stateHistory;
}
// One entry per snow station (several resorts can share one).
// Each resort's main station once (the statewide figures and history are built from these; the extra
// stations some resorts average in are left out so they don't count twice).
const stationsList = () => {
  const main = new Set(state.data.resorts.map((r) => r.station).filter(Boolean));
  return Object.entries(state.data.snowpack ?? {}).filter(([id]) => main.has(id)).map(([id, s]) => ({ id, ...s }));
};
// Statewide % of normal: all the stations' snow water against all their normals.
// (minNormal: below this much normal water, a % swings wildly; a region with one station can go lower.)
// (Until the stations' normal averages an inch of snow water: early, not "517 %".)
function statewidePct(list = stationsList(), minNormal = 2) {
  const ok = list.filter((s) => s.latest?.normal != null);
  const have = ok.reduce((a, s) => a + s.latest.swe, 0);
  const normal = ok.reduce((a, s) => a + s.latest.normal, 0);
  return normal >= Math.max(minNormal, ok.length) ? Math.round((have / normal) * 100) : null;
}
// Average of the stations' curves, day by day ([day, value] points, filled in between).
function averageCurve(curves) {
  const at = (pts, d) => {
    if (!pts.length || d < pts[0][0] || d > pts.at(-1)[0]) return null;
    let i = 1;
    while (i < pts.length && pts[i][0] < d) i++;
    const [d0, v0] = pts[i - 1];
    const [d1, v1] = pts[Math.min(i, pts.length - 1)];
    return d1 === d0 ? v0 : v0 + ((v1 - v0) * (d - d0)) / (d1 - d0);
  };
  const last = Math.min(...curves.filter((c) => c.length).map((c) => c.at(-1)[0]));
  const out = [];
  for (let d = 0; d <= last; d++) {
    const vals = curves.map((c) => at(c, d)).filter((v) => v != null);
    if (vals.length >= curves.length * 0.7) out.push([d, Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100]);
  }
  return out;
}
function todayStats() {
  const rs = state.data.resorts;
  const open = rs.filter((r) => r.status.state === 'open');
  const sum = (f) => rs.reduce((a, r) => { const v = f(r); return v ? [a[0] + v.open, a[1] + v.total] : a; }, [0, 0]);
  const lifts = sum((r) => (r.status.state === 'open' ? (r.report?.lifts?.total ? r.report.lifts : r.lifts) : null));
  const runs = sum((r) => (r.status.state === 'open' ? r.report?.trails : null));
  const top = (key) => rs.map((r) => ({ r, v: METRICS[key].get(r) ?? 0 })).sort((a, b) => b.v - a.v)[0];
  return { open, lifts, runs, fresh: top('new24'), week: top('next72') };
}
// ---------- Best bet ----------
// Which open resort looks best for skiing today and tomorrow, scored from what makes a good day:
// fresh snow (most), how much terrain is open, sun vs storm, wind, temperature, and base. Each pick
// lists its reasons so it can be judged, not just trusted.
const windMph = (s) => Math.max(0, ...String(s ?? '').match(/\d+/g)?.map(Number) ?? [0]);
// What the snow surface is likely to be like on a day (0 today, 1 tomorrow), and why: the snow-quality
// part of the best bet (about −30 to +30 points, next to fresh snow's 40), and the "Snow today" line on
// a resort's page. Built from the weather at mid-mountain (r.wx: yesterday/today/tomorrow highs, the
// night's low, sunshine, gusts), the terrain log (runs open each day), which way the terrain faces,
// the resort's surface report and the snow it's had.
//  - Untouched: just opened, or runs opened since the day before (nobody's skied them yet).
//  - Refreshes: light snow most days keeps runs soft and covers the skied-off spots, without a big
//    storm's crowds and closures (the "Goldilocks" pattern ski forecasters favor).
//  - New snow's character: falling into a cold night it's light and dry; near freezing, heavy and wet.
//    Fresh snow with sun and light wind is the classic best day; a huge dump brings delays and crowds.
//  - Melt-freeze: a day above freezing then a night well below turns the surface firm and icy until
//    the sun softens it again; worse after a sunny day and on terrain facing south or west.
//  - Cold days keep packed snow dry and grippy.
//  - Wind: with fresh snow, drifts and scoured spots; strong wind without it scours the snow hard.
//  - Traffic: days since fresh snow or new terrain, heavier with few runs open, on weekends, and
//    near Denver; that's how runs get skied off.
//  - The resort's own surface report, and whether the base is mostly machine-made.
const SUN_EXPOSURE = { S: 1.5, SW: 1.5, W: 1.3, SE: 1.3, E: 1.1, NW: 0.9, NE: 0.8, N: 0.7 };
const NEAR_DENVER = new Set(['I-70 / Summit', 'Front Range', 'Vail Valley']);
// New snow on the slopes now: the last report's 24 hours, and what's fallen since it (estimated).
const freshNow = (r) => (last24(r).v ?? 0) + (r.forecast?.since ?? 0);
function snowSurface(r, which) {
  const out = { score: 0, notes: [], cons: [] }; // (cons: the notes that count against it)
  const add = (pts, text) => { out.score += pts; if (text) { out.notes.push(text); if (pts < 0) out.cons.push({ pts, text }); } };
  const today = dayIn();
  const date = addDays(today, which);
  const wx = r.wx ?? [];
  const day = wx.find((d) => d.date === date);
  const before = wx.find((d) => d.date === addDays(date, -1));
  const f = r.forecast;
  const fresh = which === 0 ? freshNow(r) : (f?.days?.[0]?.snow ?? 0);

  // Untouched terrain.
  const opened = r.dates?.open && r.status.state === 'open' ? Math.round((Date.parse(date) - Date.parse(r.dates.open)) / 864e5) : null;
  const log = r.terrainLog ?? [];
  const runsOn = (d) => log.find((e) => e.date === d)?.runs ?? null;
  // (Runs open now against the day or two before: for tomorrow, today's new runs are still barely skied.)
  const nowRuns = runsOn(today) ?? r.report?.trails?.open ?? null;
  const earlier = [1, 2].map((n) => runsOn(addDays(today, -n))).filter((v) => v != null);
  const newRuns = nowRuns != null && earlier.length ? nowRuns - Math.min(...earlier) : 0;
  let untouched = false;
  if (opened != null && opened >= 0 && opened <= 6) {
    untouched = opened <= 3;
    add(opened <= 1 ? 14 : opened <= 3 ? 9 : 4, opened <= 1 ? 'just opened: untouched runs' : `opened ${opened} days ago: little traffic yet`);
  } else if (newRuns >= 2 || (nowRuns && newRuns / nowRuns >= 0.15 && newRuns > 0)) {
    untouched = true;
    add(newRuns >= 6 ? 10 : 6, `${newRuns} run${newRuns === 1 ? '' : 's'} newly opened: untouched`);
  }

  // Refreshes: light snow on most of the last few days (the resort's 24-hour report for today).
  const past = (f?.pastDays ?? []).map((d) => d.snow ?? 0).reverse(); // yesterday first
  const recent = which === 0 ? [last24(r).v == null && past[0] ? past[0] : fresh, ...past.slice(1, 4)] : [f?.days?.[0]?.snow ?? 0, last24(r).v ?? past[0] ?? 0, ...past.slice(1, 3)];
  const snowyDays = recent.filter((v) => v >= 1).length;
  if (snowyDays >= 3) add(8, `light snow ${snowyDays} of the last 4 days: soft, refreshed`);
  else if (snowyDays === 2 && fresh < 6) add(4, 'refreshed by recent light snow');

  // The new snow itself.
  if (fresh >= 2 && day?.lo != null) {
    if (day.lo <= 20) add(3, 'light, dry new snow');
    else if (day.lo >= 29) add(-3, 'heavy, wet new snow');
  }
  if (fresh >= 3 && (day?.sun ?? 0) > 350 && (day?.gust ?? 0) < 25) add(4, 'bluebird after new snow');
  if (fresh >= 18) add(-3, 'huge dump: expect terrain delays and crowds');

  // Melt-freeze, or cold and dry.
  if (before?.hi != null && day?.lo != null && before.hi >= 34 && day.lo <= 28) {
    const exposure = SUN_EXPOSURE[r.aspect] ?? 1;
    const bake = exposure * (before.sun == null ? 1 : before.sun > 400 ? 1.3 : before.sun < 150 ? 0.7 : 1);
    add(-Math.round(6 * bake), `melt-freeze: ${deg(before.hi)} the day before, ${deg(day.lo)} overnight, so firm and icy early${bake > 1.2 ? ' (sun-baked)' : ''}`);
    // When it softens: the sun reaches east and south faces first; shaded north faces hold firm longest.
    if (day.hi != null && day.hi >= 34 && (day.sun ?? 0) > 300) {
      if (exposure >= 1.1) add(3, 'softening by late morning in the sun');
      else add(1, 'softening by early afternoon; shaded runs stay firm');
    }
  } else if (fresh < 1 && day?.hi != null && day.hi < 30 && (before?.hi ?? 99) < 32) {
    add(2, 'staying cold: dry, grippy snow');
  }

  // Wind.
  const gustBefore = before?.gust ?? 0;
  const gust = Math.max(gustBefore, day?.gust ?? 0);
  if (fresh >= 2 && gust >= 35) add(-4, `gusts to ${windNum(gust)} ${windUnit()}: drifts and wind-scoured spots`);
  else if (fresh < 1 && gustBefore >= 45) add(-6, `gusts to ${windNum(gustBefore)} ${windUnit()} the day before: wind-scoured, hard snow`);

  // Traffic since the last refresh (2″+ of new snow, a run of light snow, or new terrain).
  if (r.status.state === 'open' && fresh < 3 && !untouched && snowyDays < 2) {
    let since = past.findIndex((v) => v >= 2);
    since = since < 0 ? 6 : since + 1 + which;
    if (opened != null && opened >= 0) since = Math.min(since, opened);
    const trails = r.report?.trails;
    const share = trails?.total ? trails.open / trails.total : 0.3;
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
    const load = (share < 0.15 ? 1.5 : share < 0.4 ? 1 : 0.6) * (dow === 0 || dow === 6 ? 1.4 : 1) * (NEAR_DENVER.has(r.region) ? 1.2 : 1);
    const pen = Math.min(10, Math.round(since * load * 0.8));
    if (pen >= 3) add(-pen, `${since}${since >= 6 ? '+' : ''} days of traffic since fresh snow${share < 0.15 ? ', on few runs' : ''}`);
  }

  // The resort's surface report, and machine-made snow.
  const surface = String(r.report?.surface ?? '').trim();
  const code = surface.toUpperCase();
  const word = (SURFACE[code] ?? surface).toLowerCase();
  if (/^(P|PDR|P\/PP)$/.test(code) || (/powder/i.test(surface) && !/packed/i.test(surface))) add(8, `reported: ${word}`);
  else if (code === 'PP' || /packed powder/i.test(surface)) add(5, 'reported: packed powder');
  else if (/^(HP|FG|ICY)$/.test(code) || /hard|icy|frozen/i.test(surface)) add(-8, `reported: ${word}`);
  const base = r.report?.depth;
  const natural = naturalDepth(r)?.v;
  if (!untouched && base >= 12 && natural != null && natural < base * 0.35) add(-3, 'mostly machine-made snow');
  return out;
}

// "Snow today": the surface estimate's reasons, for a resort that's open (or about to be).
function surfaceLine(r) {
  if (!['open', 'likely'].includes(r.status.state)) return '';
  const { score, notes } = snowSurface(r, 0);
  if (!notes.length) return '';
  const feel = score >= 8 ? 'good' : score <= -8 ? 'poor' : 'fair';
  return `<p class="surface-line surface-${feel}"><b>Snow today</b> ${esc(notes.slice(0, 3).join(' · '))}</p>`;
}

function dayScore(r, which) {
  const f = r.forecast;
  const day = f?.days?.[which];
  if (!day) return null;
  // Fresh snow on the slopes that morning: today, the last 24 hours (the resort's report first);
  // tomorrow, what falls today and overnight.
  const fresh = which === 0 ? freshNow(r) : (f.days[0]?.snow ?? 0);
  const during = day.snow ?? 0;
  const trails = r.report?.trails;
  const runs = trails?.total ? trails.open / trails.total : null;
  const lifts = r.report?.lifts?.total ? r.report.lifts : r.lifts?.total ? r.lifts : null;
  const liftFrac = lifts ? lifts.open / lifts.total : null;
  const base = r.report?.depth ?? 0;
  const wind = windMph(day.wind);
  const sky = String(day.sky ?? '').toLowerCase();
  const hi = day.hi;
  let score = 0;
  score += (Math.min(fresh, 12) / 12) * 40;
  score += (Math.min(during, 8) / 8) * 8;
  score += Math.sqrt(runs ?? (liftFrac ?? 0) * 0.5) * 20;
  score += (liftFrac ?? 0) * 5;
  score += (Math.min(base, 48) / 48) * 10;
  score += /sunny|clear/.test(sky) ? 8 : /snow/.test(sky) ? 4 : /cloud/.test(sky) ? 3 : 0;
  // Wind and cold as felt at mid-mountain (gusts, and the coldest it feels with the wind); where the
  // models are missing, the Weather Service's steady wind and high.
  const { gust, feel } = day;
  const windPts = gust >= 45 || wind >= 25 ? 12 : gust >= 35 ? 8 : gust >= 25 || wind >= 15 ? 4 : 0;
  const coldPts = feel != null ? (feel <= -10 ? 8 : feel <= 0 ? 5 : 0) : hi != null && hi < 5 ? 6 : 0;
  score -= windPts + coldPts;
  if (hi != null && !coldPts) score += hi >= 18 && hi <= 38 ? 7 : hi > 45 ? -6 : 0;
  const cold = coldPts ? (feel != null ? `feels like ${deg(feel)}` : `a high of ${deg(hi)}`) : null;
  const windy = windPts >= 8 ? (gust != null ? `gusts to ${windNum(gust)} ${windUnit()}` : `windy, ${windNum(wind)} ${windUnit()}`) : null;
  const q = snowSurface(r, which);
  score += q.score;
  const reasons = [];
  if (fresh >= 1) reasons.push(which === 0 ? `${inches(fresh)} fresh` : `${inches(fresh)} today and overnight`);
  if (during >= 1) reasons.push(`${inches(during)} more during the day`);
  if (runs != null) reasons.push(`${Math.round(runs * 100)}% of runs open`);
  else if (lifts) reasons.push(`${lifts.open} of ${tot(lifts)} lifts`);
  if (day.sky) reasons.push(`${day.sky.replace(/^Chance /, '').replace(/ Showers.*/, ' showers')}, ${deg(hi)}`);
  if (cold) reasons.push(cold);
  if (windy) { if (!q.notes.some((t) => t.startsWith('gusts to'))) reasons.push(windy); }
  else if (windPts) reasons.push(`breezy (${gust != null ? `gusts ${windNum(gust)}` : windNum(wind)} ${windUnit()})`);
  else if (wind || gust != null) reasons.push('light wind');
  if (base) reasons.push(`${inches(base)} base`);
  // What the snow will be like leads (after any fresh snow, which is first).
  reasons.splice(fresh >= 1 ? 1 : 0, 0, ...q.notes.slice(0, 2));
  if (which === 0 && r.night) reasons.unshift(`lifts to ${hourText(r.night.until)}`);
  // The short version, for the list's cards: what's good about it, then the main drawback by itself.
  // (Wind and bitter cold count together: a day at −5° and 30 mph is one drawback, not two.)
  const raw = [cold, windy].filter(Boolean);
  const cons = [...q.cons, ...(raw.length ? [{ pts: -((cold ? coldPts : 0) + (windy ? windPts : 0)), text: raw.join(' with ') }] : [])].sort((a, b) => a.pts - b.pts);
  const but = cons[0]?.text.replace(/^melt-freeze:.*?, so /, '').replace(/^huge dump: /, '') ?? null;
  const pros = reasons.filter((t) => !q.cons.some((c) => c.text === t) && !/^(windy|breezy)/.test(t) && t !== cold && t !== windy);
  return { r, score, reasons, pros, but };
}
// scope: 'all', 'favs' (starred), or 'filter' (the pass and ★ filters now on).
// Late afternoon on, today's pick is for tonight: among resorts with night skiing still to come.
const tonight = () => denverHour() >= 15 && state.data.resorts.some((r) => r.status.state === 'open' && r.night && Number(r.night.until.slice(0, 2)) > denverHour());
function bestBets(which, scope = 'all') {
  const d = state.data;
  const tomorrow = addDaysIso(d.today, 1);
  const night = which === 0 && tonight();
  return d.resorts
    .filter((r) => scope === 'all' || (scope === 'favs' ? state.favs.has(r.id) : matches(r)))
    .filter((r) => !night || r.night)
    // Open that day: open now, or opening tomorrow for tomorrow's pick.
    .filter((r) => r.status.state === 'open' || (which === 1 && r.status.state === 'soon' && r.status.date === tomorrow))
    .map((r) => dayScore(r, which)).filter(Boolean).sort((a, b) => b.score - a.score);
}
const addDaysIso = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
function bestBetCard(which, scope = 'all', most = 4) {
  const bets = bestBets(which, scope);
  if (!bets.length) return '';
  const [top, next] = bets;
  const when = which === 0 ? (tonight() ? 'tonight' : 'today') : 'tomorrow';
  const label = scope === 'all' ? `Best bet ${when}` : scope === 'favs' || state.favsOnly ? `Your best ${when}` : `Best ${scopeName(scope)} ${when}`;
  return `
    <button type="button" class="best-bet${scope !== 'all' ? ' best-fav' : ''}" data-open="${esc(top.r.id)}">
      <small>${esc(label)}</small>
      <b>${esc(top.r.name)}</b>
      <span>${esc((most > 2 ? top.reasons : top.pros).slice(0, most).join(' · '))}</span>
      ${most <= 2 && top.but ? `<span class="best-but">But ${esc(top.but)}</span>` : ''}
      ${next && most > 2 ? `<em>Next best: ${esc(next.r.name)}</em>` : ''}
    </button>`;
}

// The same picks within the filters now on (e.g. Ikon only), and among the resorts you've starred
// (the ones you can and would ski). Each row shows once two or more of its resorts are open that
// day; with one there's nothing to choose. A row that would repeat another is left out.
const passFiltered = () => state.pass !== 'all' || state.favsOnly;
function scopeName(scope) {
  if (scope === 'favs') return '★ Yours';
  const pass = state.pass === 'other' ? 'Other passes' : state.pass !== 'all' ? PASS_NAMES[state.pass] : '';
  return state.favsOnly ? `★ ${pass || 'Yours'}` : pass;
}
const scopeRow = (scope) => (bestBets(0, scope).length < 2 && bestBets(1, scope).length < 2 ? ''
  : `<div class="best-bets">${bestBetCard(0, scope) || '<span></span>'}${bestBetCard(1, scope)}</div>`);
function scopedBets() {
  const filter = passFiltered() ? scopeRow('filter') : '';
  const favs = state.favsOnly && state.pass === 'all' ? '' : scopeRow('favs');
  return filter + favs;
}

// ---------- Today in Colorado ----------
// Highlights computed from the data (facts, with forecast ranges), plus the NWS forecasters' key
// messages and active alerts, quoted as published (the build fetches them; src/insights.js).
const listNames = (rows) => rows.map(({ r, v, range }) => `${esc(r.name)} <b>${inches(v)}</b>${range ? ` <span class="muted">(${esc(range)})</span>` : ''}`).join(', ');
function highlights() {
  const d = state.data;
  const out = [];
  const top = (key, min) => d.resorts.map((r) => ({ r, v: r.forecast?.[key] ?? 0, range: rangeText(r.forecast?.[`${key}Range`]) }))
    .filter((x) => x.v >= min).sort((a, b) => b.v - a.v).slice(0, 3);
  const fresh = d.resorts.map((r) => ({ r, v: reportCurrent(r) ? r.report.new24 ?? 0 : 0 })).filter((x) => x.v >= 2).sort((a, b) => b.v - a.v).slice(0, 4);
  if (fresh.length) out.push(`<b>Fresh snow</b> in the last 24 hours (resort reports): ${listNames(fresh)}.`);
  const soon3 = top('next72', 3);
  if (soon3.length) out.push(`<b>Next 3 days</b>, the most snow: ${listNames(soon3)}.`);
  else {
    const best = d.resorts.map((r) => r.forecast?.next72 ?? 0).reduce((a, b) => Math.max(a, b), 0);
    out.push(`<b>Next 3 days:</b> little new snow anywhere${best >= 0.5 ? ` (at most about ${inches(best)})` : ''}.`);
  }
  const night = top('next24', 3).filter((x) => !soon3.some((s) => s.r.id === x.r.id && s.v === x.v));
  if (night.length) out.push(`<b>By morning:</b> ${listNames(night)}.`);
  const today = d.today;
  const opened = d.resorts.filter((r) => r.status.state === 'open' && r.dates?.open && r.dates.open <= today && (Date.parse(today) - Date.parse(r.dates.open)) / 864e5 <= 3);
  if (opened.length) out.push(`<b>Just opened:</b> ${opened.map((r) => esc(r.name)).join(', ')}.`);
  const soon = d.resorts.filter((r) => r.status.state === 'soon' && r.status.date && (Date.parse(r.status.date) - Date.parse(today)) / 864e5 <= 7)
    .sort((a, b) => a.status.date.localeCompare(b.status.date));
  if (soon.length) out.push(`<b>Opening this week:</b> ${soon.map((r) => `${esc(r.name)} <span class="muted">${esc(monthDay(r.status.date))}</span>`).join(', ')}.`);
  const regions = regionPcts();
  if (regions.length > 1) {
    const hi = regions[0];
    const lo = regions.at(-1);
    out.push(`<b>Snowpack:</b> ${esc(hi.name)} leads at ${hi.pct}% of normal; ${esc(lo.name)} is lowest at ${lo.pct}%.`);
  }
  return out;
}
function regionPcts() {
  const d = state.data;
  return [...new Set(d.resorts.map((r) => r.region))].map((name) => {
    const ids = [...new Set(d.resorts.filter((r) => r.region === name && r.station).map((r) => r.station))];
    return { name, pct: statewidePct(ids.map((id) => ({ id, ...d.snowpack[id] })), 0.5), resorts: d.resorts.filter((r) => r.region === name).map((r) => r.name) };
  }).filter((g) => g.pct != null).sort((a, b) => b.pct - a.pct);
}
const alertTime = (iso) => (iso ? V.dateFormat('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: areaZone() }).format(new Date(iso)) : '');
function alertsBlock(alerts) {
  if (!alerts?.length) return '';
  return alerts.map((a) => `
    <div class="alert alert-${/warning/i.test(a.event) ? 'warn' : /watch/i.test(a.event) ? 'watch' : 'adv'}">
      <b>${esc(a.event)}</b>
      <span>${esc(a.areas.split(';').slice(0, 3).map((s) => s.trim()).join(' · '))}${a.areas.split(';').length > 3 ? ' …' : ''}</span>
      <small>${a.ends ? `Until ${esc(alertTime(a.ends))}` : ''}${a.office ? ` · ${esc(a.office)}` : ''}</small>
    </div>`).join('');
}
function todaySection() {
  const ins = state.data.insights;
  const items = highlights();
  const disc = ins?.discussions ?? [];
  return `
    <h3 class="section">Today in ${esc(stateName())}</h3>
    <div class="best-bets">${bestBetCard(0)}${bestBetCard(1)}</div>
    ${scopedBets()}
    <p class="best-note">Picked from fresh snow, open terrain, sun, wind, temperature and base, among resorts open that day.</p>
    ${alertsBlock(ins?.alerts)}
    <ul class="highlights">${items.map((t) => `<li>${t}</li>`).join('')}</ul>
    ${disc.length ? `<h3 class="section">From the forecasters <span class="section-note">National Weather Service, as written</span></h3>
      ${disc.map((o) => `
        <div class="nws">
          <p class="nws-head"><b>${esc(o.name)}</b> <span class="muted">${esc(o.covers)}</span></p>
          <ul>${o.messages.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
          <p class="source">Issued ${esc(timeAgo(o.issued))} · ${sourceLink(o.url, 'full discussion')}</p>
        </div>`).join('')}` : ''}`;
}

// The list's first answer, where to go: today's and tomorrow's picks, each with its main reasons, tap
// for the resort. Within the pass and ★ filters when they're on.
function picksRow() {
  const scope = passFiltered() ? 'filter' : state.sort === 'mine' && bestBets(0, 'favs').length ? 'favs' : 'all';
  const cards = [0, 1].map((which) => bestBetCard(which, scope, 2)).filter(Boolean);
  return cards.length ? `<div class="best-bets picks">${cards.join('')}</div>` : '';
}
// One line for the area's card: an active alert, if any.
function headlineInsight() {
  const a = state.data.insights?.alerts?.[0];
  return a ? `<span class="dot-alert"></span>${esc(a.event)}: ${esc(a.areas.split(';')[0].trim())}` : '';
}
function overviewCard() {
  if (!state.data?.snowpack || !AREAS.some((a) => a.code === state.code)) return '';
  const t = todayStats();
  const pct = statewidePct();
  return `
    <button type="button" class="row card overview-card" data-open="${OVERVIEW}">
      <span class="card-top">
        <span class="co-badge" data-west role="button" aria-label="All ski areas" title="All ski areas">${esc(state.code)}</span>
        <span class="row-name">${esc(stateName())} today</span>
        <span class="card-more">Overview${UI.chevron}</span>
      </span>
      ${headlineInsight() ? `<span class="row-sub overview-line">${headlineInsight()}</span>` : ''}
      <span class="card-stats">
        <span class="cs"><b>${t.open.length}/${state.data.resorts.length}</b><small>Open</small></span>
        <span class="cs"><b>${t.lifts[1] ? `${t.lifts[0]}` : '–'}</b><small>Lifts today</small></span>
        <span class="cs"><b class="lvl-${seasonLevel(pct)}">${pct != null ? `${pct}%` : '–'}</b><small>Snowpack</small></span>
        <span class="cs"><b>${inches(t.week.v)}</b><small>Most +3d</small></span>
      </span>
    </button>`;
}
function renderOverview() {
  const d = state.data;
  const t = todayStats();
  const list = stationsList();
  const pct = statewidePct(list);
  const notes = [];
  $('#grab-detail').innerHTML = `
    <div class="detail-head">
      <button type="button" class="icon" data-back aria-label="Back to all resorts">${UI.back}</button>
      <div class="detail-title">
        <h2>${esc(stateName())} <span class="pill pill-open">${t.open.length} open</span></h2>
        <p>Ski country · ${d.resorts.length} resorts · ${list.length} mountain snow stations</p>
      </div>
    </div>`;
  const tile = (num, label, sub = '') => `<div class="stat"><b>${num}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const soon = d.resorts.filter((r) => r.status.state === 'soon' && r.status.date).sort((a, b) => a.status.date.localeCompare(b.status.date)).slice(0, 4);
  const best = d.resorts.map((r) => ({ r, v: r.forecast?.next72 ?? 0 })).sort((a, b) => b.v - a.v).slice(0, 4);

  // Statewide snowpack: the average station's snow water this season against past winters.
  const h = loadStateHistory();
  const hist = h && !(h instanceof Promise) ? h : null;
  let snowChart = h === null ? '' : '<p class="muted small">Loading…</p>';
  if (hist) {
    const curve = (k) => hist.days.map((v, i) => (v ? [i, v[k]] : null)).filter(Boolean).filter((_, i) => i % 3 === 0);
    const bands = { p10: curve(0), p25: curve(1), p75: curve(3), p90: curve(4), max: curve(5), years: hist.seasons, first: hist.first, last: hist.last };
    const normal = curve(2);
    const peakAt = normal.reduce((a, p) => (p[1] > a[1] ? p : a), [0, 0]);
    const st = {
      season: averageCurve(list.map((s) => s.season ?? [])).filter((_, i, a) => i % 2 === 0 || i === a.length - 1),
      normal,
      peak: { swe: Math.round(peakAt[1] * 10) / 10, date: dateOfSeason(peakAt[0]) },
    };
    // The next two weeks, statewide: each station's projected gain (the average of its resorts'
    // forecasts), averaged over the stations, as the dashed line on from "now".
    const perStation = list.map((stn) => {
      const rows = d.resorts.filter((r) => r.station === stn.id && r.forecast?.waterAhead?.length).map((r) => r.forecast.waterAhead);
      if (!rows.length) return null;
      const n = Math.min(...rows.map((x) => x.length));
      return Array.from({ length: n }, (_, i) => rows.reduce((a, x) => a + x[i], 0) / rows.length);
    }).filter(Boolean);
    const days = perStation.length ? Math.min(...perStation.map((x) => x.length)) : 0;
    const ahead = days ? Array.from({ length: days }, (_, i) => perStation.reduce((a, x) => a + x[i], 0) / perStation.length) : null;
    snowChart = `${seasonChart(st, ahead, null, bands)}
      <p class="legend-line"><i class="k-now"></i>This season ${ahead ? '<i class="k-proj"></i>Next 2 weeks ' : ''}<i class="k-median"></i>Normal</p>
      <p class="band-key"><span class="b-high">Snowiest 10%</span><span class="b-above">Above</span><span class="b-normal">Typical</span><span class="b-below">Below</span><span class="b-low">Driest 10%</span></p>`;
    notes.push(`Ski-country snowpack: the average of the ${list.length} high-elevation SNOTEL stations near ${esc(stateName())}'s resorts (not all of Colorado) (USDA NRCS Snow Survey), against the same average over the ${hist.seasons} winters ${esc(hist.first)} to ${esc(hist.last)}; % of normal is their total snow water against their total 1991–2020 median.`);
  }

  // Regions: their stations' snow water against normal.
  const regions = regionPcts();
  const maxPct = Math.max(150, ...regions.map((g) => g.pct));
  const regionRows = regions.map((g) => `
    <li class="region">
      <span class="region-name">${esc(g.name)}<small>${esc(g.resorts.join(', '))}</small></span>
      <span class="region-bar"><i class="lvl-${seasonLevel(g.pct)}" style="width:${Math.max(3, (g.pct / maxPct) * 100).toFixed(0)}%"></i><em style="left:${((100 / maxPct) * 100).toFixed(0)}%"></em></span>
      <b class="pct lvl-${seasonLevel(g.pct)}">${g.pct}%</b>
    </li>`).join('');

  // Statewide temperature.
  // (Not asked for yet: ask once. An area without normals yet comes back null: no comparison then.)
  const tn = tempNormals.get(stateSlug());
  if (!tempNormals.has(stateSlug())) Promise.resolve(loadTemps(stateSlug())).then(() => { if (state.selected === OVERVIEW) render(); });
  let tempBlock = tn === null ? '' : '<p class="muted small">Loading…</p>';
  if (tn && !(tn instanceof Promise)) {
    const temps = averageCurve(list.map((s) => s.temps ?? []));
    const ahead = averageCurve(d.resorts.map((r) => (r.forecast?.days ?? []).filter((x) => x.hi != null && x.lo != null).map((x) => [dayOfSeason(x.date), (x.hi + x.lo) / 2])))
      .map(([dd, v]) => [dd, v]);
    const median = (dd) => tn.days[Math.min(tn.days.length - 1, Math.max(0, dd))]?.[2];
    const week = temps.slice(-7).filter(([dd]) => median(dd) != null);
    const diff = week.length >= 4 ? Math.round(week.reduce((a, [dd, v]) => a + v - median(dd), 0) / week.length) : null;
    tempBlock = `<p class="season-head">${diff == null ? 'This season so far, against normal' : Math.abs(diff) <= 1 ? 'The last week has been <b>about normal</b> in ski country'
      : `The last week has been <span class="temp-diff ${diff > 0 ? 'warm' : 'cold'}">${Math.round(Math.abs(toUnit(diff, true)))}${unitLabel()} ${diff > 0 ? 'warmer' : 'colder'}</span> than normal in ski country`}</p>
      ${tempChart(temps, ahead, tn.days)}
      <p class="legend-line temp-key"><i class="k-now"></i>This season <i class="k-proj"></i>Next 7 days <i class="k-median"></i>Normal</p>`;
    notes.push(`Ski-country temperature: the average daily mean (high and low) of the same ${list.length} mountain stations, roughly 9,000–11,500 ft (not Denver or the plains); normal range averaged from each station's ${tn.seasons} winters.`);
  }

  $('#detail').innerHTML = `
    <div class="stats stats-6">
      ${tile(`${t.open.length}`, 'resorts open', `of ${d.resorts.length}`)}
      ${tile(t.lifts[1] ? `${t.lifts[0]}` : '–', 'lifts running today', t.lifts[1] ? `of ${t.lifts[1]} at open resorts` : '')}
      ${tile(t.runs[1] ? `${t.runs[0]}` : '–', 'runs open', t.runs[1] ? `of ${t.runs[1]}` : '')}
      ${tile(pct != null ? `${pct}%` : '–', 'of normal snowpack', 'ski country')}
      ${tile(inches(t.fresh.v), 'most new snow', t.fresh.v >= 0.5 ? esc(t.fresh.r.name) : 'last 24 hrs')}
      ${tile(inches(t.week.v), 'most, next 3 days', esc(t.week.r.name))}
    </div>
    ${todaySection()}
    <h3 class="section">Snowpack, ski country <span class="section-note">${list.length} mountain stations</span></h3>
    <p class="season-head">${pct != null ? `<span class="pct lvl-${seasonLevel(pct)}">${pct}%</span> of normal snowpack for this date` : 'Too early in the season to compare with normal'}</p>
    ${snowChart}
    <h3 class="section">By region</h3>
    <ul class="regions">${regionRows}</ul>
    <div class="season-title"><h3 class="section">Temperature, ski country <span class="section-note">${list.length} stations</span></h3>${tempViewPick()}</div>
    ${tempBlock}
    ${soon.length ? `<h3 class="section">Opening next</h3><ul class="report">${soon.map((r) => `<li><span>${esc(r.name)}</span><b>${esc(monthDay(r.status.date))}</b></li>`).join('')}</ul>` : ''}
    <h3 class="section">Most snow, next 3 days</h3>
    <ul class="report">${best.map(({ r, v }) => `<li><span>${esc(r.name)}</span><b>${inches(v)}</b></li>`).join('')}</ul>
    <h3 class="section">About the data</h3><ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}<li>Open status, lifts and runs: the resorts' own reports and Colorado Ski Country USA.</li></ul>`;
}
const dateOfSeason = (d) => {
  const [y, m] = state.data.today.split('-').map(Number);
  const start = Date.parse(`${m >= 10 ? y : y - 1}-10-01T12:00:00Z`);
  return new Date(start + d * 864e5).toISOString().slice(0, 10);
};

// UV index levels (the standard scale) and their colors (in CSS).
const uvLevel = (v) => (v <= 2 ? 'low' : v <= 5 ? 'mod' : v <= 7 ? 'high' : v <= 10 ? 'vhigh' : 'ext');
const UV_WORDS = { low: 'low', mod: 'moderate', high: 'high', vhigh: 'very high', ext: 'extreme' };

// ---------- temperature units ----------
// Data is °F; shown in the chosen unit. diff: a difference of degrees (no 32° offset).
const toUnit = (f, diff = false) => (state.unit === 'C' ? (diff ? f * 5 / 9 : (f - 32) * 5 / 9) : f);
const deg = (f) => (f == null ? '–' : `${Math.round(toUnit(f))}°`);
const unitLabel = () => `°${state.unit}`;

// ---------- temperature chart ----------
// This season's daily temperature at the resort's snow station (mean of the day's high and low, °F)
// against the normal range for each date (public/temps/, from 20+ past winters; scripts/temps.mjs),
// plus the coming week's forecast.
const tempNormals = new Map();
function loadTemps(triplet) {
  if (!tempNormals.has(triplet)) {
    tempNormals.set(triplet, fetch(`temps/${triplet.split(':')[0]}.json`).then((res) => (res.ok ? res.json() : null)).catch(() => null)
      .then((d) => { tempNormals.set(triplet, d); return d; }));
  }
  return tempNormals.get(triplet);
}
function tempSection(r, notes) {
  const st = station(r);
  if (!st?.temps?.length) return '';
  const n = tempNormals.get(r.station);
  if (!tempNormals.has(r.station)) Promise.resolve(loadTemps(r.station)).then(() => { if (state.selected === r.id) render(); });
  if (n === null) return ''; // (no normals for this station: nothing to compare with)
  if (!n || n instanceof Promise) return '<h3 class="section">Temperature</h3><p class="muted small">Loading…</p>';
  const median = (d) => n.days[Math.min(n.days.length - 1, Math.max(0, d))]?.[2];
  // How the last week compares with normal.
  const week = st.temps.slice(-7).filter(([d]) => median(d) != null);
  const diff = week.length >= 4 ? Math.round(week.reduce((a, [d, t]) => a + t - median(d), 0) / week.length) : null;
  const head = diff == null ? 'This season so far, against normal'
    : Math.abs(diff) <= 1 ? 'The last week has been <b>about normal</b>'
      : `The last week has been <span class="temp-diff ${diff > 0 ? 'warm' : 'cold'}">${Math.round(Math.abs(toUnit(diff, true)))}${unitLabel()} ${diff > 0 ? 'warmer' : 'colder'}</span> than normal`;
  const ahead = (r.forecast?.days ?? []).filter((d) => d.hi != null && d.lo != null).map((d) => [dayOfSeason(d.date), (d.hi + d.lo) / 2]);
  notes.push(`Temperature: daily mean of the high and low at the ${sourceLink(SNOTEL_SITE(r.station), `${n.name} SNOTEL station`)} (USDA NRCS); normal range from the ${n.seasons} winters ${esc(n.first)} to ${esc(n.last)}. Forecast: the Weather Service’s daily highs and lows, often nearer the base.`);
  return `
    <div class="season-title"><h3 class="section">Temperature</h3>${tempViewPick()}</div>
    <p class="season-head">${head}</p>
    ${tempChart(st.temps, ahead, n.days)}
    <p class="legend-line temp-key"><i class="k-now"></i>This season <i class="k-proj"></i>Next 7 days <i class="k-median"></i>Normal</p>
    <p class="band-key"><span class="t-band-wide">Coldest–warmest 10%</span><span class="t-band-mid">Typical half</span></p>`;
}
// Daily mean temperature against the normal range. Two views: "4 weeks" (the default: the last four
// weeks and the coming week, where the story is, with dates along the bottom) and the whole season.
function tempChart(seasonF, aheadF, daysF) {
  // Everything in the chosen unit from here on.
  const season = seasonF.map(([d, v]) => [d, toUnit(v)]);
  const ahead = aheadF.map(([d, v]) => [d, toUnit(v)]);
  const days = daysF.map((row) => row && row.map((v) => toUnit(v)));
  const freezing = toUnit(32);
  const last = season.at(-1);
  const proj = last && ahead.length ? [last, ...ahead.filter(([d]) => d > last[0])] : [];
  const close = state.tempView === 'close' && last;
  // The stations report whole days, so their latest is usually yesterday: say so, and mark today itself.
  const todayDay = dayOfSeason(state.data.today);
  const lastWord = last ? (last[0] === todayDay ? 'today' : last[0] === todayDay - 1 ? 'yesterday' : monthDay(new Date(Date.parse(`${state.data.today}T12:00:00Z`) - (todayDay - last[0]) * 864e5).toISOString().slice(0, 10))) : '';
  const d0 = close ? Math.max(0, last[0] - 28) : 0;
  const d1 = close ? Math.min(SEASON_DAYS, Math.max(last[0] + 7, proj.at(-1)?.[0] ?? 0)) : SEASON_DAYS;
  const inView = (p) => p[0] >= d0 && p[0] <= d1;
  const shown = season.filter(inView);
  const projShown = proj.filter(inView);
  const W = 320;
  const H = close ? 150 : 160;
  const pad = { l: 28, r: 6, t: 16, b: 18 };
  const step = close ? (state.unit === 'C' ? 5 : 10) : state.unit === 'C' ? 10 : 20;
  const all = [...days.slice(d0, d1 + 1).filter(Boolean).flatMap((p) => [p[0], p[4]]), ...shown.map((p) => p[1]), ...projShown.map((p) => p[1])];
  const lo = Math.floor((Math.min(...all) - 2) / step) * step;
  const hi = Math.ceil((Math.max(...all) + 2) / step) * step;
  const x = (d) => pad.l + ((d - d0) / (d1 - d0 || 1)) * (W - pad.l - pad.r);
  const y = (v) => H - pad.b - ((v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ');
  const band = (a, b, cls) => {
    const pts = days.map((v, d) => (v && d >= d0 && d <= d1 ? [d, v[a], v[b]] : null)).filter(Boolean);
    if (!pts.length) return '';
    return `<path class="${cls}" d="M${pts.map((p) => `${x(p[0]).toFixed(1)} ${y(p[2]).toFixed(1)}`).join(' L')} L${[...pts].reverse().map((p) => `${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' L')} Z"/>`;
  };
  const med = days.map((v, d) => (v && d >= d0 && d <= d1 ? [d, v[2]] : null)).filter(Boolean);
  const grid = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) grid.push(t);
  // Along the bottom: months for the season; for the close-up, a date each week.
  const seasonStart = Date.parse(`${state.data.today.slice(0, 4) - (state.data.today.slice(5) < '10-01' ? 1 : 0)}-10-01T12:00:00Z`);
  const ticks = close
    ? Array.from({ length: 6 }, (_, i) => d0 + i * 7).filter((d) => d <= d1).map((d) => `<text x="${x(d).toFixed(1)}" y="${H - 4}" text-anchor="${x(d) > W - 24 ? 'end' : x(d) < pad.l + 12 ? 'start' : 'middle'}">${monthDay(new Date(seasonStart + d * 864e5).toISOString().slice(0, 10))}</text>`).join('')
    : MONTHS.map((m, i) => `<text x="${x(MONTH_STARTS[i] + 2).toFixed(1)}" y="${H - 4}">${m}</text>`).join('');
  const flip = last && x(last[0]) > W - 80;
  // The "yesterday" label goes on whichever side of the dot the line isn't: above when the days before
  // were colder, below when they were warmer (so it never sits on the line).
  const before = shown.slice(-6, -1);
  const below = last && before.length && before.reduce((t, p) => t + p[1], 0) / before.length > last[1];
  // The coming week, shaded, so the forecast reads as its own part of the chart.
  const fx = x(Math.max(d0, todayDay));
  const future = close && projShown.length > 1 ? `<rect class="future" x="${fx.toFixed(1)}" y="${pad.t}" width="${(W - pad.r - fx).toFixed(1)}" height="${H - pad.t - pad.b}"/>
      <text class="t-axis future-label" x="${((fx + W - pad.r) / 2).toFixed(1)}" y="${pad.t - 4}" text-anchor="middle">next 7 days</text>` : '';
  // The freezing label at whichever end of the chart the line is farther from freezing (the season's
  // right end is June: always clear).
  const farLeft = close && shown.length && Math.abs((shown[0]?.[1] ?? freezing) - freezing) > Math.abs(((projShown.at(-1) ?? last)?.[1] ?? freezing) - freezing);
  return `
    <svg class="chart temp-chart${close ? ' close' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily temperature ${close ? 'the last four weeks and the coming week' : 'this season'} compared with normal">
      ${grid.map((t) => `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="t-axis" x="${pad.l - 4}" y="${(y(t) + 3).toFixed(1)}" text-anchor="end">${t}${t === grid.at(-1) ? unitLabel() : '°'}</text>`).join('')}
      ${future}
      ${freezeLine(y, pad, W, lo, hi, freezing, farLeft)}
      ${band(0, 4, 't-band-wide')}${band(1, 3, 't-band-mid')}
      <path class="median" d="${path(med)}"/>
      <line class="today-line" x1="${x(todayDay).toFixed(1)}" x2="${x(todayDay).toFixed(1)}" y1="${pad.t}" y2="${H - pad.b}"/>
      ${projShown.length > 1 ? `<path class="halo" d="${path(projShown)}"/><path class="proj" d="${path(projShown)}"/><circle class="proj-dot" cx="${x(projShown.at(-1)[0]).toFixed(1)}" cy="${y(projShown.at(-1)[1]).toFixed(1)}" r="2.5"/>` : ''}
      <path class="halo" d="${path(shown)}"/><path class="now" d="${path(shown)}"/>
      ${last ? `<circle class="now-dot" cx="${x(last[0])}" cy="${y(last[1])}" r="3"/>
        <text class="now-label" text-anchor="${flip ? 'end' : 'start'}" x="${(x(last[0]) + (flip ? -7 : 7)).toFixed(1)}" y="${(y(last[1]) + (below ? 14 : -7)).toFixed(1)}">${Math.round(last[1])}${unitLabel()}<tspan class="now-when" dx="4">${lastWord}</tspan></text>` : ''}
      ${ticks}
    </svg>`;
}
const tempViewPick = () => `<span class="temp-view" role="group" aria-label="Temperature chart range">
  <button type="button" data-temp-view="season" aria-pressed="${state.tempView !== 'close'}">Season</button><button type="button" data-temp-view="close" aria-pressed="${state.tempView === 'close'}">4 weeks</button></span>`;
// The freezing line, faintly, when it's in range.
const freezeLine = (y, pad, W, lo, hi, t, left = false) => (t > lo && t < hi ? `<line class="freeze" x1="${pad.l}" x2="${W - pad.r}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="t-axis freeze-label" x="${left ? pad.l + 2 : W - pad.r - 2}" y="${(y(t) - 3).toFixed(1)}" text-anchor="${left ? 'start' : 'end'}">freezing</text>` : '');

// Past seasons, one small file per snow station, loaded the first time someone picks one.
const seasonHistory = new Map();
async function loadHistory(triplet) {
  if (seasonHistory.has(triplet)) return seasonHistory.get(triplet);
  const req = fetch(`history/${triplet.split(':')[0]}.json`).then((res) => (res.ok ? res.json() : null)).catch(() => null);
  seasonHistory.set(triplet, req);
  return req;
}

// Color bands from the saved winters: for each day of the season, the 10th/25th/50th/75th/90th
// percentile and the snowiest year's value. Cached per station.
const bandCache = new Map();
function bandsFor(triplet, hist) {
  if (bandCache.has(triplet)) return bandCache.get(triplet);
  const daily = Array.from({ length: SEASON_DAYS + 1 }, () => []);
  for (const { points } of hist.seasons) {
    for (let i = 0; i + 1 < points.length; i++) {
      const [d0, v0] = points[i];
      const [d1, v1] = points[i + 1];
      for (let d = d0; d < d1 && d <= SEASON_DAYS; d++) daily[d].push(v0 + ((v1 - v0) * (d - d0)) / (d1 - d0 || 1));
    }
  }
  const q = (arr, p) => {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const i = (sorted.length - 1) * p;
    return sorted[Math.floor(i)] + (sorted[Math.ceil(i)] - sorted[Math.floor(i)]) * (i % 1);
  };
  const days = [];
  for (let d = 0; d <= SEASON_DAYS; d += 3) days.push(d);
  const curve = (p) => days.map((d) => [d, q(daily[d], p)]);
  const bands = {
    p10: curve(0.1), p25: curve(0.25), p75: curve(0.75), p90: curve(0.9), max: curve(1),
    years: hist.seasons.length, first: hist.seasons.at(-1)?.season, last: hist.seasons[0]?.season,
  };
  bandCache.set(triplet, bands);
  return bands;
}

// "2025-26", "2024-25", … back to 2005-06 (where the saved history starts).
function pastSeasons() {
  const [y, m] = state.data.today.split('-').map(Number);
  const start = m >= 10 ? y : y - 1;
  const out = [];
  for (let s = start - 1; s >= 2005; s--) out.push(`${s}-${String(s + 1).slice(2)}`);
  return out;
}

const SNOTEL_SITE = (triplet) => `https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${triplet.split(':')[0]}`;
const sourceLink = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;

// Several stations' past winters averaged: each season they all have, day by day. Cached.
const mergedHistory = new Map();
function mergeHistory(key, hists) {
  if (mergedHistory.has(key)) return mergedHistory.get(key);
  const seasons = hists[0].seasons.map(({ season }) => {
    const all = hists.map((h) => h.seasons.find((x) => x.season === season));
    if (all.some((x) => !x)) return null;
    const points = averageLines(all.map((x) => x.points));
    const top = points.reduce((b, p) => (!b || p[1] > b[1] ? p : b), null);
    return top && { season, points, peak: { swe: Math.round(top[1] * 10) / 10, date: addDays(`${season.slice(0, 4)}-10-01`, top[0]) } };
  }).filter(Boolean);
  const out = { seasons };
  mergedHistory.set(key, out);
  return out;
}
// A season's value on a day of the season, between its (every-few-days) points.
function valueOn(points, day) {
  for (let i = 0; i + 1 < points.length; i++) {
    const [d0, v0] = points[i];
    const [d1, v1] = points[i + 1];
    if (day >= d0 && day <= d1) return v0 + ((v1 - v0) * (day - d0)) / (d1 - d0 || 1);
  }
  return null;
}

function seasonSection(r, notes) {
  const st = station(r);
  if (!st && !r.avgSnow) return '';
  const pick = state.pastSeason;
  let past = null;
  let head;
  // Past winters (for the color bands and the season picker) load in the background.
  // (Several stations: each one's past winters, averaged season by season.)
  const keys = r.stations?.length > 1 ? r.stations : [r.station];
  const hs = st ? keys.map((t) => seasonHistory.get(t)) : [];
  if (st && hs.some((h) => h === undefined)) {
    Promise.all(keys.map(loadHistory)).then((loaded) => {
      keys.forEach((t, i) => seasonHistory.set(t, loaded[i]));
      if (state.selected === r.id) render();
    });
  }
  const ready = st && hs.every((h) => h !== undefined && !(h instanceof Promise)) ? hs.filter(Boolean) : null;
  const data = !ready?.length ? null : ready.length === 1 ? ready[0] : mergeHistory(keys.join('+'), ready);
  const bands = data ? bandsFor(keys.join('+'), data) : null;
  if (st && pick) {
    past = data?.seasons.find((x) => x.season === pick) ?? null;
    if (!data) head = 'Loading past seasons…';
    else if (!past) head = `No record from ${esc(pick)} at this station.`;
    else {
      // This season first (it's still the point), then the past one: where it stood on this date, and its peak.
      const today = st.season.at(-1);
      const then = today ? valueOn(past.points, today[0]) : null;
      const ofNormal = st.peak ? Math.round((past.peak.swe / st.peak.swe) * 100) : null;
      head = `${st.pct != null ? `This season <span class="pct lvl-${seasonLevel(st.pct)}">${st.pct}%</span> of normal` : 'This season'}${today ? ` · ${water(today[1])} of snow water` : ''}`
        + `<br><span class="past-head"><i class="k-past"></i>${esc(pick)}: ${then != null ? `${water(then)} on this date, ` : ''}peaked at ${water(past.peak.swe)} on ${monthDay(past.peak.date)}`
        + `${ofNormal != null ? ` (${ofNormal}% of a normal peak)` : ''}</span>`;
    }
  } else if (st) {
    head = st.pct != null
      ? `<span class="pct lvl-${seasonLevel(st.pct)}">${st.pct}%</span> of normal snowpack for this date`
      : 'Too early in the season to compare with normal';
  }
  if (st) {
    const where = st.stations
      ? `the average of ${st.stations.length} nearby SNOTEL stations, ${st.stations.map((x) => sourceLink(SNOTEL_SITE(x.id), x.name)).join(' and ')}`
      : `the ${sourceLink(SNOTEL_SITE(r.station), `${st.name} SNOTEL station`)}`;
    notes.push(`Snowpack: snow water at ${where} (USDA NRCS Snow Survey). Normal is the 1991–2020 median${bands ? `; color bands show how the ${bands.years} winters from ${esc(bands.first)} to ${esc(bands.last)} ranged` : ''}.`);
  }
  const fact = (label, value) => `<li><span>${label}</span><b>${value}</b></li>`;
  const facts = [];
  const nat = naturalDepth(r);
  if (nat?.from === 'station') {
    const at = nat.st.stations ? `${nat.st.stations.length} nearby snow stations` : `${esc(nat.st.name)} snow station`;
    facts.push(fact('Natural snow on the ground', `${depth(nat.v)} <small class="muted">at ${at}, ${esc(weekday(nat.st.latest.date, dayIn()) === 'Today' ? 'today' : monthDay(nat.st.latest.date))}</small>`));
    notes.push(`Natural snow on the ground: measured at ${nat.st.stations ? `${nat.st.stations.map((x) => sourceLink(SNOTEL_SITE(x.id), x.name)).join(' and ')} (averaged), their daily readings` : `${sourceLink(SNOTEL_SITE(r.station), `the ${nat.st.name} SNOTEL station`)}, its daily reading`}; the resort’s own slopes can differ with elevation and wind.`);
  } else if (nat) {
    facts.push(fact('Natural snow on the ground', `about ${depth(nat.v)} <small class="muted">(est.)</small>`));
    notes.push(`Natural snow on the ground: ${sourceLink('https://www.nohrsc.noaa.gov/nsa/', 'NOAA NOHRSC')} SNODAS snow model, updated daily${r.noaa.water != null ? ` (${water(r.noaa.water)} of water here)` : ''}; no snow station near enough to measure it.`);
  }
  if (r.avgSnow) {
    facts.push(fact('Typical season', `about ${depth(r.avgSnow)} of snow`));
    notes.push(`Typical season: ${sourceLink('https://www.zrankings.com/articles/best-snow-in-colorado', 'ZRankings')} (patrol and avalanche-center records).`);
  }
  const options = ['<option value="">This season</option>', ...pastSeasons().map((v) => `<option value="${v}"${v === pick ? ' selected' : ''}>${v}</option>`)].join('');
  return `
    <div class="season-title">
      <h3 class="section">Season</h3>
      ${st ? `<label class="season-pick"><span class="sr">Show season</span><select data-season>${options}</select></label>` : ''}
    </div>
    ${st ? `<p class="season-head">${head}</p>
      ${seasonChart(st, r.forecast?.waterAhead, past, bands)}
      <p class="legend-line"><i class="k-now"></i>This season <i class="k-proj"></i>Next 2 weeks${past ? ` <i class="k-past"></i>${esc(pick)}` : ''}${bands ? ' <i class="k-median"></i>Normal' : ' <i class="k-normal"></i>Normal'}</p>
      ${bands ? `<p class="band-key"><span class="b-high">Snowiest 10%</span><span class="b-above">Above</span><span class="b-normal">Typical</span><span class="b-below">Below</span><span class="b-low">Driest 10%</span></p>` : ''}
` : ''}
    ${facts.length ? `<ul class="report">${facts.join('')}</ul>` : ''}`;
}

// Installing Powdar as an app (it then opens full screen, without the browser's address bar): the
// browser says when it's possible, and the ⓘ card offers it (instead of the browser's own banner).
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#install-btn').hidden = false;
});
addEventListener('appinstalled', () => { installPrompt = null; $('#install-btn').hidden = true; });
// iPhone and iPad (iPadOS says it's a Mac, but has a touch screen): no install prompt, so the ⓘ card
// says how, until Powdar is opened from the home screen.
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
$('#ios-install').hidden = !isIOS || installed;

function renderMap() {
  if (!state.map) return;
  // Every resort, always: "Open now" filters the list and only dims closed resorts on the map.
  $('#map').classList.toggle('filtering', filtering());
  const items = ordered(true).map(({ r, v }) => {
    const selected = r.id === state.selected;
    const fav = state.favs.has(r.id);
    const open = r.status.state === 'open';
    return {
      r, text: v.text, label: v.long ?? v.text, level: v.level, selected, match: matches(r),
      // Every number this resort shows in any view: labels are laid out for the widest of all of them,
      // so they never move from one view to another.
      texts: availableMetrics().map((m) => valueFor(r, m).text),
      open: open && !['dates', 'season'].includes(METRICS[state.metric].kind),
      important: selected || fav || open,
      // Who keeps a full label when space runs out: filter matches, then favorites, then open resorts.
      // (Open status only: filters and favorites fade or star resorts but never move labels.)
      prio: isOpenish(r) ? 1 : 0,
      rank: [selected, fav, open, v.sort],
    };
  });
  // Most important first (selected, pinned, open), so they win the space on a crowded map.
  items.sort((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1] || b.rank[2] - a.rank[2] || b.rank[3] - a.rank[3]);
  state.map.update(items);
}

let lastSelected = null;
const routeFor = () => `#${state.code.toLowerCase()}${state.selected ? `/${state.selected === OVERVIEW ? stateSlug() : state.selected}` : ''}`;
function syncRoute() {
  if (location.hash !== routeFor()) history.replaceState(history.state, '', routeFor());
}
function render() {
  if (!state.data) return;
  syncRibbon();
  if (west && !$('#west').hidden) west.setAreas(westValues());
  const inWest = !$('#west').hidden;
  $('#state-btn').textContent = inWest ? `‹ ${stateName()}` : `${stateName()} ▾`;
  $('#state-btn').setAttribute('aria-expanded', String(inWest));
  $('#state-btn').setAttribute('aria-label', inWest ? `Back to ${stateName()}` : `${stateName()}. Change area`);
  document.querySelectorAll('[data-metric]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.metric === state.metric)));
  syncFilters();
  $('#snow-btn').setAttribute('aria-pressed', String(state.layer !== 'none'));
  for (const b of document.querySelectorAll('[data-layer]')) b.setAttribute('aria-checked', String(b.dataset.layer === state.layer));
  // Hidden but still taking its space, so changing the overlay never shifts the map.
  $('#legend').classList.toggle('off', state.layer === 'none');
  $('#map').dataset.layer = state.layer; // (the light map dims a little under white snow)
  $('#map').dataset.snowStyle = state.snowStyle;
  // (The area's stormy-pattern note rides along with every layer's key: always on the map, never cut off.)
  $('#legend').innerHTML = legendHtml(state.layer);
  $('#legend').classList.remove('pending');
  $('#updated').textContent = `Updated ${timeAgo(state.data.generated)}`;

  const overview = state.selected === OVERVIEW;
  const r = overview ? null : state.data.resorts.find((x) => x.id === state.selected);
  if (state.selected && !overview && !r) state.selected = null; // (a shared link to a resort that's gone)
  const open = Boolean(r) || overview;
  // A forecast day opened in one resort's page closes when you go elsewhere.
  if (state.selected !== lastSelected) state.openDay = state.openHour = null;
  lastSelected = state.selected;
  syncRoute();
  $('#list').hidden = open;
  $('#detail').hidden = !open;
  $('.foot').hidden = open; // a resort's own sources sit at the bottom of its details
  $('#foot').innerHTML = footText();
  grabEl.classList.toggle('has-detail', open);
  if (!open) $('#grab-detail').innerHTML = '';
  if (west && !$('#west').hidden) {
    // (The West showing: the sheet is about every area, not this one.)
    $('#list').hidden = false;
    $('#detail').hidden = true;
    renderWestSheet();
    $('#stormy').hidden = true;
    $('.foot').hidden = true; // (the sources are each area's: see footText)
  } else {
    if (overview) renderOverview();
    else if (r) { renderDetail(r); showHour(); }
    else renderList();
    renderHeadline();
  }
  renderMap();
}

// ---------- bottom sheet ----------
// Three heights on phones: a peek (header only), half, and full. On wide screens it's a side panel.

const sheetEl = $('#sheet');
const grabEl = $('#grab');
// The list header's height decides how much the collapsed sheet shows. It can change after the first
// layout (data arriving, fonts loading, the headline wrapping): re-measure then, so the sheet never
// rides up over the snow key or the map's lowest resorts.
new ResizeObserver(() => {
  if (grabEl.classList.contains('has-detail')) return;
  const before = peekHeight;
  peekHeight = 0;
  if (!before || sheetSizes().visible.peek === before) return;
  setSheet(state.sheet, false);
  state.map?.refit();
  if (!$('#west').hidden) west?.refit();
}).observe(grabEl);
let sheetY = 0;

let peekHeight = 0;
// env(safe-area-inset-bottom) in pixels (0 on phones without a gesture bar, and on laptops).
const safeProbe = Object.assign(document.createElement('div'), { style: 'position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none' });
document.body.append(safeProbe);
const safeBottom = () => safeProbe.offsetHeight;
function sheetSizes() {
  const h = sheetEl.offsetHeight;
  // The collapsed sheet's height comes from the list header, so opening a resort (whose header is
  // a little different) never shifts the map.
  // Plus the phone's gesture bar, which Chrome now draws the page underneath.
  if (!grabEl.classList.contains('has-detail') || !peekHeight) peekHeight = grabEl.offsetHeight + 12 + safeBottom();
  const peek = peekHeight;
  return { h, visible: { peek, half: Math.round(window.innerHeight * 0.5), full: h } };
}

// Pixels of map covered by the top bar and the list, so the map fits every resort in what's left:
// above the collapsed sheet on phones, beside the side panel (if open) on wide screens.
// The key's room: the tallest it has been on this phone, for any layer (the radar's, with its play
// button, is taller; on a narrow phone a key wraps onto a second line). Kept on the device, and
// grown (the map laid out again) the moment a key needs more, so no key ever covers a label.
let legendHeight = Number(localStorage.getItem('cs:legendH')) || 0;
new ResizeObserver(() => {
  const h = $('#legend').offsetHeight;
  if (h <= legendHeight || $('#legend').classList.contains('pending')) return;
  legendHeight = h;
  localStorage.setItem('cs:legendH', String(h));
  state.map?.refit();
}).observe($('#legend'));
function coveredPadding() {
  const top = $('.ribbon').getBoundingClientRect().bottom; // (not .top: a toast there would shift the map)
  // The snow-cover key sits along the bottom of the map: keep resorts and labels clear of it.
  // Its space is kept whether or not it's showing (snow cover off, sheet pulled up), so the map never
  // shifts when it comes and goes.
  legendHeight = Math.max(legendHeight, $('#legend').classList.contains('pending') ? 0 : $('#legend').offsetHeight);
  const legend = legendHeight + 12;
  if (WIDE.matches) return { top, left: state.panelOpen ? sheetEl.offsetWidth + 24 : 0, right: 0, bottom: legend };
  return { top, left: 0, right: 0, bottom: sheetSizes().visible.peek + legend };
}

function setSheetY(y, animate) {
  sheetY = y;
  sheetEl.classList.toggle('dragging', !animate);
  sheetEl.style.transform = WIDE.matches ? '' : `translateY(${y}px)`;
  const visible = WIDE.matches ? 0 : sheetEl.offsetHeight - y;
  document.documentElement.style.setProperty('--sheet-visible', `${visible}px`);
  // The part of the sheet below the screen edge: the list gets that much extra room at the end,
  // so the last resorts can always be scrolled into view, whatever the sheet's height.
  document.documentElement.style.setProperty('--sheet-hidden', `${WIDE.matches ? 0 : Math.max(0, y)}px`);
}

function setSheet(name, animate = true) {
  state.sheet = name;
  sheetEl.dataset.state = name;
  // With the sheet all the way up there's no map to caption: tuck the key and ⓘ away.
  document.body.classList.toggle('sheet-full', name === 'full' && !WIDE.matches);
  // The snow key only while the sheet is down: pulled up, it would ride over the labels.
  document.body.classList.toggle('sheet-up', name !== 'peek' && !WIDE.matches);
  if (WIDE.matches) return setSheetY(0, false);
  const { h, visible } = sheetSizes();
  setSheetY(h - visible[name], animate);
}

let drag = null;
let draggedAt = 0; // (a drag that began on a button isn't a tap on it)
grabEl.addEventListener('click', (e) => { if (Date.now() - draggedAt < 300) { e.stopPropagation(); e.preventDefault(); } }, true);
grabEl.addEventListener('pointerdown', (e) => {
  if (WIDE.matches) return;
  // (On a button: a tap is the button's, a drag still moves the sheet.)
  const onButton = Boolean(e.target.closest('input, label, button, a'));
  drag = { y: e.clientY, t: performance.now(), start: sheetY, moved: false, onButton };
  if (!onButton) grabEl.setPointerCapture(e.pointerId);
});
grabEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dy = e.clientY - drag.y;
  if (Math.abs(dy) > 6 && !drag.moved) { drag.moved = true; if (drag.onButton) grabEl.setPointerCapture(e.pointerId); }
  if (!drag.moved) return;
  const { h, visible } = sheetSizes();
  setSheetY(Math.min(h - visible.peek, Math.max(0, drag.start + dy)), false);
});
grabEl.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  // Let go of the finger explicitly so the next tap goes wherever it lands.
  if (grabEl.hasPointerCapture?.(e.pointerId)) grabEl.releasePointerCapture(e.pointerId);
  if (!d.moved) return d.onButton ? undefined : setSheet(state.sheet === 'peek' ? 'half' : 'peek');
  if (d.onButton) draggedAt = Date.now();
  snapSheet((e.clientY - d.y) / (performance.now() - d.t)); // px per ms, + is down
});
// Let go of a sheet drag: settle on the nearest height (peek, half, full), or one step on in the
// direction of a quick flick.
function snapSheet(velocity) {
  const { h, visible } = sheetSizes();
  const shown = h - sheetY;
  const names = ['peek', 'half', 'full'];
  let i = names.reduce((best, n, k) => (Math.abs(visible[n] - shown) < Math.abs(visible[names[best]] - shown) ? k : best), 0);
  if (velocity < -0.5) i = Math.min(2, names.indexOf(state.sheet) + 1);
  if (velocity > 0.5) i = Math.max(0, names.indexOf(state.sheet) - 1);
  setSheet(names[i]);
}

// The hourly charts: tap or drag across to read an hour (arrow keys too).
$('#detail').addEventListener('pointerdown', pickHour);
$('#detail').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) pickHour(e); });
$('#detail').addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
  if (!step || !e.target.closest('[data-hours]')) return;
  e.preventDefault();
  e.stopPropagation();
  state.openHour = Math.max(0, Math.min(23, Number(e.target.getAttribute('aria-valuenow')) + step));
  showHour();
});

// Swipes on the sheet's content (phones):
//  - up while the sheet isn't full: pulls the sheet up first (then the content scrolls as usual);
//  - down while the content is at its top: pulls the sheet down instead of bouncing;
//  - left/right: next/previous resort when one is open, else the next/previous map view.
const bodyEl = $('#sheet-body');
let swipe = null;
const sideTarget = () => (state.selected ? $('#detail') : $('#list'));
bodyEl.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1) { swipe = null; return; }
  const t = e.touches[0];
  const now = performance.now();
  swipe = { x: t.clientX, y: t.clientY, start: sheetY, mode: null, lastY: t.clientY, lastT: now, vy: 0 };
}, { passive: true });
bodyEl.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x;
  const dy = t.clientY - swipe.y;
  if (!swipe.mode) {
    if (Math.hypot(dx, dy) < 7) return;
    // (Sideways swipes on things that scroll sideways themselves, like the cams strip, are theirs.)
    if (reorder || press) { swipe = null; return; } // reordering (or about to), not a swipe
    if (Math.abs(dx) > Math.abs(dy) * 1.4 && e.target.closest('.cams')) swipe.mode = 'scroll';
    else if (Math.abs(dx) > Math.abs(dy) * 1.4 && !e.target.closest('select, input, .chart, .hr-chart, .hr-read')) swipe.mode = 'side';
    else if (!WIDE.matches && ((dy > 0 && bodyEl.scrollTop <= 0) || (dy < 0 && state.sheet !== 'full'))) swipe.mode = 'sheet';
    else swipe.mode = 'scroll';
  }
  // Scrolling back up hits the top mid-swipe: from there the same swipe pulls the sheet down.
  if (swipe.mode === 'scroll' && !WIDE.matches && t.clientY > swipe.lastY && bodyEl.scrollTop <= 0) {
    Object.assign(swipe, { mode: 'sheet', y: t.clientY, start: sheetY });
  }
  if (swipe.mode === 'scroll') { swipe.lastY = t.clientY; swipe.lastT = performance.now(); return; }
  if (e.cancelable) e.preventDefault();
  if (swipe.mode === 'sheet') {
    const { h, visible } = sheetSizes();
    setSheetY(Math.min(h - visible.peek, Math.max(0, swipe.start + (t.clientY - swipe.y))), false);
    const now = performance.now();
    swipe.vy = (t.clientY - swipe.lastY) / Math.max(1, now - swipe.lastT);
    swipe.lastY = t.clientY;
    swipe.lastT = now;
  } else {
    // A hint of the content following the finger.
    sideTarget().style.transform = `translateX(${Math.max(-60, Math.min(60, dx * 0.35))}px)`;
  }
}, { passive: false });
const endSwipe = (e, cancelled) => {
  const s = swipe;
  swipe = null;
  if (!s) return;
  if (s.mode === 'sheet') return cancelled ? setSheet(state.sheet) : snapSheet(s.vy);
  if (s.mode !== 'side') return;
  const el = sideTarget();
  el.style.transform = '';
  const dx = (e.changedTouches?.[0]?.clientX ?? s.x) - s.x;
  if (!cancelled && Math.abs(dx) > 70) sideSwipe(dx < 0 ? 1 : -1);
};
bodyEl.addEventListener('touchend', (e) => endSwipe(e, false));
bodyEl.addEventListener('touchcancel', (e) => endSwipe(e, true));

// dir: +1 next, -1 previous (wraps around).
function sideSwipe(dir) {
  if (state.selected === OVERVIEW) return;
  if (state.selected) {
    const ids = ordered().map((o) => o.r.id);
    const i = ids.indexOf(state.selected);
    if (i < 0 || ids.length < 2) return;
    state.selected = ids[(i + dir + ids.length) % ids.length];
    render();
    bodyEl.scrollTop = 0;
    slideIn($('#detail'), dir);
    $('#grab-detail').firstElementChild && slideIn($('#grab-detail'), dir);
  } else {
    const views = availableMetrics();
    state.metric = views[(views.indexOf(state.metric) + dir + views.length) % views.length];
    write(STORE.metric, state.metric);
    render();
    slideIn($('#list'), dir);
  }
}
// New content slides in from the side it came from.
function slideIn(el, dir) {
  el.classList.remove('slide-next', 'slide-prev');
  void el.offsetWidth; // restart the animation
  el.classList.add(dir > 0 ? 'slide-next' : 'slide-prev');
}
grabEl.addEventListener('pointercancel', (e) => {
  if (grabEl.hasPointerCapture?.(e.pointerId)) grabEl.releasePointerCapture(e.pointerId);
  drag = null;
  setSheet(state.sheet);
});

// ---------- reordering ("Mine") ----------
// Press and hold a row (about a third of a second, without moving) and it lifts: drag it and the
// others slide aside, the list scrolls near its edges, and letting go saves the new order. A quick
// swipe still scrolls; a tap still opens the resort.
let reorder = null;
let press = null;
let reorderedAt = 0;
function startReorder(row, y, pointerId) {
  const rows = [...$('#list').querySelectorAll('.rrow')];
  const rects = rows.map((x) => x.getBoundingClientRect());
  const from = rows.indexOf(row);
  reorder = { rows, rects, row, from, to: from, y0: y, scroll0: bodyEl.scrollTop, h: rects[from].height };
  try { row.setPointerCapture(pointerId); } catch { /* (the finger already lifted) */ }
  row.classList.add('dragging');
  document.body.classList.add('reordering');
  navigator.vibrate?.(12);
}
$('#list').addEventListener('pointerdown', (e) => {
  if (state.sort !== 'mine' || reorder) return;
  const row = e.target.closest('.rrow');
  if (!row) return;
  const p = { x: e.clientX, y: e.clientY };
  p.timer = setTimeout(() => { if (press === p) { press = null; startReorder(row, p.y, e.pointerId); } }, 350);
  press = p;
});
const cancelPress = () => { if (press) { clearTimeout(press.timer); press = null; } };
$('#list').addEventListener('pointermove', (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress(); });
$('#list').addEventListener('pointerup', cancelPress);
$('#list').addEventListener('pointercancel', cancelPress);
$('#list').addEventListener('contextmenu', (e) => { if (state.sort === 'mine') e.preventDefault(); });
// While a row is lifted, the finger moves it, not the page.
document.addEventListener('touchmove', (e) => { if (reorder) e.preventDefault(); }, { passive: false });
function reorderMove(clientY) {
  const o = reorder;
  const dy = clientY - o.y0 + (bodyEl.scrollTop - o.scroll0);
  o.row.style.transform = `translateY(${dy}px)`;
  const mid = o.rects[o.from].top + o.h / 2 + dy;
  let to = o.from;
  o.rects.forEach((r, i) => {
    if (i < o.from && mid < r.top + r.height / 2) to = Math.min(to, i);
    if (i > o.from && mid > r.top + r.height / 2) to = Math.max(to, i);
  });
  o.to = to;
  o.rows.forEach((x, i) => {
    if (x === o.row) return;
    const shift = i > o.from && i <= to ? -o.h : i < o.from && i >= to ? o.h : 0;
    x.style.transform = shift ? `translateY(${shift}px)` : '';
  });
}
$('#list').addEventListener('pointermove', (e) => {
  if (!reorder) return;
  reorder.lastY = e.clientY;
  reorderMove(e.clientY);
  // Near the panel's top or bottom edge: scroll so the drag can go further.
  const b = bodyEl.getBoundingClientRect();
  const edge = e.clientY < b.top + 50 ? -1 : e.clientY > Math.min(b.bottom, innerHeight) - 50 ? 1 : 0;
  clearInterval(reorder.timer);
  if (edge) reorder.timer = setInterval(() => { bodyEl.scrollTop += edge * 8; reorderMove(reorder.lastY); }, 16);
});
const endReorder = () => {
  const o = reorder;
  if (!o) return;
  reorder = null;
  reorderedAt = Date.now(); // (the click that ends the press isn't a tap on the row)
  clearInterval(o.timer);
  document.body.classList.remove('reordering');
  const ids = o.rows.map((x) => x.dataset.open);
  const [moved] = ids.splice(o.from, 1);
  ids.splice(o.to, 0, moved);
  // Keep any resorts the list didn't show (filters) in their places after the visible ones.
  state.order = [...ids, ...state.order.filter((id) => !ids.includes(id))];
  write(STORE.order, state.order);
  renderList();
};
$('#list').addEventListener('pointerup', endReorder);
$('#list').addEventListener('pointercancel', endReorder);

// ---------- actions ----------

// Opening a resort (or the overview) from the list adds a step to the browser's history, so the
// phone's back gesture returns to the list instead of leaving the site.
function select(id) {
  if (id) closeWest();
  if (!id && state.selected && history.state?.page) return history.back(); // (popstate does the rest)
  if (id && !state.selected) history.pushState({ page: true }, '', `#${state.code.toLowerCase()}/${id}`);
  state.selected = id;
  if (id && WIDE.matches && !state.panelOpen) setPanel(true);
  render();
  $('#sheet-body').scrollTop = 0;
  if (id && (state.sheet === 'peek' || state.sheet === 'full')) setSheet('half');
}

// Wide screens: show or hide the resort list; the map refits to the space it gets.
function setPanel(open) {
  state.panelOpen = open;
  write(STORE.panel, open);
  document.body.classList.toggle('panel-hidden', !open);
  $('#panel-open').hidden = open || !WIDE.matches;
  state.map?.refit();
  if (!$('#west').hidden) west?.refit();
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2500);
}

function showNotice(text) {
  $('#notice').hidden = !text;
  $('#notice').textContent = text ?? '';
}

// Towns for orientation on the Colorado map, most important first (ski towns and the ones people
// drive through to get there). `true`: always shown (the
// resort labels make room for it); the rest show where there's space.
const CO_TOWNS = [
  ['Denver', 39.7392, -104.9903, true], ['Colorado Springs', 38.8339, -104.8214, true], ['Fort Collins', 40.5853, -105.0844, true],
  ['Durango', 37.2753, -107.8801, true], ['Grand Junction', 39.0639, -108.5506],
  // The resorts' own towns: only with the resort labels off (with them on, they'd repeat the labels).
  // Ahead of the smaller towns: they win the room near the resorts.
  ['Steamboat Springs', 40.485, -106.8317, false, true], ['Aspen', 39.1911, -106.8175, false, true], ['Vail', 39.6403, -106.3742, false, true],
  ['Breckenridge', 39.4817, -106.0384, false, true], ['Telluride', 37.9375, -107.8123, false, true], ['Crested Butte', 38.8697, -106.9878, false, true],
  ['Winter Park', 39.8917, -105.7631, false, true], ['Granby', 40.0861, -105.9395, false, true],
  ['Boulder', 40.015, -105.2705], ['Pueblo', 38.2544, -104.6091], ['Glenwood Springs', 39.5505, -107.3248], ['Gunnison', 38.5458, -106.9253],
  ['Montrose', 38.4783, -107.8762], ['Alamosa', 37.4695, -105.87], ['Salida', 38.5347, -105.9989],
  ['Leadville', 39.2508, -106.2925], ['Pagosa Springs', 37.2694, -107.0098], ['Eagle', 39.6553, -106.8287], ['Craig', 40.5153, -107.5464],
  ['Frisco', 39.5744, -106.0975], ['Silverthorne', 39.6297, -106.0717], ['Buena Vista', 38.8422, -106.1312], ['Estes Park', 40.3772, -105.5217],
  ['Kremmling', 40.0589, -106.3889], ['Rifle', 39.5347, -107.7831], ['Carbondale', 39.4022, -107.2112], ['Ouray', 38.0228, -107.6714],
  ['Idaho Springs', 39.7425, -105.5136], ['Avon', 39.6314, -106.5222], ['Fairplay', 39.2247, -105.9967], ['Meeker', 40.0375, -107.9131],
  ['Delta', 38.7422, -108.069], ['Cortez', 37.3489, -108.5859], ['Walden', 40.7317, -106.2836], ['Trinidad', 37.1695, -104.5005],
  ['Cañon City', 38.441, -105.2425], ['Lake City', 38.03, -107.3156], ['Georgetown', 39.7061, -105.6975], ['Basalt', 39.3689, -107.0328],
  ['Hayden', 40.495, -107.257], ['Grand Lake', 40.2522, -105.8231], ['Nederland', 39.9614, -105.5108],
];
// State names, quiet ([name, lat, lon]): each state's middle on the West map; on an area's map, the
// neighbors' names near the shared border (Nevada east of the line through Lake Tahoe). A name shows
// only where there's room (after the towns).
// (Each with a few spots to try, best first: the first one clear of the bubbles, cities and labels.)
const asState = ([name, lat, lon, alts = []]) => [name, lat, lon, false, false, 'state', alts];
const STATE_MIDDLES = [
  ['WASHINGTON', 47.3, -120.4, [[46.7, -118.7], [47.8, -118.3], [46.4, -120.8]]],
  ['OREGON', 43.9, -120.5, [[44.6, -119.6], [43.2, -121.3]]],
  ['CALIFORNIA', 36.4, -119.9, [[35.3, -119.1], [40.4, -122.0], [35.0, -117.0], [36.6, -118.0]]],
  ['NEVADA', 39.0, -116.9, [[40.4, -116.8], [38.0, -116.2], [41.6, -117.6], [41.7, -116.0], [36.7, -116.3], [41.2, -115.3], [37.3, -115.5], [39.9, -117.9], [40.7, -115.4], [38.5, -117.4], [36.2, -116.0]]],
  ['IDAHO', 43.8, -114.9, [[44.7, -115.1], [42.8, -113.6], [45.6, -115.8]]],
  ['MONTANA', 47.0, -109.5, [[46.4, -111.4], [47.6, -107.0]]],
  ['WYOMING', 43.0, -107.5, [[42.3, -108.3], [43.9, -106.3]]],
  ['UTAH', 39.1, -111.6, [[38.6, -110.6], [39.6, -112.6], [37.8, -112.0]]],
  ['COLORADO', 38.6, -104.6, [[39.6, -103.6], [37.7, -104.2], [40.4, -103.6]]],
  ['ARIZONA', 34.3, -111.7, [[35.2, -112.6], [33.0, -111.3], [34.9, -110.1]]],
  ['NEW MEXICO', 34.4, -106.1, [[33.4, -105.6], [35.6, -104.4], [34.0, -108.0], [32.8, -107.4]]],
  ['NEBRASKA', 41.5, -99.8], ['KANSAS', 38.5, -98.4], ['SOUTH DAKOTA', 44.4, -100.2], ['OKLAHOMA', 35.6, -97.5],
].map(asState);
const STATE_NAMES = [
  ...STATE_MIDDLES,
  ['CALIFORNIA', 38.62, -120.32], ['NEVADA', 38.78, -119.74], ['NEVADA', 37.95, -118.35], // (Tahoe, Mammoth)
  ['WYOMING', 41.25, -106.9], ['NEW MEXICO', 36.8, -106.4], ['UTAH', 39.6, -109.35], // (Colorado)
  ['IDAHO', 42.25, -112.0], ['WYOMING', 41.4, -110.7], // (Utah)
].map((x) => (x.length === 3 ? asState(x) : x));
// The West's landmarks: the cities near the resorts first, then the rest of the big ones.
const WEST_PLACES = [
  ['Reno', 39.5296, -119.8138], ['Sacramento', 38.5816, -121.4944], ['Los Angeles', 34.0522, -118.2437], ['Salt Lake City', 40.7608, -111.891],
  ['Denver', 39.7392, -104.9903], ['Las Vegas', 36.1699, -115.1398], ['San Francisco', 37.7749, -122.4194], ['Phoenix', 33.4484, -112.074],
  ['Albuquerque', 35.0844, -106.6504], ['Boise', 43.615, -116.2023], ['Portland', 45.5152, -122.6784], ['Seattle', 47.6062, -122.3321],
  ['San Diego', 32.7157, -117.1611], ['Fresno', 36.7378, -119.7871],
  ...STATE_MIDDLES,
];
// California's areas' towns, as Colorado's: the cities, then the ski towns and the ones on the way.
const TAHOE_TOWNS = [
  ['Reno', 39.5296, -119.8138, true], ['Truckee', 39.328, -120.1833], ['South Lake Tahoe', 38.9332, -119.9844],
  ['Tahoe City', 39.1724, -120.1401], ['Incline Village', 39.2513, -119.9729], ['Carson City', 39.1638, -119.7674],
  ['Kings Beach', 39.2377, -120.0266], ['Markleeville', 38.6946, -119.7802], ['Arnold', 38.2555, -120.3513], ['Pinecrest', 38.1913, -119.9946],
];
const MAMMOTH_TOWNS = [
  ['Mammoth Lakes', 37.6485, -118.9721], ['June Lake', 37.7802, -119.0745], ['Lee Vining', 37.9575, -119.1218], ['Crowley Lake', 37.5694, -118.7398],
];
const SOCAL_TOWNS = [
  ['San Bernardino', 34.1083, -117.2898, true], ['Big Bear Lake', 34.2439, -116.9114], ['Wrightwood', 34.3608, -117.6334],
  ['Running Springs', 34.2078, -117.1092], ['Lake Arrowhead', 34.2483, -117.1892], ['Victorville', 34.5362, -117.2928],
  ['Ontario', 34.0633, -117.6509], ['Claremont', 34.0967, -117.7198],
];
// Utah's towns, as Colorado's: the cities, then the ski towns and the ones on the way.
const UT_TOWNS = [
  ['Salt Lake City', 40.7608, -111.891, true], ['Ogden', 41.223, -111.9738, true], ['Provo', 40.2338, -111.6585, true],
  ['Park City', 40.6461, -111.498], ['Logan', 41.737, -111.8338], ['Heber City', 40.507, -111.4132], ['Cedar City', 37.6775, -113.0619],
  ['St. George', 37.0965, -113.5684], ['Huntsville', 41.2602, -111.7683], ['Eden', 41.3016, -111.8227], ['Kamas', 40.6431, -111.2807],
  ['Moab', 38.5733, -109.5498], ['Vernal', 40.4555, -109.5287], ['Price', 39.5994, -110.8107], ['Richfield', 38.7725, -112.0841],
  ['Beaver', 38.2769, -112.641], ['Panguitch', 37.8228, -112.4358], ['Tooele', 40.5308, -112.2983], ['Brigham City', 41.5102, -112.0155],
];

// Resorts far from the rest, in a small boxed map of their own in the corner (a map inset), so the
// main map can be drawn larger instead of spending most of the screen on the empty miles between.
// Utah: Brian Head and Eagle Point sit ~150 miles south of the Wasatch.
const INSETS = {
  UT: { name: 'Southern Utah', ids: ['brian-head', 'eagle-point'] },
};
const INSET_W = 150;
const INSET_H = 150;
let insetEl = null;
// The inset's box in the top-left corner, under the top bar: Utah's west is empty desert there, so
// the main map keeps its full width (on a small phone that matters) and its labels go around the box.
function insetBox() {
  const p = coveredPadding();
  return { left: p.left + 10, top: p.top + 8 };
}
function placeInset() {
  if (!insetEl) return;
  const b = insetBox();
  insetEl.style.left = `${b.left}px`;
  insetEl.style.top = `${b.top}px`;
}
// Both maps behind one face: every call goes to both, each gets its own resorts.
function joinMaps(main, inset, ids) {
  return new Proxy(main, {
    get(t, k) {
      if (typeof t[k] !== 'function') return t[k];
      if (k === 'update') return (items) => { t.update(items.filter((i) => !ids.has(i.r.id))); inset.update(items.filter((i) => ids.has(i.r.id))); };
      if (k === 'refit') return () => { placeInset(); t.refit(); inset.refit(); };
      if (k === 'destroy') return () => { t.destroy(); inset.destroy(); insetEl?.remove(); insetEl = null; };
      return (...a) => { const r = t[k](...a); inset[k]?.(...a); return r; };
    },
  });
}

function startMap() {
  if (state.map || !state.data) return;
  const inset = INSETS[state.code];
  const insetIds = new Set(inset?.ids ?? []);
  const insetResorts = state.data.resorts.filter((r) => insetIds.has(r.id));
  const useInset = insetResorts.length > 0;
  state.map = createSnowMap($('#map'), {
    resorts: useInset ? state.data.resorts.filter((r) => !insetIds.has(r.id)) : state.data.resorts,
    // Colorado: a little room east of the Front Range resorts (toward Denver), where the I-70
    // corridor's eastern labels stack up.
    extend: state.code === 'CO' ? [39.75, -105.3] : null,
    // (With an inset in the corner, the main map keeps clear of it.)
    getPadding: coveredPadding,
    onSelect: (id) => select(id),
    onOutlook: (season) => { state.outlookSeason = season; render(); },
    // Each radar frame: just update the key's button and time (no full re-render while playing).
    onRadar: (r) => { state.radar = r; syncRadarKey(); },
    onCast: (c) => { state.cast = { ...state.cast, ...c }; if (state.layer === 'snowcast') $('#legend').innerHTML = legendHtml('snowcast'); },
    places: [...({ CO: CO_TOWNS, UT: UT_TOWNS, TAHOE: TAHOE_TOWNS, MAMMOTH: MAMMOTH_TOWNS, SOCAL: SOCAL_TOWNS }[state.code] ?? []), ...STATE_NAMES],
    // The labels and ⓘ buttons in the map's bottom-right corner (style.css: 30 px, 10 px from the right,
    // 10 and 48 px above the collapsed sheet; 12 and 50 on wide screens).
    // (And the inset, where there is one.)
    getObstacles: (size) => {
      const base = WIDE.matches ? 0 : sheetSizes().visible.peek;
      const buttons = (WIDE.matches ? [12, 50] : [10, 48]).map((b) => [size.x - 44, size.y - base - b - 34, size.x - 6, size.y - base - b + 4]);
      if (!useInset) return buttons;
      const b = insetBox();
      return [...buttons, [b.left - 4, b.top - 4, b.left + INSET_W + 4, b.top + INSET_H + 4]];
    },
    // Aspen's four dots nearly touch: Snowmass and Buttermilk (the upper of the pair) to the left,
    // Aspen Mountain to the right, Highlands (the lower one) below. A-Basin, Keystone and Breck stacked
    // to the right in that order, as their dots run north to south (always: it reads easiest), and
    // Copper, west of them, to the left, so it never takes a place in that stack.
    labelSides: { snowmass: 'W', buttermilk: 'W', 'aspen-mountain': 'E', 'aspen-highlands': 'S', 'arapahoe-basin': 'NE', keystone: 'E', breckenridge: 'ES', 'copper-mountain': 'W', loveland: 'NW' },
  });
  if (useInset) {
    insetEl = document.createElement('div');
    insetEl.className = 'map-inset';
    insetEl.style.width = `${INSET_W}px`;
    insetEl.style.height = `${INSET_H}px`;
    insetEl.innerHTML = `<span class="map-inset-name">${esc(inset.name)}</span>`;
    $('#map').append(insetEl);
    placeInset();
    const box = document.createElement('div');
    box.className = 'map-inset-map';
    insetEl.append(box);
    const small = createSnowMap(box, {
      resorts: insetResorts,
      getPadding: () => ({ top: 18, left: 0, right: 0, bottom: 0 }),
      onSelect: (id) => select(id),
      places: (state.code === 'UT' ? UT_TOWNS : []),
    });
    // (Taps in the box are the box's, not the big map's underneath.)
    L.DomEvent.disableClickPropagation(insetEl);
    state.map = joinMaps(state.map, small, insetIds);
  }
  state.map.setMarks(state.marks);
  applyLayer();
  // Major highways (I-70, I-25, US-285…), Colorado only for now.
  if (state.code === 'CO') {
    const map = state.map;
    fetch('roads.json?v=__V__').then((r) => r.json()).then((d) => { if (state.map === map) map.setRoads(d); }).catch(() => {});
  }
}

// Colorado Ski Country's feed, read here as well as at each build (it's small, and open to browsers):
// a report a resort posts after the last build shows as soon as the app opens, however long the build
// takes to come round. Only the snow numbers and base, and only where they're newer than the build's.
const CSC_FEED = 'https://snow.coloradoski.com/view/publicreport-feed';
// ("…06:54:18.757032-07:00": six digits of seconds, which not every browser reads.)
const isoMs = V.isoMs;
async function liveCsc(data) {
  if (!data?.resorts?.some((r) => r.csc && r.report)) return false;
  let feed;
  try {
    const res = await fetch(CSC_FEED, { cache: 'no-store' });
    if (!res.ok) return false;
    feed = await res.json();
  } catch {
    return false;
  }
  const byKey = new Map((feed.open_resorts ?? []).map((e) => [e.resort?.key, e.snow_report]));
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  let changed = false;
  for (const r of data.resorts) {
    const s = r.csc && r.report ? byKey.get(r.csc) : null;
    if (!s?.updated || !(isoMs(s.updated) > (isoMs(r.report.updated) || 0))) continue;
    const { staleSince, ...rest } = r.report;
    // (A 72-hour or 7-day total from an earlier day's report doesn't go with the new numbers.)
    const sameDay = rest.updated && new Date(isoMs(rest.updated)).toDateString() === new Date(isoMs(s.updated)).toDateString();
    if (!sameDay) { delete rest.new72; delete rest.new7d; }
    r.report = {
      ...rest,
      new24: n(s.snow_total_24_hour),
      new48: n(s.snow_total_48_hour),
      depth: n(s.mid_mountain_snow_depth) ?? rest.depth ?? null,
      surface: s.surface_conditions || rest.surface || null,
      updated: s.updated,
    };
    logReport(r, data.today);
    changed = true;
  }
  return changed;
}
// The report into the resort's day-by-day log, the way the build does it (src/report.js reportDay,
// snowLog): a report covers the day before its date; a morning one sets that day and its 48 and 72
// hours the days before; an update from noon on only fills a day with none.
function logReport(r, today) {
  const p = Object.fromEntries(V.dateFormat('en-CA', { timeZone: areaZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(isoMs(r.report.updated))).map((x) => [x.type, x.value]));
  // (Before 4 AM: the day before's report, updated overnight, as the build has it: src/report.js reportDay.)
  const early = Number(p.hour) < 4;
  const ymd = early ? addDays(`${p.year}-${p.month}-${p.day}`, -1) : `${p.year}-${p.month}-${p.day}`;
  const day = addDays(ymd, -1);
  const { new24, new48, new72 } = r.report;
  if (ymd < addDays(today, -2) || new24 == null) return;
  const late = early || Number(p.hour) >= 12;
  const log = new Map((r.snowLog ?? []).map((e) => [e.date, { ...e }]));
  const set = (date, v) => {
    const e = log.get(date) ?? { date, snow: 0 };
    e.snow = Math.round(v * 10) / 10;
    log.set(date, e);
  };
  if (!late || !log.has(day)) set(day, new24);
  if (!late && new48 != null && new48 >= new24) {
    set(addDays(day, -1), new48 - new24);
    if (new72 != null && new72 >= new48) set(addDays(day, -2), new72 - new48);
  }
  r.snowLog = [...log.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function load() {
  document.body.classList.add('refreshing');
  const code = state.code;
  let same = false;
  try {
    // (On opening, index.html has already asked for it, while this file was still loading.)
    const early = window.earlyData?.code === code ? window.earlyData.data : null;
    window.earlyData = null;
    const data = await early ?? await (async () => {
      const res = await fetch(`${dataUrl(code)}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      return res.json();
    })();
    if (code !== state.code) return; // switched states while this was loading
    state.loadedAt = Date.now();
    // (The same build as the copy already showing: nothing to work out or draw again.)
    if (data.generated !== state.data?.generated) {
      write(`${STORE.data}:${code}`, data); // (as built: what's shown is worked out from it on load)
      state.data = data;
      applyAhead(state.data);
    } else same = true;
    // (How old the data is already shows as "Updated … ago" under the headline.)
    showNotice(code === 'CO' && !state.data.sources.coloradoSki ? 'Live open status is unavailable right now. Showing forecasts only.' : null);
  } catch {
    if (code !== state.code) return;
    const saved = read(`${STORE.data}:${code}`, null);
    if (saved) {
      state.data = saved;
      applyAhead(state.data);
      showNotice(`You're offline. Showing data from ${timeAgo(saved.generated)}.`);
    } else {
      showNotice("Couldn't load snow data. Check your connection, then tap the refresh arrow to retry.");
    }
  }
  if (same && state.map && $('#west').hidden) renderHeadline();
  else { startMap(); render(); }
  // (Then any report posted since the build, straight from the source.)
  const shown = state.data;
  if (code === 'CO') liveCsc(shown).then((changed) => { if (changed && state.data === shown) { applyAhead(shown); render(); } });
  // (The spin shows for at least a moment, so a quick refresh still reads as one.)
  setTimeout(() => document.body.classList.remove('refreshing'), 500);
}
// The "N min ago" ticks along, and the data refreshes itself every 10 minutes while the app is open.
setInterval(() => {
  if (document.visibilityState !== 'visible' || !state.data) return;
  if (Date.now() - state.loadedAt > RELOAD_AFTER_MS) return load();
  const t = $('.when-text');
  if (t) t.textContent = timeAgo(state.data.generated);
  $('.when')?.classList.toggle('stale', buildStale(state.data));
  // (Past a report time the forward views' start moves: work them out again.)
  const hour = Math.floor(Date.now() / 3_600_000);
  if (hour !== state.aheadHour) { state.aheadHour = hour; applyAhead(state.data); render(); }
}, 60_000);

// Where the list's numbers come from, for the area showing (at the bottom of the list).
const AREA_SOURCES = {
  CO: 'Open status, lifts and snow totals: Colorado Ski Country USA and the resorts’ own reports (A-Basin, Winter Park and Steamboat: whichever was updated last); Vail Resorts’ mountains (Vail, Beaver Creek, Breckenridge, Keystone, Crested Butte) from their own pages. Typical season snowfall: ZRankings.',
  UT: 'Open status and snow totals: Ski Utah; Park City from Vail Resorts’ own pages.',
  TAHOE: 'Heavenly, Northstar and Kirkwood: Vail Resorts’ own pages. Palisades: its own snow report and lift status; Alpine Meadows and Boreal: live lift status (open when a lift is running). The rest: forecasts and NOAA’s snow estimate, with announced opening dates where there are any.',
  MAMMOTH: 'Mammoth and June: their own snow reports and live lift status (open when a lift is running).',
  SOCAL: 'No live status feed yet: forecasts and NOAA’s snow-on-the-ground estimate.',
};
function footText() {
  const snowpack = state.data?.resorts?.some((r) => r.station);
  return `−1d, −3d, −7d: the 24 hours, 3 days and week to each resort’s latest snow report (this morning’s, about 5–7 AM), each holding the one before; the resort’s own report where it has a current one, otherwise the weather models’ estimate of the same hours (est.).
    +1d: what the next morning’s report should say: from the resort’s latest report to the next 7 AM, what has fallen since (estimated) and what’s forecast, so it never overlaps −1d. +3d: that and the two report days after it.
    On a resort’s page, “snowing now” and “+N″ since” the report: the forecasts’ estimate of what’s fallen since.
    Forecast: a blend of the National Weather Service and five weather models (European, American GFS/HRRR, Canadian,
    NOAA’s National Blend and the UK Met Office), run for each resort’s mid-mountain elevation; days 8–14 from about 100
    ensemble runs. Weather: National Weather Service.${snowpack ? ' Snowpack: the nearest NRCS SNOTEL snow station against its normal.' : ''}
    ${AREA_SOURCES[state.code] ?? ''}${state.code === 'CO' ? ' Colorado Ski Country’s reports are also read live each time the app opens.' : ''} Live lift status comes straight from resorts that publish it.`;
}

// ---------- the West: every area at once ----------
// Pinch out on an area's map (or scroll down on it, or tap its badge on the "today" card) for a small
// map of the West with each area's best number for the current view; tap one to go there. Pinching
// back in, tapping the map or Escape returns.
let west = null;
const areaData = new Map(); // code → that area's latest data (the current area's is state.data)
const areaAsked = new Set();
// Each area at a glance for the current view: its best resort and number (or, on Dates, how many are
// open). → [{ area, data, best: { v, r } | null, open, text, level, label, sort }] (areas with data)
function areaSummaries() {
  const m = METRICS[state.metric];
  const out = [];
  for (const a of AREAS) {
    let d = a.code === state.code ? state.data : areaData.get(a.code);
    if (!d) { d = read(`${STORE.data}:${a.code}`, null); if (d) { applyAhead(d); areaData.set(a.code, d); } }
    if (!d?.resorts) continue;
    const open = d.resorts.filter((r) => r.status?.state === 'open').length;
    if (m.kind === 'dates') {
      out.push({ area: a, data: d, best: null, open, text: `${open}/${d.resorts.length}`, level: open ? 'open' : 'tba', label: `${open} of ${d.resorts.length} resorts open`, sort: open });
      continue;
    }
    let best = null;
    for (const r of d.resorts) { const v = m.get(r); if (v != null && (!best || v > best.v)) best = { v, r }; }
    const text = best ? (m.kind === 'base' ? depth(best.v) : inches(best.v)) : '–';
    out.push({ area: a, data: d, best, open, text, level: best ? level(best.v, m.steps) : 'none', label: best ? `${text} at ${best.r.name}` : 'no data', sort: best?.v ?? -1 });
  }
  return out;
}
function westValues() {
  return Object.fromEntries(areaSummaries().map((x) => [x.area.code, { text: x.text, level: x.level, label: x.label, current: x.area.code === state.code, dots: x.data.resorts.map((r) => r.at) }]));
}
// The sheet while the West shows: the whole West's headline, and each area (best first) to go to.
function renderWestSheet() {
  const m = METRICS[state.metric];
  const all = areaSummaries().sort((a, b) => b.sort - a.sort);
  let text;
  if (m.kind === 'dates') {
    text = `<strong>${all.reduce((t, x) => t + x.open, 0)} open</strong> across the West`;
  } else {
    const top = all.find((x) => x.best);
    const v = top?.best.v;
    text = top && (m.kind === 'base' ? v : v >= 1) ? `${m.top}: <strong>${esc(top.best.r.name)}, ${esc(top.area.name)} ${top.text}</strong>` : `No snow: ${m.top.replace(/^Most,? /, '')}`;
  }
  $('#headline').innerHTML = `<span class="hl-text">${text}</span>`;
  $('#list').innerHTML = `<p class="west-head">Ski areas <span class="muted">· tap one to go there</span></p>${all.map((x) => `
    <button type="button" class="row area-row${x.area.code === state.code ? ' is-current' : ''}" data-area-pick="${x.area.code}">
      <span class="area-main"><span class="row-name">${esc(x.area.name)}</span>
        <span class="row-sub">${x.best ? `${esc(x.best.r.name)} · ` : ''}${x.open} of ${x.data.resorts.length} open${areaStormy(x.data) ? ' · <span class="stormy-note">stormy next week</span>' : ''}</span></span>
      <b class="val lvl-${x.level}">${x.text}</b>
    </button>`).join('')}`;
}
function openWest() {
  if (ALL_STATES || AREAS.length < 2 || !$('#west').hidden) return;
  $('#west').hidden = false;
  document.body.classList.add('west-open');
  if (!west) {
    west = createSnowMap($('#west'), {
      resorts: [], frame: AREAS.flatMap((a) => [a.at, ...a.box]), places: WEST_PLACES, getPadding: coveredPadding,
      onSelect: () => {}, onOutlook: (season) => { state.outlookSeason = season; render(); },
      onRadar: (r) => { state.radar = r; syncRadarKey(); },
      onCast: (c) => { state.cast = { ...state.cast, ...c }; if (state.layer === 'snowcast') $('#legend').innerHTML = legendHtml('snowcast'); },
      west: { areas: AREAS, onPick: pickArea, onDismiss: closeWest },
    });
  } else west.refit();
  west.setMarks(state.marks); // (labels on or off, as on the area's map)
  // (The layer moves to the West: the area's map stops drawing its own meanwhile.)
  state.map?.setLayer('none');
  applyLayer();
  west.setAreas(westValues());
  render();
  // The other areas' latest numbers (shown from the last saved copy meanwhile).
  for (const a of AREAS) {
    if (a.code === state.code || areaAsked.has(a.code)) continue;
    areaAsked.add(a.code);
    fetch(`${dataUrl(a.code)}?t=${Math.floor(Date.now() / 600000)}`).then((res) => (res.ok ? res.json() : null)).then((d) => {
      if (!d) return;
      applyAhead(d);
      areaData.set(a.code, d);
      if (!$('#west').hidden) render();
    }).catch(() => {});
  }
}
function closeWest() {
  if ($('#west').hidden) return;
  $('#west').hidden = true;
  document.body.classList.remove('west-open');
  west.setLayer('none');
  applyLayer();
  render();
}
function pickArea(code) {
  closeWest();
  if (code === state.code) return;
  // (Its latest data, if the West just fetched it, shows at once.)
  if (areaData.has(code)) write(`${STORE.data}:${code}`, areaData.get(code));
  setState(code);
}
// Pinch out (two fingers coming together) on the map: the West. Spread them on the West: back.
{
  const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  for (const [sel, open] of [['#map', true], ['#west', false]]) {
    let pinch = null;
    $(sel).addEventListener('touchstart', (e) => { pinch = e.touches.length === 2 ? gap(e.touches) : null; }, { passive: true });
    $(sel).addEventListener('touchmove', (e) => {
      if (pinch == null || e.touches.length !== 2) return;
      const k = gap(e.touches) / pinch;
      if (open ? k < 0.72 : k > 1.35) { pinch = null; if (open) openWest(); else closeWest(); }
    }, { passive: true });
    $(sel).addEventListener('touchend', () => { pinch = null; }, { passive: true });
    // (A mouse or trackpad: scrolling down zooms out to the West, up comes back. A trackpad pinch in
    // Chrome or Edge arrives as a scroll with Ctrl held: the same, and the page itself doesn't zoom.)
    let wheel = 0;
    $(sel).addEventListener('wheel', (e) => {
      if (e.ctrlKey) e.preventDefault();
      const dy = e.ctrlKey ? e.deltaY * 6 : e.deltaY; // (pinch steps are small)
      wheel = Math.sign(dy) === Math.sign(wheel) ? wheel + dy : dy;
      if (open ? wheel > 120 : wheel < -120) { wheel = 0; if (open) openWest(); else closeWest(); }
    }, { passive: false });
    // (Safari on a Mac: a trackpad pinch is its own gesture event.)
    $(sel).addEventListener('gesturechange', (e) => {
      if (open ? e.scale < 0.8 : e.scale > 1.25) { if (open) openWest(); else closeWest(); }
    });
  }
}
// ---------- states ----------

async function loadStates() {
  try {
    const res = await fetch(`${STATES_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    state.states = await res.json();
    write(STORE.states, state.states);
  } catch { /* keep the saved list */ }
  renderPicker();
}

// Colorado and Utah (each with the full pipeline); every state when ALL_STATES is on.
const PICKER = { regions: ['West'], states: [{ code: 'CO', name: 'Colorado', region: 'West', count: 26 }, { code: 'UT', name: 'Utah', region: 'West', count: 15 }] };
function renderPicker() {
  const list = ALL_STATES ? state.states : PICKER;
  if (!list) return;
  $('#picker-list').innerHTML = list.regions.map((region) => {
    const states = list.states.filter((x) => x.region === region);
    if (!states.length) return '';
    return `<h3 class="picker-region">${esc(region)}</h3><div class="picker-grid">${states.map((x) => `
      <button type="button" class="picker-state${x.code === state.code ? ' is-current' : ''}" data-pick-state="${esc(x.code)}">
        <b>${esc(x.name)}</b><small>${x.count} resort${x.count === 1 ? '' : 's'}${x.open ? ` · <span class="open-now">${x.open} open</span>` : ''}</small>
      </button>`).join('')}</div>`;
  }).join('');
}

function openPicker(open) {
  // First visit: the picker is the welcome, so it can't be dismissed without choosing.
  if (!open && state.firstVisit) return;
  $('#picker').hidden = !open;
  $('#picker-title span').textContent = state.firstVisit ? 'Where are you skiing?' : 'Choose a state';
  $('#picker-close').hidden = state.firstVisit;
  $('#state-btn').setAttribute('aria-expanded', String(open));
  if (open) renderPicker();
}

function setState(code) {
  code = validCode(code);
  if (!code) return;
  state.firstVisit = false;
  openPicker(false);
  write(STORE.state, code.toLowerCase());
  if (code === state.code && state.data && (state.data.state ?? 'CO') === code) return syncRoute();
  state.code = code;
  write(STORE.state, code.toLowerCase());
  state.selected = null;
  history.replaceState(null, '', routeFor());
  state.pastSeason = null;
  stateHistory = undefined; // (each area its own history)
  state.map?.destroy();
  state.map = null;
  // Show the last saved copy of this state instantly (if any), then fetch fresh data.
  state.data = read(`${STORE.data}:${code}`, null);
  setSheet('peek');
  startMap();
  render();
  load();
}

// Back/forward (and an edited address): follow the address. A cam open on top closes first.
function followRoute() {
  if (!$('#cam-view').hidden && !history.state?.cam) $('#cam-view').hidden = true;
  const [c, rawId] = routeParts();
  const id = AREAS.some((a) => a.name.toLowerCase() === rawId) ? OVERVIEW : rawId; // (an area's name: its overview)
  const code = validCode(c);
  if (code && code !== state.code) return setState(code);
  const want = id || null;
  if (want === state.selected) return syncRoute();
  state.selected = want;
  render();
  $('#sheet-body').scrollTop = 0;
  if (want && (state.sheet === 'peek' || state.sheet === 'full')) setSheet('half');
}
window.addEventListener('popstate', followRoute);
window.addEventListener('hashchange', followRoute);

document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('#state-btn')) return ALL_STATES ? openPicker($('#picker').hidden) : $('#west').hidden ? openWest() : closeWest();
  if (t.closest('#picker-close') || t.id === 'picker') return openPicker(false);
  // (Not [data-state]: the sheet itself uses that attribute for its height.)
  const pickState = t.closest('[data-pick-state]');
  if (pickState) return setState(pickState.dataset.pickState);
  const jump = t.closest('[data-jump]');
  if (jump) return jumpTo(Number(jump.dataset.jump));
  const metric = t.closest('[data-metric], [data-goto-metric]');
  if (metric) {
    state.metric = metric.dataset.metric ?? metric.dataset.gotoMetric;
    write(STORE.metric, state.metric);
    return render();
  }
  if (Date.now() - reorderedAt < 400) return; // (the end of a drag, not a tap on the row)
  if (t.closest('[data-reset-order]')) {
    state.order = [];
    write(STORE.order, state.order);
    state.sort = 'name';
    write(STORE.sort, state.sort);
    return renderList();
  }
  if (t.closest('[data-west]')) return openWest(); // (the area's badge on its "today" card)
  const areaPick = t.closest('[data-area-pick]');
  if (areaPick) return pickArea(areaPick.dataset.areaPick);
  const row = t.closest('[data-open]');
  if (row) return select(row.dataset.open);
  if (t.closest('[data-back]')) return select(null);
  const tv = t.closest('[data-temp-view]');
  if (tv) {
    state.tempView = tv.dataset.tempView;
    write('cs:tempView', state.tempView);
    return render();
  }
  if (t.closest('[data-hourly]')) {
    // (Today's, or tomorrow's once the evening's here.)
    const days = state.data.resorts.find((x) => x.id === state.selected)?.forecast?.days ?? [];
    const today = days.findIndex((x) => x.date === dayIn());
    state.openDay = state.openDay ? null : (days[today + (denverHour() >= 20 ? 1 : 0)] ?? days[0])?.date ?? null;
    state.openHour = null;
    return render();
  }
  const dayBtn = t.closest('[data-day]');
  if (dayBtn) {
    const date = dayBtn.dataset.day;
    const was = dayBtn.getBoundingClientRect().top;
    state.openDay = state.openDay === date ? null : date;
    render();
    // (Its row stays under the finger when an open day above it closes.)
    const now = $(`#detail [data-day="${date}"]`)?.getBoundingClientRect().top;
    if (now != null) $('#sheet-body').scrollTop += now - was;
    return;
  }
  const star = t.closest('[data-fav]');
  if (star) {
    const id = star.dataset.fav;
    state.favs.has(id) ? state.favs.delete(id) : state.favs.add(id);
    write(STORE.favs, [...state.favs]);
    toast(state.favs.has(id) ? 'Added to favorites' : 'Removed from favorites');
    return render();
  }
  const sortBtn = t.closest('[data-sort]');
  if (sortBtn) {
    // "Mine" starts from whatever order is showing, the first time.
    if (sortBtn.dataset.sort === 'mine' && !state.order.length) {
      state.order = ordered(true).map(({ r }) => r.id);
      write(STORE.order, state.order);
    }
    if (sortBtn.dataset.sort === 'mine' && state.sort !== 'mine' && state.data.resorts.filter((r) => state.favs.has(r.id)).length > 1) toast('Press and hold a resort, then drag to move it');
    state.sort = sortBtn.dataset.sort;
    write(STORE.sort, state.sort);
    return renderList();
  }
  if (t.closest('#filter-btn')) return openFilters($('#filters').hidden);
  const passBtn = t.closest('[data-pass]');
  if (passBtn) {
    state.pass = passBtn.dataset.pass;
    write(STORE.pass, state.pass);
    return render();
  }
  if (t.closest('[data-clear-filters]')) {
    Object.assign(state, { openOnly: false, favsOnly: false, pass: 'all' });
    [STORE.openOnly, STORE.favsOnly].forEach((k) => write(k, false));
    write(STORE.pass, 'all');
    openFilters(false);
    return render();
  }
  if (!t.closest('#filters')) openFilters(false);
  const camBtn = t.closest('[data-cam]');
  if (camBtn) {
    const r = state.data.resorts.find((x) => x.id === state.selected);
    if (r) openCam(r, Number(camBtn.dataset.cam));
    return;
  }
  if (t.closest('[data-cam-close]') || t.id === 'cam-view') return closeCam();
  const castDay = t.closest('[data-cast-day]');
  if (castDay || t.closest('[data-cast-amount]')) {
    const c = state.cast;
    if (castDay) c.day = Math.min(3, Math.max(1, c.day + Number(castDay.dataset.castDay)));
    else c.amount = CAST_AMOUNTS[(CAST_AMOUNTS.indexOf(c.amount) + 1) % CAST_AMOUNTS.length];
    shownMap()?.setCast(c.day, c.amount);
    $('#legend').innerHTML = legendHtml('snowcast');
    return;
  }
  if (t.closest('[data-snow-cycle]')) {
    state.snowStyle = SNOW_STYLES[(SNOW_STYLES.indexOf(state.snowStyle) + 1) % SNOW_STYLES.length];
    write(STORE.snowStyle, state.snowStyle);
    shownMap()?.setSnowStyle(state.snowStyle);
    return render();
  }
  const satStep = t.closest('[data-sat-step]');
  if (satStep) return stepSatDay(Number(satStep.dataset.satStep));
  if (t.closest('#radar-play')) return shownMap()?.playRadar(!state.radar.playing);
  if (t.closest('#snow-btn')) {
    // (The panel pulled up hides the map and the menu: down it goes, so both can be seen.)
    if ($('#layers').hidden && !WIDE.matches && state.sheet !== 'peek') setSheet('peek');
    return openLayers($('#layers').hidden);
  }
  const layer = t.closest('[data-layer]');
  if (layer) {
    state.layer = layer.dataset.layer;
    write(STORE.layer, state.layer);
    applyLayer();
    openLayers(false);
    return render();
  }
  if (!t.closest('#layers')) openLayers(false);
  if (t.closest('#panel-close')) return setPanel(false);
  if (t.closest('#panel-open')) return setPanel(true);
  if (t.closest('#labels-btn')) {
    state.marks = { all: 'dots', dots: 'none', none: 'all' }[state.marks];
    write(STORE.labels, state.marks);
    syncMarksBtn();
    state.map?.setMarks(state.marks);
    west?.setMarks(state.marks);
    if (!$('#west').hidden) return toast({ all: 'Area labels on', dots: 'Labels off: the list below still goes to each area', none: 'Just the map (tap again for labels)' }[state.marks]);
    return toast({ all: 'Resort labels on', dots: 'Labels off: tap a dot for its resort', none: 'Just the map (tap again for labels)' }[state.marks]);
  }
  if (t.closest('#install-btn')) {
    installPrompt?.prompt();
    installPrompt = null;
    $('#install-btn').hidden = true;
    return;
  }
  if (t.closest('#info-btn')) {
    const c = $('#credits');
    c.hidden = !c.hidden;
    $('#info-btn').setAttribute('aria-expanded', String(!c.hidden));
    return;
  }
  const distBtn = t.closest('[data-dist-pick]');
  if (distBtn) {
    state.dist = distBtn.dataset.distPick;
    write(STORE.dist, state.dist);
    syncUnitPick();
    return render();
  }
  const unitBtn = t.closest('[data-unit-pick]');
  if (unitBtn) {
    state.unit = unitBtn.dataset.unitPick;
    write(STORE.unit, state.unit);
    syncUnitPick();
    return render();
  }
  if (t.closest('[data-theme-pick]')) return applyTheme(t.closest('[data-theme-pick]').dataset.themePick);
  if (t.closest('#updated') || t.closest('[data-refresh]')) return load();
});

document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-season]')) return;
  state.pastSeason = e.target.value || null;
  render();
});

for (const [id, key] of [['#f-open', 'openOnly'], ['#f-favs', 'favsOnly']]) {
  $(id).addEventListener('change', (e) => {
    state[key] = e.target.checked;
    write(STORE[key], state[key]);
    render();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#picker').hidden) openPicker(false);
  else if (!$('#cam-view').hidden) closeCam();
  else if (!$('#west').hidden) closeWest();
  else if (state.selected) select(null);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - state.loadedAt > RELOAD_AFTER_MS) load();
});
let lastSize = [innerWidth, innerHeight];
const onResize = () => {
  // The panel and the snow key always follow the new height (Chrome's address bar sliding away makes
  // the screen taller and the panel with it); only the map's layout skips small height-only changes.
  setSheet(state.sheet, false);
  document.body.classList.toggle('panel-hidden', WIDE.matches && !state.panelOpen);
  $('#panel-open').hidden = !WIDE.matches || state.panelOpen;
  const [w, h] = lastSize;
  if (innerWidth === w && Math.abs(innerHeight - h) < 120 && !WIDE.matches) return;
  lastSize = [innerWidth, innerHeight];
  state.map?.refit();
  if (!$('#west').hidden) west?.refit();
};
// Laying labels out takes ~0.1 s, so while a window is being dragged to a new size, wait for a pause.
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(onResize, 120);
});
WIDE.addEventListener('change', onResize);

// No zooming the page on phones: iPhones ignore the viewport's "no zoom" for accessibility, so their
// pinch gestures (and any two-finger move) are cancelled here too.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

$('#credit-text').innerHTML = CREDITS;
function syncUnitPick() {
  for (const b of document.querySelectorAll('[data-unit-pick]')) b.setAttribute('aria-pressed', String(b.dataset.unitPick === state.unit));
  for (const b of document.querySelectorAll('[data-dist-pick]')) b.setAttribute('aria-pressed', String(b.dataset.distPick === state.dist));
}
syncUnitPick();
applyTheme();
DARK.addEventListener('change', () => applyTheme());
setSheet('peek', false);
document.body.classList.toggle('panel-hidden', WIDE.matches && !state.panelOpen);
$('#panel-open').hidden = !WIDE.matches || state.panelOpen;
// Show the last copy instantly, then fetch fresh data.
if (!state.firstVisit) {
  // A shared link to a resort or the overview opens it (with the list one back step behind it).
  const shared = ((x) => (AREAS.some((a) => a.name.toLowerCase() === x) ? OVERVIEW : x))(routeParts()[1]);
  if (shared) {
    history.replaceState(null, '', `#${state.code.toLowerCase()}`);
    history.pushState({ page: true }, '', `#${state.code.toLowerCase()}/${shared}`);
    state.selected = shared;
    setSheet('half', false);
  } else history.replaceState(null, '', routeFor());
  write(STORE.state, state.code.toLowerCase());
} else if (location.hash) {
  history.replaceState(null, '', location.pathname);
}
state.data = read(`${STORE.data}:${state.code}`, null) ?? (state.code === 'CO' ? read(STORE.data, null) : null);
applyAhead(state.data); // (the saved copy too: its days and forward views as of now)
startMap();
render();
load();
$('#state-btn').hidden = !ALL_STATES && AREAS.length < 2;
function syncMarksBtn() {
  const b = $('#labels-btn');
  b.setAttribute('aria-pressed', String(state.marks === 'all'));
  b.dataset.marks = state.marks;
  b.title = { all: 'Hide resort labels', dots: 'Hide the dots too (just the map)', none: 'Show resort labels' }[state.marks];
}
syncMarksBtn();
if (ALL_STATES) loadStates().then(() => { if (state.firstVisit) openPicker(true); });
// The service worker (sw.js): the app opens at once and works offline. Only on the published site,
// where the deploy has stamped the version.
if ('serviceWorker' in navigator && /^[0-9a-f]{8}$/.test('__V__')) {
  addEventListener('load', () => setTimeout(() => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}), 2000));
}
