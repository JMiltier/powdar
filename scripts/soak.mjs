// Memory check: browse like a person (open resorts, switch views, radar on and off; AREAS=n: cycle the
// areas n times, then refresh), the page's memory after each step. Counts that keep growing are a leak.
//   node scripts/soak.mjs [base URL]   (serve public/ first: npx serve -l 8787 public)
import { spawn, execSync } from 'node:child_process';
const BASE = process.argv[2] ?? 'http://localhost:8787/';
const port = 9000 + Math.floor(Math.random() * 90); const dir = `/tmp/cs-shots/soak-${Date.now()}`;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--enable-precise-memory-info', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target; for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {} }
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result.result?.value;
await send('Page.enable'); await send('Memory.enable').catch(() => {});
await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true });
const rss = () => { try { return Math.round(execSync(`ps -axo rss=,command= | grep -F -- '${dir}' | grep -v grep | awk '{s+=$1} END {print s}'`).toString() / 1024); } catch { return -1; } };
const procs = () => { try { return execSync(`ps -axo rss=,command= | grep -F -- '${dir}' | grep -v grep | sed -E 's/.*--type=([a-z-]+).*/\\1/; s/^ *([0-9]+) .*Google Chrome.*/browser/' `).toString(); } catch { return ''; } };
const measure = async (label) => {
  await send('HeapProfiler.collectGarbage').catch(() => {}); await sleep(500);
  const heap = (await send('Runtime.getHeapUsage')).result;
  const dom = (await send('Memory.getDOMCounters')).result;
  const extra = await ev(`JSON.stringify({ imgs: document.images.length, canvases: document.querySelectorAll('canvas').length, maps: document.querySelectorAll('.leaflet-container').length, tiles: document.querySelectorAll('.leaflet-tile').length, ls: Math.round(JSON.stringify(localStorage).length / 1024) })`);
  const byType = execSync(`ps -axo rss=,command= | grep -F -- '${dir}' | grep -v grep | awk '{t="browser"; for(i=2;i<=NF;i++) if ($i ~ /^--type=/) {t=substr($i,8)} ; s[t]+=$1} END {for (k in s) printf "%s=%dMB ", k, s[k]/1024}'`).toString();
  console.log(`${label.padEnd(26)} js ${Math.round(heap.usedSize / 1e6)}MB · nodes ${dom.nodes} · listeners ${dom.jsEventListeners} · docs ${dom.documents} · ${extra} · ${byType}`);
};
const click = (txt) => ev(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(txt)}); b?.click(); return !!b; })()`);
await send('Page.navigate', { url: BASE + 'x' }); await sleep(300);
await ev(`localStorage.clear(); localStorage.setItem('cs:westHint','true'); 1`);
await send('Page.navigate', { url: BASE + '#CO' }); await sleep(8000);
await measure('loaded CO');
const ids = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('#map .pin')].map((p) => p.dataset.id).filter(Boolean))`) ?? '[]');
const resorts = ids.length ? ids : ['vail', 'keystone', 'breckenridge', 'copper-mountain', 'arapahoe-basin', 'beaver-creek', 'winter-park', 'steamboat', 'aspen-mountain', 'snowmass', 'telluride', 'purgatory', 'crested-butte', 'monarch', 'loveland', 'eldora'];
if (process.env.AREAS) {
  for (let round = 1; round <= Number(process.env.AREAS); round++) {
    for (const a of ['UT', 'TAHOE', 'MAMMOTH', 'SOCAL', 'CO']) { await ev(`location.hash = '#${a}'; 1`); await sleep(3500); }
    await measure(`areas cycled ×${round}`);
  }
  for (let round = 1; round <= 3; round++) {
    await ev(`location.hash = '#CO'; 1`); await sleep(2000);
    await ev(`(async () => { for (let i = 0; i < 5; i++) { document.querySelector('[data-refresh]')?.click(); await new Promise((r) => setTimeout(r, 1500)); } })()`);
    await measure(`refreshed ×${round * 5}`);
  }
  chrome.kill(); process.exit(0);
}
for (let round = 1; round <= 3; round++) {
  for (const r of resorts.slice(0, 16)) {
    await ev(`location.hash = '#co/${r}'; 1`); await sleep(1500);
    await ev(`document.querySelector('.trail-map')?.scrollIntoView({ block: 'center' }); 1`); await sleep(1200);
  }
  await ev(`location.hash = '#CO'; 1`); await sleep(1500);
  await measure(`16 resorts opened ×${round}`);
}
for (const v of ['+1d', '+3d', '−3d', '−7d', 'Base', '−1d']) { await click(v); await sleep(800); }
await measure('views switched');
await ev(`document.querySelector('[data-layer="radar"]')?.click(); 1`); await sleep(12000);
await measure('radar on 12 s');
await ev(`document.querySelector('[data-layer="snowcast"]')?.click(); 1`); await sleep(6000);
await ev(`document.querySelector('[data-layer="snow"]')?.click(); 1`); await sleep(6000);
await measure('back to snow layer');
chrome.kill();
