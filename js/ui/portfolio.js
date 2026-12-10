/**
 * Paper portfolio tab: holdings, sector limits, stress tests and the walk-forward path.
 */
import { LIMITS } from '../portfolio.js';
import { state } from './state.js';
import { esc, pc } from './format.js';
import { lineChart } from './components.js';

/** Size of the walk-forward chart, in pixels. */
const CHART_WIDTH = 620;
const CHART_HEIGHT = 180;
/** Tolerance when comparing a sector weight with its limit. */
const EPSILON = 1e-9;

/**
 * Render the Paper portfolio tab.
 * @returns {string} HTML
 */
export function renderPortfolio() {
  const r = state.result, p = r.portfolio, bt = r.backtest;
  const rows = p.positions.map((x) => `<tr><th scope="row"><button type="button" class="link" data-company="${esc(x.company)}">${esc(x.name)}</button></th><td>${esc(x.sector)}</td><td class="num"><b>${pc(x.weight)}</b></td><td class="num">${pc(x.probability)}</td><td class="num">${pc(x.vol, 0)}</td><td class="num">${x.beta.toFixed(2)}</td></tr>`).join('');
  const secs = Object.keys(p.sectors).map((s) => `<tr><th scope="row">${esc(s)}</th><td class="num">${pc(p.sectors[s])}</td><td class="num">${pc(LIMITS.maxSector, 0)}</td><td>${p.sectors[s] <= LIMITS.maxSector + EPSILON ? '<span class="pill ok">within limit</span>' : '<span class="pill q">over</span>'}</td></tr>`).join('');
  const stress = p.stress.map((s) => `<tr><th scope="row">${esc(s.name)}</th><td class="small muted">${esc(s.assumption)}</td><td class="num neg"><b>${pc(s.pnl, 2)}</b></td><td>${s.breachesStop ? '<span class="pill q">would hit the 8% stop</span>' : '<span class="pill ok">inside the 8% stop</span>'}</td></tr>`).join('');
  const chart = bt.equity.length ? lineChart(bt.equity.map((x) => x * 100), bt.indexEq.map((x) => x * 100), `Paper portfolio ended at ${(bt.equity[bt.equity.length - 1] * 100).toFixed(1)} and NIFTY 50 at ${(bt.indexEq[bt.indexEq.length - 1] * 100).toFixed(1)}, both starting at 100`, CHART_WIDTH, CHART_HEIGHT) : '<p class="muted">Not enough history.</p>';
  return `<div class="stats">
    <div class="stat"><b>${pc(p.invested, 0)}</b><span>invested, ${pc(p.cash, 0)} cash</span></div>
    <div class="stat"><b>${p.positions.length}</b><span>holdings, max ${pc(LIMITS.maxPosition, 0)} each</span></div>
    <div class="stat"><b>${bt.sharpe == null ? 'n/a' : bt.sharpe.toFixed(2)}</b><span>Sharpe, walk-forward (index ${bt.indexSharpe == null ? 'n/a' : bt.indexSharpe.toFixed(2)})</span></div>
    <div class="stat"><b>${bt.maxDD == null ? 'n/a' : pc(bt.maxDD)}</b><span>max drawdown (index ${bt.indexMaxDD == null ? 'n/a' : pc(bt.indexMaxDD)})</span></div>
    <div class="stat"><b>${bt.stops}</b><span>times the ${pc(LIMITS.drawdownStop, 0)} drawdown stop fired</span></div>
  </div>
  <div class="grid g2e">
    <div class="card"><h2>Paper holdings (long only, no real money)</h2>
      <table><thead><tr><th scope="col">Company</th><th scope="col">Sector</th><th scope="col" class="num">Weight</th><th scope="col" class="num">P(beat)</th><th scope="col" class="num">Volatility</th><th scope="col" class="num">Beta</th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">No stock clears the minimum probability, so the paper portfolio is fully in cash.</td></tr>'}</tbody></table>
      <p class="small muted">Rules: only stocks at or above ${pc(LIMITS.minProb)} probability; weight grows with the edge and shrinks with volatility; at most ${pc(LIMITS.maxPosition, 0)} per stock, ${pc(LIMITS.maxSector, 0)} per sector and ${pc(LIMITS.maxInvested, 0)} invested. Total exposure is scaled by conviction (now ${pc(p.conviction, 0)} of the maximum): when the calibrated edge is small, most of the portfolio stays in cash.</p>
      <h3>Sector limits</h3><table><thead><tr><th scope="col">Sector</th><th scope="col" class="num">Weight</th><th scope="col" class="num">Limit</th><th scope="col">Status</th></tr></thead><tbody>${secs}</tbody></table>
      <p><button type="button" data-action="export-forecasts">Download forecasts.json</button> <button type="button" data-action="export-portfolio">Download portfolio.json</button></p></div>
    <div><div class="card"><h2>Stress tests on today's holdings</h2>
      <table><thead><tr><th scope="col">Scenario</th><th scope="col">Assumption</th><th scope="col" class="num">Portfolio</th><th scope="col">Against the stop</th></tr></thead><tbody>${stress}</tbody></table></div>
      <div class="card"><h2>Walk-forward test on the snapshot history</h2>${chart}
      <p class="legend"><span><i class="sw"></i>paper portfolio ${bt.totalReturn == null ? '' : pc(bt.totalReturn)}</span><span><i class="sw b"></i>NIFTY 50 ${bt.indexReturn == null ? '' : pc(bt.indexReturn)}</span></p>
      <p class="small muted">${esc(bt.days[0] || '')} to ${esc(bt.days[bt.days.length - 1] || '')}. Rebalanced every 20 trading days using only data available on that day. If the portfolio falls ${pc(LIMITS.drawdownStop, 0)} from its peak it moves to cash until the next rebalance. Risk-free rate taken as zero. Simulated results on a short window; they do not predict future returns.</p></div></div>
  </div>`;
}
