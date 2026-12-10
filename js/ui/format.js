/**
 * Pure formatting helpers. All text that comes from the dataset or from a user-added item
 * goes through esc() before it reaches the DOM.
 */

/** Zero-width and other invisible characters, the same set the Skeptic screens for. */
const INVISIBLE = /[\u200b-\u200f\u2060-\u2064\ufeff\u00ad]/g;

/**
 * Escape untrusted text for HTML.
 * @param {*} s text; null and undefined become an empty string
 * @returns {string} text safe to place in element content or a quoted attribute
 */
export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Escape text and make invisible characters visible, so a reader can see what was hidden.
 * @param {string} s untrusted text
 * @returns {string} HTML with each invisible character replaced by a marker
 */
export function reveal(s) {
  return esc(s).replace(INVISIBLE, '<mark title="invisible character">[hidden char]</mark>');
}

/**
 * Allow only http and https links.
 * @param {string} u untrusted URL
 * @returns {string} the URL, or an empty string when it is not http(s)
 */
export const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

/**
 * Format a fraction as a percentage.
 * @param {number} x fraction, e.g. 0.123
 * @param {number} [d=1] decimal places
 * @returns {string} e.g. "12.3%"
 */
export const pc = (x, d = 1) => (x * 100).toFixed(d) + '%';

/**
 * Format a score with an explicit sign.
 * @param {number} x score
 * @returns {string} e.g. "+0.25"
 */
export const sg = (x) => (x >= 0 ? '+' : '') + x.toFixed(2);
