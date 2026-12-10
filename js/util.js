/** Small numeric helpers shared by every module. Pure functions only. */

/** Forecast horizon in trading days (about 4 weeks). */
export const HORIZON = 20;
/** Prior shrink factor applied to the judge's raw probability. */
export const DEFAULT_SHRINK = 0.6;

export function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
export function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }
export function mean(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : 0; }
export function std(a) { if (a.length < 2) return 0; var m = mean(a); return Math.sqrt(a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / (a.length - 1)); }
export function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d) + '%'; }
