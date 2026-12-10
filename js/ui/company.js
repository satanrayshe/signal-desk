/**
 * Forecast and debate tab: one company's forecast, the agents' claims with their
 * citations, and the Judge's arithmetic.
 */
import { summary } from '../explain.js';
import { rateSensitivity } from '../agents/macro.js';
import { state, fcOf, sourceOf } from './state.js';
import { esc, pc, sg } from './format.js';
import { citeChip, lineChart } from './components.js';

/** Trading days shown on the price chart, and the look-back of the price citation. */
const CHART_DAYS = 120;
const PRICE_CITE_DAYS = 60;
/** Characters of an untitled item shown in place of its title. */
const UNTITLED_PREVIEW_CHARS = 80;

/**
 * One agent's claims, each with its weight, citation chip and quoted evidence.
 * @param {object[]} list claims
 * @returns {string} HTML
 */
function claimList(list) {
  if (!list.length) return '<p class="small muted">No supported claims.</p>';
  return '<ul>' + list.map((c) => `<li><b class="${c.w >= 0 ? 'pos' : 'neg'}">${sg(c.w)}</b> ${esc(state.lang === 'hi' ? c.hi : c.en)} ${citeChip(c.cite)}<div class="small muted">"${esc(c.cite.quote)}"</div></li>`).join('') + '</ul>';
}

/**
 * Render the Forecast and debate tab for the selected company.
 * @returns {string} HTML
 */
export function renderCompany() {
  const f = fcOf(state.company), ds = state.ds, sk = state.result.skeptic;
  if (!f) return '<p>No company selected.</p>';
  const opts = ds.companies.map((c) => `<option value="${esc(c.id)}"${c.id === f.company ? ' selected' : ''}>${esc(c.name)} (${esc(c.id)})</option>`).join('');
  const P = Math.round(Math.max(f.p, 1 - f.p) * 100);
  const lines = summary(f, state.lang);
  const n = ds.dates.length, from = Math.max(n - CHART_DAYS, 0), c = ds.prices[f.company].close;
  const a = c.slice(from).map((x) => x / c[from] * 100), b = ds.index.slice(from).map((x) => x / ds.index[from] * 100);
  const about = (it) => it && (it.origin === 'doc' ? it.company === f.company : it.companies.indexOf(f.company) >= 0);
  const acc = sk.accepted.filter((v) => about(sourceOf(v.id))).length;
  const quar = sk.quarantine.filter((v) => about(sourceOf(v.id)));
  const top = f.bull[0], topBear = f.bear[0];
  return `<div class="row"><div class="field"><label for="company-select">Company</label><select id="company-select">${opts}</select></div></div>
  <p class="headline">${P}% to ${f.p >= 0.5 ? 'beat' : 'trail'} the NIFTY 50 in 4 weeks</p>
  <div class="grid g2e">
    <div class="col-b">
      <div class="card">
        <p class="muted small">${esc(f.name)} (${esc(f.company)}), ${esc(f.sector)}. Probability of beating the index: ${pc(f.p, 2)}. As of ${esc(f.asOf)}. An estimate for learning, not a recommendation.</p>
        <div class="plain" lang="${state.lang}"><h3>${state.lang === 'hi' ? 'सरल भाषा में' : 'In plain words'}</h3><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>
        <details><summary>Optional: reword with Gemini (your own key)</summary>
          <div class="field"><label for="gemini-key">Gemini API key. Held in memory for this tab only, never stored or sent anywhere except Google.</label>
          <input type="password" id="gemini-key" autocomplete="off" value="${esc(state.apiKey)}"></div>
          <p><button type="button" data-action="gemini">Reword the summary</button></p>
          <p id="gemini-out" class="small" aria-live="polite"></p></details></div>
      <div class="card"><h2>Price against the index, last ${a.length} trading days</h2>
        ${lineChart(a, b, `${f.company} rebased to 100 ended at ${a[a.length - 1].toFixed(1)}; NIFTY 50 ended at ${b[b.length - 1].toFixed(1)}`)}
        <p class="legend"><span><i class="sw"></i>${esc(f.company)} ${a[a.length - 1].toFixed(1)}</span><span><i class="sw b"></i>NIFTY 50 ${b[b.length - 1].toFixed(1)}</span><span class="muted">both start at 100</span></p>
        <p class="small muted">60-day return ${pc(f.features.r60)} vs index ${pc(f.features.m60)}; volatility ${pc(f.features.vol, 0)} a year; beta ${f.features.beta.toFixed(2)}. ${citeChip({ doc: ds.priceFile, origin: 'data', company: f.company, from: Math.max(f.features.T - PRICE_CITE_DAYS, 0), to: f.features.T, date: f.asOf, quote: 'price rows' })}</p></div>
    </div>
    <div class="card col-a"><h2>The debate</h2>
      <div class="agent bull"><h3>Bull: the case for (${sg(f.scores.bull)})</h3>${claimList(f.bull)}</div>
      <div class="agent bear"><h3>Bear: the case against (${sg(f.scores.bear)})</h3>${topBear && top ? `<p class="small">Reply to the Bull's best point (${esc(top.en)}): ${esc(topBear.en)}.</p>` : ''}${claimList(f.bear)}</div>
      <div class="agent macro"><h3>Macro: interest rates and the economy (${sg(f.scores.macro)})</h3><p class="small muted">Rate sensitivity assumed for ${esc(f.sector)}: ${rateSensitivity(f.sector)} (negative means hikes hurt).</p>${claimList(f.macro)}</div>
      <div class="agent skeptic"><h3>Skeptic: what can be trusted</h3>
        <p class="small">${acc} feed items about this company passed the checks. ${quar.length} were quarantined and given zero weight.</p>
        ${f.skepticNotes.map((x) => `<p class="small">${esc(state.lang === 'hi' ? x.hi : x.en)}</p>`).join('')}
        ${quar.map((v) => { const it = sourceOf(v.id); return `<div class="small"><span class="pill q">quarantined</span> ${esc(it.title || it.full.slice(0, UNTITLED_PREVIEW_CHARS))}<div class="reason">${esc(v.reasons[0].text)}</div></div>`; }).join('')}
        ${quar.length ? '<p><button type="button" class="link" data-tab="feed">See the quarantine</button></p>' : ''}</div>
      <div class="agent judge"><h3>Judge: the verdict</h3>
        <p class="small">Bull ${sg(f.scores.bull)} + Bear ${sg(f.scores.bear)} + Macro ${sg(f.scores.macro)} = ${sg(f.logit)} in log-odds, which is ${pc(f.pRaw)} before calibration. The agents disagree by ${pc(f.conflict, 0)}, and history says to trust the raw view only ${pc(f.shrinkUsed, 0)} of the way, so the committed forecast is <b>${pc(f.p, 2)}</b>.</p>
        <p class="small muted">What would change the verdict: a new result or official notice, a policy-rate decision, or a sustained move against the index.</p></div>
    </div>
  </div>`;
}
