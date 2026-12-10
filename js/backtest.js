/**
 * Walk-forward backtest: Brier calibration of the judge and the paper-portfolio path.
 */
import { clamp, mean, std, HORIZON, DEFAULT_SHRINK } from './util.js';
import { LIMITS } from './portfolio.js';

/* ---------- walk-forward backtest: Brier calibration and portfolio path ---------- */

export function backtest(ds, analyze) {
  var n = ds.dates.length, T = n - 1;
  var res = { checkpoints: [], samples: [], brier: null, baseline: 0.25, shrink: DEFAULT_SHRINK, equity: [], indexEq: [], days: [], sharpe: null, maxDD: null, indexSharpe: null, indexMaxDD: null, stops: 0 };
  if (n < 60) { res.note = 'Fewer than 60 trading days: not enough history for a walk-forward test.'; return res; }
  var start = Math.min(60, Math.max(40, Math.floor(n / 2)));
  // calibration samples every 10 days where the 4-week outcome is already known
  for (var t = start; t + HORIZON <= T; t += 10) {
    var run = analyze(ds, { asOf: t, shrink: 1 });
    run.forecasts.forEach(function (f) {
      var c = ds.prices[f.company].close, rel = (c[t + HORIZON] / c[t] - 1) - (ds.index[t + HORIZON] / ds.index[t] - 1);
      res.samples.push({ t: t, company: f.company, pRaw: f.pRaw, base: f.shrinkUsed, outcome: rel > 0 ? 1 : 0 });
    });
    res.checkpoints.push(ds.dates[t]);
  }
  function brierFor(s) {
    return mean(res.samples.map(function (x) { var p = clamp(0.5 + s * x.base * (x.pRaw - 0.5), 0.15, 0.85); return (p - x.outcome) * (p - x.outcome); }));
  }
  if (res.samples.length) {
    var best = DEFAULT_SHRINK, bestB = Infinity;
    for (var s = 0.1; s <= 1.0001; s += 0.05) { var b = brierFor(s); if (b < bestB) { bestB = b; best = s; } }
    // blend the fitted shrink with the prior so a small sample cannot make the desk overconfident
    var k = res.samples.length;
    res.shrink = Math.round(((k * best + 40 * DEFAULT_SHRINK) / (k + 40)) * 100) / 100;
    res.brier = brierFor(res.shrink);
    res.fitted = best;
    var buckets = [[0, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 1.01]];
    res.reliability = buckets.map(function (bk) {
      var xs = res.samples.map(function (x) { return { p: clamp(0.5 + res.shrink * x.base * (x.pRaw - 0.5), 0.15, 0.85), o: x.outcome }; }).filter(function (x) { return x.p >= bk[0] && x.p < bk[1]; });
      return { range: Math.round(bk[0] * 100) + '-' + Math.min(100, Math.round(bk[1] * 100)) + '%', n: xs.length, forecast: xs.length ? mean(xs.map(function (x) { return x.p; })) : null, actual: xs.length ? mean(xs.map(function (x) { return x.o; })) : null };
    });
  }
  // portfolio path: rebalance every 20 days, hold, apply the drawdown stop
  var eq = 1, peak = 1, idx = 1, rets = [], irets = [], weights = {}, stopped = false;
  for (t = start; t < T; t++) {
    if ((t - start) % HORIZON === 0) {
      var pf = analyze(ds, { asOf: t, shrink: res.shrink }).portfolio;
      weights = {}; pf.positions.forEach(function (p) { weights[p.company] = p.weight; });
      if (stopped) peak = eq; // re-arm the stop after a forced exit
      stopped = false;
    }
    var r = 0;
    if (!stopped) Object.keys(weights).forEach(function (id) { var c = ds.prices[id].close; r += weights[id] * (c[t + 1] / c[t] - 1); });
    var ir = ds.index[t + 1] / ds.index[t] - 1;
    eq *= 1 + r; idx *= 1 + ir; rets.push(r); irets.push(ir);
    peak = Math.max(peak, eq);
    if (!stopped && 1 - eq / peak >= LIMITS.drawdownStop) { stopped = true; res.stops++; }
    res.equity.push(eq); res.indexEq.push(idx); res.days.push(ds.dates[t + 1]);
  }
  function maxDD(curve) { var pk = 1, dd = 0; curve.forEach(function (x) { pk = Math.max(pk, x); dd = Math.max(dd, 1 - x / pk); }); return dd; }
  function sharpe(a) { var sd = std(a); return sd > 0 ? mean(a) / sd * Math.sqrt(252) : 0; }
  res.sharpe = sharpe(rets); res.indexSharpe = sharpe(irets);
  res.maxDD = maxDD(res.equity); res.indexMaxDD = maxDD(res.indexEq);
  res.totalReturn = eq - 1; res.indexReturn = idx - 1;
  return res;
}
