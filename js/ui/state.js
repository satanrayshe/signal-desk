/**
 * Shared UI state and lookups into the loaded dataset. Every other UI module reads and
 * writes this one object, so there is a single place to see what the page remembers.
 */

/** What the page remembers between renders. Nothing here is persisted. */
export const state = { ds: null, result: null, tab: 'dashboard', company: null, lang: 'en', changes: null, cites: [], apiKey: '', drawerReturn: null };

/** Tab ids, in display order. Each has a #tab-<id> button and a #panel-<id> section. */
export const TABS = ['dashboard', 'company', 'feed', 'portfolio', 'learn'];

/**
 * Shorthand for document.getElementById.
 * @param {string} id element id
 * @returns {HTMLElement|null} the element
 */
export const $ = (id) => document.getElementById(id);

/**
 * Company record by id.
 * @param {string} id company id
 * @returns {object|undefined} the company
 */
export const coOf = (id) => state.ds.companies.find((c) => c.id === id);

/**
 * Current forecast for a company.
 * @param {string} id company id
 * @returns {object|undefined} the forecast
 */
export const fcOf = (id) => state.result.forecasts.find((f) => f.company === id);

/**
 * Feed item, document or macro record by id.
 * @param {string} id record id
 * @returns {object|undefined} the record
 */
export function sourceOf(id) {
  const ds = state.ds;
  return ds.feed.find((x) => x.id === id) || ds.docs.find((x) => x.id === id) || ds.macro.find((x) => x.id === id);
}

/**
 * Remember a citation for the current render so that its chip can open it later.
 * @param {object} cite citation
 * @returns {number} index used as the chip's data-cite value
 */
export function registerCite(cite) {
  state.cites.push(cite);
  return state.cites.length - 1;
}
