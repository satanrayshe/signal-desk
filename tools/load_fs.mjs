/** Node helper: read a dataset folder from disk into the loader's { path: text } map. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildDataset } from '../js/loader.js';

/**
 * @param {string} dir folder holding prices, companies, feed and optional docs
 * @returns {object} normalised dataset
 */
export function loadFolder(dir) {
  const files = {};
  let manifest = {};
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const full = path.join(d, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(csv|json|jsonl|md|txt)(\.gz)?$/i.test(e.name)) {
      const rel = path.relative(dir, full).replace(/\\/g, '/');
      const gz = /\.gz$/i.test(e.name);
      files[gz ? rel.slice(0, -3) : rel] = gz ? zlib.gunzipSync(fs.readFileSync(full)).toString('utf8') : fs.readFileSync(full, 'utf8');
    }
  });
  walk(dir);
  if (files['manifest.json']) manifest = JSON.parse(files['manifest.json']);
  return buildDataset(files, { label: manifest.label || path.basename(dir), synthetic: !!manifest.synthetic, fetched_at: manifest.fetched_at, sources: manifest.sources });
}
