import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFolder } from '../tools/load_fs.mjs';
import { run } from '../js/engine.js';
import { P_MIN, P_MAX } from '../js/agents/judge.js';

// The committed live snapshot is what the deployed app loads, so check it end to end.
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'snapshot');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));

test('snapshot: every file in the manifest exists, and .gz files are real gzip', () => {
  assert.ok(Array.isArray(manifest.files) && manifest.files.length >= 3);
  manifest.files.forEach((f) => {
    const full = path.join(dir, f);
    assert.ok(fs.existsSync(full), 'missing ' + f);
    if (f.endsWith('.gz')) {
      const head = fs.readFileSync(full).subarray(0, 2);
      assert.deepEqual([head[0], head[1]], [0x1f, 0x8b], f + ' is not gzip');
    }
  });
  assert.ok(manifest.fetched_at && manifest.sources && manifest.sources.prices && manifest.sources.news);
});

test('snapshot: loads, forecasts every company in range and every citation verifies', () => {
  const ds = loadFolder(dir);
  assert.ok(ds.feed.length > 0, 'no feed items');
  const result = run(ds);
  assert.ok(result.forecasts.length >= 10, 'too few forecasts: ' + result.forecasts.length);
  result.forecasts.forEach((f) => assert.ok(f.p >= P_MIN && f.p <= P_MAX, f.p));
  assert.equal(result.citationCheck.ok, result.citationCheck.total, 'unverified: ' + result.citationCheck.bad.join(', '));
});
