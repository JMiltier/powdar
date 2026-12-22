// The service worker: the app opens at once and works without a signal (a chairlift, a canyon).
//   · The page: from the network, so an update always shows; the saved one if that takes too long.
//   · The app's own files: saved together, per version, and checked, so they always match each other.
//   · Season history, normals, borders: the saved copy at once, refreshed behind it.
//   · Snow data (data/…) isn't touched: the app keeps its own last copy and says how old it is.
// The deploy stamps the version (.github/workflows/update.yml); a new one replaces the old files.
const V = '__V__';
const SHELL = `powdar-shell-${V}`;
const EXTRAS = 'powdar-extras-1';
const PAGE_WAIT_MS = 1200;
const FILES = [
  ...['app.js', 'map.js', 'views.js', 'icons.js', 'style.css', 'roads.json'].map((f) => `${f}?v=${V}`),
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'fonts/roboto-labels.woff2', 'icon.svg', 'icon-192.png', 'manifest.webmanifest',
];
const EXTRA_DIRS = /^(geo|history|temps|trails)\//;
const pathOf = (url) => url.href.slice(self.registration.scope.length).split(/[?#]/)[0];

self.addEventListener('install', (e) => e.waitUntil((async () => {
  // (The page and this file can come from two deploys, moments apart: saved only when they match.
  // Otherwise this install fails and the browser tries again next time.)
  const page = await fetch('./', { cache: 'reload' });
  const html = page.ok ? await page.clone().text() : '';
  if (!html.includes(`app.js?v=${V}`)) throw new Error('page is from another version');
  // (Only what this page uses: the deploy puts the styles in the page and the code in one file.)
  const files = FILES.filter((f) => !/^(map|views|icons|style)\./.test(f) || html.includes(f));
  // (Fetched afresh: the browser's own copy under this address can be an older file.)
  const got = await Promise.all(files.map(async (f) => [f, await fetch(f, { cache: 'reload' })]));
  if (got.some(([, res]) => !res.ok)) throw new Error('a file is missing');
  if (!(await got[0][1].clone().text()).includes(V)) throw new Error('code is from another version');
  const cache = await caches.open(SHELL);
  for (const [f, res] of got) await cache.put(f, res);
  await cache.put('./', page);
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('powdar-') && key !== SHELL && key !== EXTRAS) await caches.delete(key);
  await self.clients.claim();
})()));

async function page(e) {
  // (Checked with the server each time: GitHub lets browsers reuse a page for 10 minutes unasked.)
  const live = fetch('./', { cache: 'no-cache' });
  e.waitUntil(live.catch(() => {}));
  const saved = await (await caches.open(SHELL)).match('./');
  if (!saved) return live;
  const late = new Promise((done) => setTimeout(done, PAGE_WAIT_MS, null));
  const res = await Promise.race([live.catch(() => null), late]);
  return res?.ok ? res : saved;
}

async function shell(e) {
  return (await (await caches.open(SHELL)).match(e.request)) ?? fetch(e.request);
}

async function extra(e, path) {
  const cache = await caches.open(EXTRAS);
  const saved = await cache.match(path);
  const live = fetch(e.request).then(async (res) => { if (res.ok) await cache.put(path, res.clone()); return res; });
  if (!saved) return live;
  e.waitUntil(live.catch(() => {}));
  return saved;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const path = pathOf(url);
  if (e.request.mode === 'navigate') { if (path === '' || path === 'index.html') e.respondWith(page(e)); return; }
  if (path.startsWith('data/') || path === 'states.json') return;
  e.respondWith(EXTRA_DIRS.test(path) ? extra(e, path) : shell(e));
});
