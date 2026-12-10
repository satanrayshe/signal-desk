/**
 * HTML fragments shared by more than one tab: citation chips, charts, the Market Shock
 * panel and the "what changed" box.
 */
import { MARKET_SHOCKS } from '../shocks.js';
import { state, sourceOf, registerCite } from './state.js';
import { esc, pc } from './format.js';

/** Probability bar: width in pixels, and the distance from 50% that fills half of it. */
const BAR_WIDTH = 120;
const BAR_FULL_SCALE = 0.10;
/** Line chart: default size and inner padding, in pixels. */
const CHART_WIDTH = 560;
const CHART_HEIGHT = 170;
const CHART_PAD = 6;
/** Forecast moves listed after a re-run. */
const MAX_MOVES_SHOWN = 8;

/**
 * Button that opens the source drawer for one citation.
 * @param {object} cite citation from a claim
 * @returns {string} HTML
 */
export function citeChip(cite) {
  const n = registerCite(cite);
  let label;
  if (cite.origin === 'data') {
    label = cite.doc + (cite.date ? ' @ ' + cite.date : '');
  } else {
    const s = sourceOf(cite.doc);
    label = (s && s.source ? s.source : cite.doc) + (s && s.date ? ', ' + String(s.date).slice(0, 10) : '');
  }
  return `<button type="button" class="cite" data-cite="${n}" aria-label="Open source: ${esc(label)}">${esc(label)}</button>`;
}

/**
 * Bar showing distance from 50%. Full half-width is 10 percentage points.
 * @param {number} p probability
 * @returns {string} SVG markup with a text alternative
 */
export function probBar(p) {
  const w = BAR_WIDTH, half = w / 2, d = Math.max(-half, Math.min(half, (p - 0.5) / BAR_FULL_SCALE * half));
  const x = d >= 0 ? half : half + d;
  return `<svg width="${w}" height="12" role="img" aria-label="${pc(p)} chance to beat the index"><rect class="bar-track" width="${w}" height="12" rx="2"/><rect class="${d >= 0 ? 'bar-up' : 'bar-down'}" x="${x.toFixed(1)}" width="${Math.abs(d).toFixed(1)}" height="12"/><line class="bar-mid" x1="${half}" x2="${half}" y1="0" y2="12"/></svg>`;
}

/**
 * Two series on one line chart, sharing a vertical scale.
 * @param {number[]} a main series
 * @param {number[]} b comparison series
 * @param {string} label text alternative
 * @param {number} [w] width in pixels
 * @param {number} [h] height in pixels
 * @returns {string} SVG markup
 */
export function lineChart(a, b, label, w = CHART_WIDTH, h = CHART_HEIGHT) {
  const all = a.concat(b), lo = Math.min(...all), hi = Math.max(...all), pad = CHART_PAD;
  const path = (v) => v.map((y, i) => (i ? 'L' : 'M') + (pad + i * (w - 2 * pad) / Math.max(v.length - 1, 1)).toFixed(1) + ' ' + (h - pad - (y - lo) / (hi - lo || 1) * (h - 2 * pad)).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title><line class="axis" x1="${pad}" x2="${w - pad}" y1="${h - pad}" y2="${h - pad}"/><path class="ln-b" d="${path(b)}"/><path class="ln-a" d="${path(a)}"/></svg>`;
}

/**
 * Market Shock test buttons with the target-company picker.
 * @returns {string} HTML
 */
export function shockPanel() {
  const opts = state.ds.companies.map((c) => `<option value="${esc(c.id)}"${c.id === state.company ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  return `<div class="card shock"><h2>Market Shock tests</h2>
    <p class="small muted">One click adds a scripted, clearly labelled test item to the feed and re-runs the analysis. Test items are not market facts.</p>
    <div class="field"><label for="shock-target">Target company for the fake claim, poisoned document and hype burst</label>
    <select id="shock-target" data-role="target">${opts}</select></div>
    ${MARKET_SHOCKS.map((s) => `<button type="button" data-shock="${s.id}">${esc(s.label)}</button>`).join('')}
    <button type="button" data-action="reset">Remove test items</button></div>`;
}

/**
 * Summary of the last re-run: verdicts on the added items and the forecasts that moved.
 * @returns {string} HTML, or an empty string when nothing was added
 */
export function changesBox() {
  const ch = state.changes;
  if (!ch) return '';
  const rows = ch.moves.slice(0, MAX_MOVES_SHOWN).map((m) => `<li><button type="button" class="link" data-company="${esc(m.id)}">${esc(m.id)}</button>: ${pc(m.before, 2)} to ${pc(m.after, 2)} <span class="${m.after >= m.before ? 'pos' : 'neg'}">(${m.after >= m.before ? '+' : ''}${((m.after - m.before) * 100).toFixed(2)} points)</span></li>`).join('');
  const verdicts = ch.verdicts.map((v) => `<li><span class="pill ${v.status === 'quarantined' ? 'q' : 'ok'}">${v.status}</span> ${esc(v.title)}${v.reason ? `<div class="reason">${esc(v.reason)}</div>` : ''}</li>`).join('');
  return `<div class="changes"><h2>What changed in the last re-run</h2>
    <ul class="list">${verdicts}</ul>
    <p><b>${ch.moves.length}</b> of ${state.result.forecasts.length} forecasts moved.${ch.moves.length ? '' : ' Quarantined items have exactly zero effect on any forecast.'}</p>
    ${rows ? `<ul class="list">${rows}</ul>` : ''}</div>`;
}
