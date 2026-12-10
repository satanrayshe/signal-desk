/** Writes outputs/forecasts.json and outputs/portfolio.json from the committed snapshot. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadFolder } from './load_fs.mjs';
import { run } from '../js/engine.js';
import { exportForecasts, exportPortfolio } from '../js/explain.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ds = loadFolder(path.join(root, 'data', 'snapshot'));
const result = run(ds);
fs.mkdirSync(path.join(root, 'outputs'), { recursive: true });
fs.writeFileSync(path.join(root, 'outputs', 'forecasts.json'), JSON.stringify(exportForecasts(ds, result), null, 2) + '\n');
fs.writeFileSync(path.join(root, 'outputs', 'portfolio.json'), JSON.stringify(exportPortfolio(ds, result), null, 2) + '\n');
const bt = result.backtest;
console.log(`as of ${result.asOfDate}: ${result.forecasts.length} forecasts, ${result.skeptic.quarantine.length} quarantined, ` +
  `${result.skeptic.accepted.length} accepted, citations ${result.citationCheck.ok}/${result.citationCheck.total}, ` +
  `Brier ${bt.brier?.toFixed(4)} (n=${bt.samples.length}, shrink ${bt.shrink}, fitted ${bt.fitted}), Sharpe ${bt.sharpe?.toFixed(2)} vs index ${bt.indexSharpe?.toFixed(2)}, ` +
  `maxDD ${(bt.maxDD * 100).toFixed(1)}% vs ${(bt.indexMaxDD * 100).toFixed(1)}%, stops ${bt.stops}, ${result.ms} ms`);
if (ds.warnings.length) console.log('loader warnings:', ds.warnings);
