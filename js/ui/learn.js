/**
 * Learn and data tab: glossary, the data in use, the folder picker and the calibration table.
 */
import { state } from './state.js';
import { STRINGS } from './strings.js';
import { esc, pc } from './format.js';

/**
 * Render the Learn and data tab.
 * @returns {string} HTML
 */
export function renderLearn() {
  const ds = state.ds, bt = state.result.backtest, t = STRINGS[state.lang];
  const rel = (bt.reliability || []).filter((b) => b.n).map((b) => `<tr><th scope="row">${esc(b.range)}</th><td class="num">${b.n}</td><td class="num">${pc(b.forecast)}</td><td class="num">${pc(b.actual)}</td></tr>`).join('');
  return `<div class="grid g2e">
    <div class="card" lang="${state.lang}"><h2>${state.lang === 'hi' ? 'पहली बार निवेश करने वालों के लिए' : 'New to investing? Start here'}</h2>
      <dl>${t.glossary.map((g) => `<dt><b>${esc(g[0])}</b></dt><dd>${esc(g[1])}</dd>`).join('')}</dl>
      <p><b>${esc(t.guard)}</b></p></div>
    <div><div class="card"><h2>Data in use</h2>
      <p>${esc(ds.label)}${ds.synthetic ? ' <span class="pill test">synthetic sample data</span>' : ''}. ${ds.companies.length} companies, ${ds.dates.length} trading days (${esc(ds.dates[0])} to ${esc(ds.dates[ds.dates.length - 1])}), ${ds.feed.length} feed items, ${ds.docs.length} documents.</p>
      <p class="small">Prices and fundamentals: ${esc(ds.sources ? ds.sources.prices : 'local files')} (${esc(ds.priceFile)}). Headlines: ${esc(ds.sources ? ds.sources.news : 'local files')}. Index: ${esc(ds.indexSource)}. Fetched at ${esc(ds.fetchedAt || 'unknown')}.</p>
      ${ds.warnings.length ? `<p class="small reason">Loader notes: ${esc(ds.warnings.join('; '))}</p>` : ''}
      <div class="field"><label for="folder">Load another dataset folder from your computer (prices, companies, feed, docs). Files stay in your browser.</label><input type="file" id="folder" webkitdirectory multiple></div></div>
    <div class="card"><h2>How well calibrated is the Judge?</h2>
      <p class="small">Walk-forward test: every 10 trading days the desk forecast each stock using only earlier data, then the real 4-week outcome was checked. Brier score ${bt.brier == null ? 'n/a' : bt.brier.toFixed(4)} on ${bt.samples.length} forecasts; a constant 50% scores 0.2500. Best-fitting shrink ${bt.fitted == null ? 'n/a' : bt.fitted.toFixed(2)}, blended with a prior to ${state.result.shrink}.</p>
      <table><thead><tr><th scope="col">Forecast bucket</th><th scope="col" class="num">Count</th><th scope="col" class="num">Average forecast</th><th scope="col" class="num">Actually beat</th></tr></thead><tbody>${rel}</tbody></table></div>
    <div class="card"><h2>How it works</h2><ol class="list small"><li>The Skeptic screens every item: prompt-injection patterns, copy-paste bursts, promotional language, and serious claims with no official or independent support are quarantined.</li><li>Bull and Bear build their cases only from what survived, each claim tied to a passage or data rows.</li><li>Macro maps policy-rate moves to each sector.</li><li>The Judge adds the weights, converts to a probability and shrinks it toward 50%.</li><li>The paper portfolio follows fixed position, sector and drawdown limits.</li></ol><p class="small muted">Everything runs in this page with no model calls, so a re-run costs nothing.</p></div></div>
  </div>`;
}
