// Speed check: a phone-like CPU (slowed 4×), the app's load and main interactions, long tasks for each and
// a CPU profile in /tmp/profiles.json. Serve public/ first (npx serve -l 8787 public), then:
//   node scripts/perf.mjs [throttle] [base URL]      (WARM=1: a repeat visit, layout saved)
import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
const throttle = Number(process.argv[2] ?? 4); const BASE = process.argv[3] ?? 'http://localhost:8787/';
const port = 9100 + Math.floor(Math.random() * 90);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/cs-shots/perf-${Date.now()}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target; for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {} }
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const reqs = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m);
  if (m.method === 'Network.responseReceived') reqs.set(m.params.requestId, { url: m.params.response.url, t0: m.params.timestamp });
  if (m.method === 'Network.loadingFinished') { const r = reqs.get(m.params.requestId); if (r) { r.bytes = m.params.encodedDataLength; r.t1 = m.params.timestamp; } } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result.result?.value;
await send('Network.enable'); await send('Page.enable'); await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 200 });
await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2.6, mobile: true });
await send('Emulation.setCPUThrottlingRate', { rate: throttle });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });` });
const profiles = {};
const phase = async (name, fn, wait = 3000) => {
  await ev('window.__lt.length = 0; 1');
  await send('Profiler.start'); const t = Date.now();
  await fn(); await sleep(wait);
  const { result } = await send('Profiler.stop'); profiles[name] = result.profile;
  const lt = await ev('JSON.stringify(window.__lt)');
  const tasks = JSON.parse(lt ?? '[]');
  console.log(`${name.padEnd(14)} long tasks: ${tasks.length}, total ${tasks.reduce((a, x) => a + x[1], 0)} ms, max ${Math.max(0, ...tasks.map((x) => x[1]))} ms`);
};
// Cold load
await send('Page.navigate', { url: BASE + 'x' }); await sleep(500);
await ev(`localStorage.clear(); localStorage.setItem('cs:westHint','true'); 1`);
if (process.env.WARM) { await send('Page.navigate', { url: BASE + '#CO' }); await sleep(9000); }
await send('Profiler.start');
const t0 = Date.now();
if (process.env.WARM) await send('Page.reload', { ignoreCache: false }); else await send('Page.navigate', { url: BASE + '#CO' });
for (let i = 0; i < 100; i++) { await sleep(100); if (await ev(`document.querySelectorAll('#map .pin:not(.hidden) .pin-name').length > 10`)) break; }
const labelsAt = Date.now() - t0; await sleep(4000);
profiles.load = (await send('Profiler.stop')).result.profile;
const lt = JSON.parse(await ev('JSON.stringify(window.__lt)'));
console.log(`load: labels visible after ${labelsAt} ms; long tasks ${lt.length}, total ${lt.reduce((a, x) => a + x[1], 0)} ms, max ${Math.max(...lt.map((x) => x[1]))}`);
const nav = JSON.parse(await ev(`JSON.stringify(performance.getEntriesByType('resource').map((r) => [r.name.replace(location.origin, ''), Math.round(r.transferSize || r.encodedBodySize), Math.round(r.startTime), Math.round(r.responseEnd)]))`));
console.log(`requests: ${nav.length}, bytes ${nav.reduce((a, r) => a + r[1], 0)}`);
for (const r of nav.sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.NREQ ?? 14))) console.log('   ', String(r[1]).padStart(8), String(r[2]).padStart(6), String(r[3]).padStart(6), r[0].slice(0, 90));
// Interactions
const click = (sel) => ev(`(() => { const b = [...document.querySelectorAll('button, [role=button], a')].find((x) => x.textContent.trim() === ${JSON.stringify(sel)}); b?.click(); return !!b; })()`);
await phase('view +1d', () => click('+1d'));
await phase('view -3d', () => click('−3d'));
await phase('view Base', () => click('Base'));
await phase('open Vail', () => ev(`location.hash = '#co/vail'; 1`), 5000);
await phase('open Keystone', () => ev(`location.hash = '#co/keystone'; 1`), 5000);
await phase('Keystone +1d', () => click('+1d'));
await phase('Keystone -1d', () => click('−1d'));
await phase('back to map', () => ev(`location.hash = '#CO'; 1`));
await phase('switch UT', () => ev(`location.hash = '#UT'; 1`), 5000);
writeFileSync('/tmp/profiles.json', JSON.stringify(profiles));
chrome.kill();
