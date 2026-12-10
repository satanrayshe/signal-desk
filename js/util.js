/** Small numeric helpers shared by every module. Pure functions only. */

/** Forecast horizon in trading days (about 4 weeks). */
export const HORIZON = 20;
/** Prior shrink factor applied to the judge's raw probability. */
export const DEFAULT_SHRINK = 0.6;
/** Trading days in a year, used to annualise volatility and Sharpe ratios. */
export const TRADING_DAYS_PER_YEAR = 252;

/**
 * Limit a number to a closed range.
 * @param {number} x value
 * @param {number} a lower bound
 * @param {number} b upper bound
 * @returns {number} x, or the nearer bound when x is outside [a, b]
 */
export function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

/**
 * Logistic function: log-odds to probability.
 * @param {number} x log-odds
 * @returns {number} probability in (0, 1)
 */
export function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }

/**
 * Arithmetic mean.
 * @param {number[]} a values
 * @returns {number} the mean, or 0 for an empty list
 */
export function mean(a) { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0; }

/**
 * Sample standard deviation.
 * @param {number[]} a values
 * @returns {number} the standard deviation, or 0 with fewer than two values
 */
export function std(a) {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
}

/**
 * Format a fraction as a percentage string.
 * @param {number} x fraction, e.g. 0.123
 * @param {number} [d=1] decimal places
 * @returns {string} e.g. "12.3%"
 */
export function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d) + '%'; }
