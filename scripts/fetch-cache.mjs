// Record and replay every download a build makes (FETCH_CACHE=<folder>), so two versions of the code
// can be built from exactly the same inputs and compared (scripts/diff.mjs with BASE=<folder>): what
// a change does, without the morning's new reports mixed in. The first build records; later ones replay.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export function useFetchCache(dir) {
  mkdirSync(dir, { recursive: true });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const key = createHash('sha1').update(`${opts.method ?? 'GET'} ${String(url).replace(/([?&])t=\d+/, '$1t=')}`).digest('hex');
    const file = join(dir, `${key}.json`);
    if (existsSync(file)) {
      const c = JSON.parse(readFileSync(file, 'utf8'));
      return new Response(c.body == null ? null : Buffer.from(c.body, 'base64'), { status: c.status, headers: c.headers });
    }
    const res = await real(url, opts);
    const body = opts.method === 'HEAD' ? null : Buffer.from(await res.arrayBuffer());
    const headers = Object.fromEntries(['content-type', 'last-modified', 'date'].map((h) => [h, res.headers.get(h)]).filter(([, v]) => v));
    writeFileSync(file, JSON.stringify({ status: res.status, headers, body: body?.toString('base64') ?? null }));
    return new Response(body, { status: res.status, headers });
  };
}
