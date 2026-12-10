/**
 * Actions that change the dataset or re-run the analysis, then re-render.
 */
import { addFeedItem, addDocument } from '../loader.js';
import { run } from '../engine.js';
import { MARKET_SHOCKS } from '../shocks.js';
import { state, $, coOf, sourceOf } from './state.js';
import { render } from './render.js';

/** Forecast changes smaller than this are rounding noise, not moves. */
const EPSILON = 1e-9;
/** Characters of an untitled item shown in the "what changed" box. */
const UNTITLED_PREVIEW_CHARS = 80;
/** Delay before a download's object URL is released, in milliseconds. */
const REVOKE_DELAY_MS = 1000;

/**
 * Re-run the analysis and announce the result. When only latest-day items were added, the walk-forward backtest is reused.
 * @param {string[]|null} addedIds ids of items just added, or null for a plain re-run
 * @param {boolean} reuse reuse the previous backtest
 * @returns {void}
 */
export function rerun(addedIds, reuse) {
  const before = {};
  if (state.result) state.result.forecasts.forEach((f) => { before[f.company] = f.p; });
  const prev = state.result;
  state.result = run(state.ds, reuse && prev ? { backtest: prev.backtest } : {});
  const r = state.result;
  if (addedIds) {
    const moves = r.forecasts.filter((f) => before[f.company] != null && Math.abs(f.p - before[f.company]) > EPSILON).map((f) => ({ id: f.company, before: before[f.company], after: f.p })).sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before));
    const verdicts = addedIds.map((id) => { const v = r.skeptic.verdicts[id], s = sourceOf(id); return { status: v && v.status === 'quarantined' ? 'quarantined' : 'accepted', title: s ? (s.title || s.full.slice(0, UNTITLED_PREVIEW_CHARS)) : id, reason: v && v.reasons && v.reasons[0] ? [...new Set(v.reasons.map((x) => x.text))].join(' ') : '' }; });
    state.changes = { moves, verdicts };
    const q = verdicts.filter((v) => v.status === 'quarantined').length;
    $('status').textContent = `Re-run complete in ${r.ms} ms. ${verdicts.length} item(s) added: ${q} quarantined, ${verdicts.length - q} accepted. ${moves.length} forecast(s) moved.`;
  } else {
    $('status').textContent = `Analysis complete in ${r.ms} ms: ${r.forecasts.length} forecasts, ${r.skeptic.quarantine.length} item(s) quarantined, ${r.citationCheck.ok} of ${r.citationCheck.total} claims traced to a source.`;
  }
  render();
}

/**
 * Add feed items or documents (replacing any with the same id) and re-run.
 * @param {object[]} items raw records; kind "doc" adds a document, anything else a feed item
 * @returns {void}
 */
export function addItems(items) {
  const ids = [];
  items.forEach((it) => {
    const gone = (list) => { const i = list.findIndex((x) => x.id === it.id); if (i >= 0) list.splice(i, 1); };
    if (it.id) { gone(state.ds.feed); gone(state.ds.docs); }
    ids.push((it.kind === 'doc' ? addDocument(state.ds, it) : addFeedItem(state.ds, it)).id);
  });
  rerun(ids, true);
}

/**
 * Add one scripted Market Shock test.
 * @param {string} id shock id from MARKET_SHOCKS
 * @param {string} [target] company id; defaults to the selected company
 * @returns {void}
 */
export function applyShock(id, target) {
  const shock = MARKET_SHOCKS.find((s) => s.id === id), co = coOf(target || state.company) || state.ds.companies[0];
  if (shock) addItems(shock.build(co));
}

/**
 * Offer an object to the user as a JSON file.
 * @param {string} name file name
 * @param {object} obj serialisable content
 * @returns {void}
 */
export function download(name, obj) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), REVOKE_DELAY_MS);
}
