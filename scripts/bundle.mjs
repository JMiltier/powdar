// The deploy's last step: the app's code in one file and its styles inside the page, both minified.
//
// GitHub Pages ignores the ?v= in an address: whatever version a phone asks for, it gets the newest
// file. So while the page, styles and code were separate files, a phone could mix two deploys (Dec 22,
// 2026: new section buttons with the old stylesheet, bare grey boxes). Now the styles can't differ from
// the page, nor one code file from another; page against code is checked as the app starts (app.js).
//   node scripts/bundle.mjs [folder]   (default: public; changes the files there, after __V__ is stamped)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? 'public');
const out = mkdtempSync(join(tmpdir(), 'powdar-'));
const esbuild = (...args) => execFileSync('npx', ['--yes', 'esbuild@0.25.12', ...args], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
esbuild('app.js', '--bundle', '--format=esm', '--target=es2022', '--minify', `--outfile=${join(out, 'app.js')}`);
esbuild('style.css', 'sw.js', '--minify', `--outdir=${out}`);

const read = (f) => readFileSync(join(out, f), 'utf8');
export function inlinePage(html, css) {
  const page = html
    .replace(/ *<link rel="modulepreload" href="(?:map|views|icons)\.js[^>]*>\n/g, '')
    .replace(/<link rel="stylesheet" href="style\.css[^>]*>/, () => `<style>${css.trim()}</style>`);
  if (!page.includes('<style>') || /href="(style\.css|map\.js|views\.js|icons\.js)/.test(page) || /<\/style/i.test(css)) throw new Error('styles did not go into the page');
  return page;
}
const page = inlinePage(readFileSync(join(dir, 'index.html'), 'utf8'), read('style.css'));
// (Everything is ready before anything is written: a failure above leaves the files as they were.)
writeFileSync(join(dir, 'app.js'), read('app.js'));
writeFileSync(join(dir, 'sw.js'), read('sw.js'));
writeFileSync(join(dir, 'index.html'), page);
