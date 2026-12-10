/**
 * Price-derived features for one company as of trading day T.
 */
import { clamp, mean, std } from './util.js';

/* ---------- price features ---------- */

export function priceFeatures(ds, id, T) {
  var c = ds.prices[id].close, v = ds.prices[id].volume, ix = ds.index;
  function ret(a, k) { var s = Math.max(T - k, 0); return a[s] > 0 ? a[T] / a[s] - 1 : 0; }
  var rs = [], ms = [];
  for (var t = Math.max(T - 59, 1); t <= T; t++) { rs.push(c[t] / c[t - 1] - 1); ms.push(ix[t] / ix[t - 1] - 1); }
  var mm = mean(ms), mr = mean(rs), cov = 0, vm = 0;
  for (var i = 0; i < rs.length; i++) { cov += (rs[i] - mr) * (ms[i] - mm); vm += (ms[i] - mm) * (ms[i] - mm); }
  var beta = vm > 0 ? clamp(cov / vm, 0.2, 2.5) : 1;
  var v5 = [], v60 = [];
  for (t = Math.max(T - 64, 0); t <= T; t++) { if (isFinite(v[t])) (t > T - 5 ? v5 : v60).push(v[t]); }
  return {
    T: T, last: c[T],
    r20: ret(c, 20), r60: ret(c, 60), m20: ret(ix, 20), m60: ret(ix, 60),
    rel20: ret(c, 20) - ret(ix, 20), rel60: ret(c, 60) - ret(ix, 60),
    vol: Math.max(std(rs.slice(-20)) * Math.sqrt(252), 0.05), beta: beta,
    volSpike: v5.length && v60.length && mean(v60) > 0 ? mean(v5) / mean(v60) : 1
  };
}

export function priceCite(ds, id, T, k, quote) {
  var s = Math.max(T - k, 0);
  return { doc: ds.priceFile || 'prices', origin: 'data', date: ds.dates[T], company: id, from: s, to: T, quote: quote };
}
