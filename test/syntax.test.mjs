import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// A repeated variable name in map.js once shipped and left the page blank (Dec 22, 2026): no other test
// loads the files that only run in a browser.
const dir = new URL('../public/', import.meta.url);
for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  test(`${file} parses`, () => {
    const type = file === 'sw.js' ? 'commonjs' : 'module';
    const r = spawnSync(process.execPath, [`--input-type=${type}`, '--check'], { input: readFileSync(new URL(file, dir)), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });
}
