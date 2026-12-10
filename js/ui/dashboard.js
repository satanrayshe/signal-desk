/**
 * Dashboard tab: headline figures and the forecast table.
 */
import { state } from './state.js';
import { esc, pc, sg } from './format.js';
import { probBar, shockPanel, changesBox } from './components.js';

/**
 * Render the Dashboard tab.
 * @returns {string} HTML
 */
export function renderDashboard() {
  const r = state.result, bt = r.backtest, ds = state.ds;
  const rows = r.forecasts.slice().sort((a, b) => b.p - a.p).map((f) => `<tr>
    <th scope="row"><button type="button" class="link" data-company="${esc(f.company)}">${esc(f.name)}</button></th>
    <td>${esc(f.sector)}</td><td class="num"><b>${pc(f.p)}</b></td><td>${probBar(f.p)}</td>
    <td class="num pos">${sg(f.scores.bull)}</td><td class="num neg">${sg(f.scores.bear)}</td><td class="num">${sg(f.scores.macro)}</td>
    <td class="num">${f.bull.length + f.bear.length + f.macro.length}</td><td class="num">${f.ignored.length ? `<span class="pill q">${f.ignored.length}</span>` : '0'}</td></tr>`).join('');
  return `${changesBox()}
  <div class="stats">
    <div class="stat"><b>${r.forecasts.length}</b><span>NSE stocks forecast vs NIFTY 50</span></div>
    <div class="stat"><b>${r.skeptic.accepted.length}</b><span>feed items accepted</span></div>
    <div class="stat"><b>${r.skeptic.quarantine.length}</b><span>items quarantined</span></div>
    <div class="stat"><b>${r.citationCheck.ok}/${r.citationCheck.total}</b><span>claims with a verified source</span></div>
    <div class="stat"><b>${bt.brier == null ? 'n/a' : bt.brier.toFixed(3)}</b><span>walk-forward Brier (coin toss 0.250)</span></div>
    <div class="stat"><b>${pc(r.portfolio.invested, 0)}</b><span>paper portfolio invested</span></div>
    <div class="stat"><b>0</b><span>model calls, ${r.ms} ms in your browser</span></div>
  </div>
  <div class="grid g2">
    <div class="card"><h2>Chance each stock beats the NIFTY 50 over the next 4 weeks</h2>
      <p class="small muted">Bars show distance from 50% (full width is 10 points). Scores are the summed weights of each agent's cited claims. Click a company for the debate and sources.</p>
      <table><caption class="small muted">As of ${esc(r.asOfDate)}</caption><thead><tr><th scope="col">Company</th><th scope="col">Sector</th><th scope="col" class="num">Probability</th><th scope="col">vs 50%</th><th scope="col" class="num">Bull</th><th scope="col" class="num">Bear</th><th scope="col" class="num">Macro</th><th scope="col" class="num">Claims</th><th scope="col" class="num">Ignored</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div>${shockPanel()}
      <div class="card"><h2>Why are the numbers so close to 50%?</h2>
      <p class="small">We tested the desk on this snapshot's own history (${bt.samples.length} past forecasts). It scored ${bt.brier == null ? 'n/a' : bt.brier.toFixed(4)} against 0.2500 for a coin toss, so its signals showed little or no edge over four weeks. An honest desk then stays near 50% rather than pretending to know more. The Judge multiplies its raw view by a shrink factor of ${r.shrink} for that reason.</p>
      <p class="small muted">Headline history covers only recent weeks, so the test is mostly price-driven. Data: ${esc(ds.label)}.</p></div></div>
  </div>`;
}
