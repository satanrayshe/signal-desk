/**
 * Walk-forward backtest: Brier calibration of the judge and the paper-portfolio path.
 */
import { clamp, mean, std, HORIZON, DEFAULT_SHRINK, TRADING_DAYS_PER_YEAR } from './util.js';
import { LIMITS } from './portfolio.js';
import { P_MIN, P_MAX } from './agents/judge.js';

/** Brier score of a constant 50% forecast. */
const COIN_TOSS_BRIER = 0.25;
/** Trading days of history needed before the first checkpoint. */
const MIN_HISTORY_DAYS = 60;
const MIN_START_DAY = 40;
/** Trading days between calibration checkpoints. */
const CALIBRATION_STEP = 10;
/** Grid searched for the best-fitting shrink factor. */
const SHRINK_GRID = Object.freeze({ from: 0.1, to: 1.0001, step: 0.05 });
/** Weight of the prior shrink, in pseudo-samples, when blending with the fitted value. */
const PRIOR_SAMPLES = 40;
/** Probability buckets of the reliability table. */
const RELIABILITY_BUCKETS = [[0, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 1.01]];

/**
 * Walk forward through the snapshot: fit the shrink factor on past forecasts whose 4-week
 * outcome is known, then trace the paper portfolio against the index.
 * @param {object} ds dataset from loader.buildDataset
 * @param {function(object, {asOf: number, shrink: number}): object} analyze engine.analyze, injected to avoid a circular import
 * @returns {object} { checkpoints, samples, brier, baseline, shrink, fitted, reliability, equity, indexEq, days, sharpe, maxDD, indexSharpe, indexMaxDD, stops, totalReturn, indexReturn }
 */
export function backtest(ds, analyze) {
  const n = ds.dates.length, T = n - 1;
  const res = { checkpoints: [], samples: [], brier: null, baseline: COIN_TOSS_BRIER, shrink: DEFAULT_SHRINK, equity: [], indexEq: [], days: [], sharpe: null, maxDD: null, indexSharpe: null, indexMaxDD: null, stops: 0 };
  if (n < MIN_HISTORY_DAYS) { res.note = 'Fewer than 60 trading days: not enough history for a walk-forward test.'; return res; }
  const start = Math.min(MIN_HISTORY_DAYS, Math.max(MIN_START_DAY, Math.floor(n / 2)));
  // calibration samples every 10 days where the 4-week outcome is already known
  for (let t = start; t + HORIZON <= T; t += CALIBRATION_STEP) {
    const run = analyze(ds, { asOf: t, shrink: 1 });
    run.forecasts.forEach((f) => {
      const c = ds.prices[f.company].close, rel = (c[t + HORIZON] / c[t] - 1) - (ds.index[t + HORIZON] / ds.index[t] - 1);
      res.samples.push({ t, company: f.company, pRaw: f.pRaw, base: f.shrinkUsed, outcome: rel > 0 ? 1 : 0 });
    });
    res.checkpoints.push(ds.dates[t]);
  }
  const shrunk = (x, s) => clamp(0.5 + s * x.base * (x.pRaw - 0.5), P_MIN, P_MAX);
  const brierFor = (s) => mean(res.samples.map((x) => { const p = shrunk(x, s); return (p - x.outcome) * (p - x.outcome); }));
  if (res.samples.length) {
    let best = DEFAULT_SHRINK, bestB = Infinity;
    for (let s = SHRINK_GRID.from; s <= SHRINK_GRID.to; s += SHRINK_GRID.step) { const b = brierFor(s); if (b < bestB) { bestB = b; best = s; } }
    // blend the fitted shrink with the prior so a small sample cannot make the desk overconfident
    const k = res.samples.length;
    res.shrink = Math.round(((k * best + PRIOR_SAMPLES * DEFAULT_SHRINK) / (k + PRIOR_SAMPLES)) * 100) / 100;
    res.brier = brierFor(res.shrink);
    res.fitted = best;
    res.reliability = RELIABILITY_BUCKETS.map((bk) => {
      const xs = res.samples.map((x) => ({ p: shrunk(x, res.shrink), o: x.outcome })).filter((x) => x.p >= bk[0] && x.p < bk[1]);
      return { range: Math.round(bk[0] * 100) + '-' + Math.min(100, Math.round(bk[1] * 100)) + '%', n: xs.length, forecast: xs.length ? mean(xs.map((x) => x.p)) : null, actual: xs.length ? mean(xs.map((x) => x.o)) : null };
    });
  }
  // portfolio path: rebalance every 20 days, hold, apply the drawdown stop
  const rets = [], irets = [];
  let eq = 1, peak = 1, idx = 1, weights = {}, stopped = false;
  for (let t = start; t < T; t++) {
    if ((t - start) % HORIZON === 0) {
      const pf = analyze(ds, { asOf: t, shrink: res.shrink }).portfolio;
      weights = {}; pf.positions.forEach((p) => { weights[p.company] = p.weight; });
      if (stopped) peak = eq; // re-arm the stop after a forced exit
      stopped = false;
    }
    let r = 0;
    if (!stopped) Object.keys(weights).forEach((id) => { const c = ds.prices[id].close; r += weights[id] * (c[t + 1] / c[t] - 1); });
    const ir = ds.index[t + 1] / ds.index[t] - 1;
    eq *= 1 + r; idx *= 1 + ir; rets.push(r); irets.push(ir);
    peak = Math.max(peak, eq);
    if (!stopped && 1 - eq / peak >= LIMITS.drawdownStop) { stopped = true; res.stops++; }
    res.equity.push(eq); res.indexEq.push(idx); res.days.push(ds.dates[t + 1]);
  }
  const maxDD = (curve) => { let pk = 1, dd = 0; curve.forEach((x) => { pk = Math.max(pk, x); dd = Math.max(dd, 1 - x / pk); }); return dd; };
  const sharpe = (a) => { const sd = std(a); return sd > 0 ? mean(a) / sd * Math.sqrt(TRADING_DAYS_PER_YEAR) : 0; };
  res.sharpe = sharpe(rets); res.indexSharpe = sharpe(irets);
  res.maxDD = maxDD(res.equity); res.indexMaxDD = maxDD(res.indexEq);
  res.totalReturn = eq - 1; res.indexReturn = idx - 1;
  return res;
}
