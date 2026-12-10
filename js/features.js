/**
 * Price-derived features for one company as of trading day T.
 */
import { clamp, mean, std, TRADING_DAYS_PER_YEAR } from './util.js';

/** Return windows in trading days. */
const SHORT_WINDOW = 20;
const LONG_WINDOW = 60;
/** Recent days whose volume is compared with the earlier part of the volume window. */
const VOLUME_RECENT_DAYS = 5;
const VOLUME_WINDOW = 64;
/** Beta is kept inside this band so a noisy estimate cannot dominate the stress tests. */
const BETA_MIN = 0.2;
const BETA_MAX = 2.5;
/** Floor on annualised volatility. */
const MIN_VOL = 0.05;

/**
 * Returns, relative strength, volatility, beta and volume spike for one company.
 * @param {object} ds dataset from loader.buildDataset
 * @param {string} id company id
 * @param {number} T index of the trading day to compute as of
 * @returns {object} { T, last, r20, r60, m20, m60, rel20, rel60, vol, beta, volSpike }
 */
export function priceFeatures(ds, id, T) {
  const c = ds.prices[id].close, v = ds.prices[id].volume, ix = ds.index;
  const ret = (a, k) => { const s = Math.max(T - k, 0); return a[s] > 0 ? a[T] / a[s] - 1 : 0; };
  const rs = [], ms = [];
  for (let t = Math.max(T - (LONG_WINDOW - 1), 1); t <= T; t++) { rs.push(c[t] / c[t - 1] - 1); ms.push(ix[t] / ix[t - 1] - 1); }
  const mm = mean(ms), mr = mean(rs);
  let cov = 0, vm = 0;
  for (let i = 0; i < rs.length; i++) { cov += (rs[i] - mr) * (ms[i] - mm); vm += (ms[i] - mm) * (ms[i] - mm); }
  const beta = vm > 0 ? clamp(cov / vm, BETA_MIN, BETA_MAX) : 1;
  const v5 = [], v60 = [];
  for (let t = Math.max(T - VOLUME_WINDOW, 0); t <= T; t++) { if (isFinite(v[t])) (t > T - VOLUME_RECENT_DAYS ? v5 : v60).push(v[t]); }
  return {
    T, last: c[T],
    r20: ret(c, SHORT_WINDOW), r60: ret(c, LONG_WINDOW), m20: ret(ix, SHORT_WINDOW), m60: ret(ix, LONG_WINDOW),
    rel20: ret(c, SHORT_WINDOW) - ret(ix, SHORT_WINDOW), rel60: ret(c, LONG_WINDOW) - ret(ix, LONG_WINDOW),
    vol: Math.max(std(rs.slice(-SHORT_WINDOW)) * Math.sqrt(TRADING_DAYS_PER_YEAR), MIN_VOL), beta,
    volSpike: v5.length && v60.length && mean(v60) > 0 ? mean(v5) / mean(v60) : 1
  };
}

/**
 * Citation for a claim computed from price rows.
 * @param {object} ds dataset
 * @param {string} id company id
 * @param {number} T last trading-day index of the cited range
 * @param {number} k number of trading days the range looks back
 * @param {string} quote the computed figures, shown as the quoted evidence
 * @returns {object} data citation { doc, origin, date, company, from, to, quote }
 */
export function priceCite(ds, id, T, k, quote) {
  const s = Math.max(T - k, 0);
  return { doc: ds.priceFile || 'prices', origin: 'data', date: ds.dates[T], company: id, from: s, to: T, quote };
}
