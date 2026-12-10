/**
 * Browser UI. All text that comes from the dataset or from a user-added item is escaped
 * with esc() before it reaches the DOM. No inline handlers; one delegated listener per event.
 */
import { loadFromUrl, loadFromFileList, addFeedItem, addDocument } from './loader.js';
import { run } from './engine.js';
import { summary, exportForecasts, exportPortfolio } from './explain.js';
import { MARKET_SHOCKS } from './shocks.js';
import { LIMITS } from './portfolio.js';
import { rateSensitivity } from './agents/macro.js';

const state = { ds: null, result: null, tab: 'dashboard', company: null, lang: 'en', changes: null, cites: [], apiKey: '', drawerReturn: null };
const TABS = ['dashboard', 'company', 'feed', 'portfolio', 'learn'];
const $ = (id) => document.getElementById(id);

const T = {
  en: {
    guard: 'Education, not advice. Signal Desk explains how research works using paper trades only. It never tells you to buy or sell, promises no returns, and its forecasts are often wrong. Speak to a SEBI-registered adviser before investing real money.',
    glossary: [
      ['Probability', 'How likely we think something is. 55% means that in 100 similar situations we expect it to happen about 55 times, and not happen 45 times.'],
      ['Beating the index', 'The NIFTY 50 index is the average of 50 large Indian companies. A stock "beats the index" when it does better than that average over the same period.'],
      ['Citation', 'The exact record a claim comes from. Click any blue tag to see the passage or data rows.'],
      ['Quarantine', 'Items we refuse to use: unverified rumours, copy-paste promotion, and text that tries to give the analyst instructions. They have zero effect on forecasts.'],
      ['Paper portfolio', 'A pretend portfolio with no real money, used to practise and to test ideas.'],
      ['Drawdown', 'How far a portfolio has fallen from its highest point. Our rule: step aside to cash if it falls 8%.'],
      ['Sharpe ratio', 'Return earned per unit of bumpiness. Higher is better; below zero means the bumps were not rewarded.'],
      ['Brier score', 'A score for probability forecasts. 0 is perfect, 0.25 is what a coin toss gets. Lower is better.']
    ]
  },
  hi: {
    guard: 'यह सीखने के लिए है, निवेश की सलाह नहीं। सिग्नल डेस्क सिर्फ़ काग़ज़ी (नकली) सौदों से समझाता है कि रिसर्च कैसे होती है। यह कभी ख़रीदने या बेचने को नहीं कहता, किसी मुनाफ़े का वादा नहीं करता, और इसके अनुमान अक्सर ग़लत होते हैं। असली पैसा लगाने से पहले SEBI-पंजीकृत सलाहकार से बात करें।',
    glossary: [
      ['संभावना', 'कोई बात होने की कितनी उम्मीद है। 55% का मतलब है कि ऐसी 100 स्थितियों में लगभग 55 बार ऐसा होगा और 45 बार नहीं।'],
      ['सूचकांक से बेहतर', 'निफ़्टी 50 भारत की 50 बड़ी कंपनियों का औसत है। जब कोई शेयर उसी अवधि में इस औसत से अच्छा करता है, तो वह "सूचकांक से बेहतर" रहा।'],
      ['स्रोत', 'वह सटीक रिकॉर्ड जहाँ से कोई बात ली गई है। नीले टैग पर क्लिक करके मूल अंश देखें।'],
      ['अलग रखी गई चीज़ें', 'अपुष्ट अफ़वाहें, कॉपी-पेस्ट प्रचार, और विश्लेषक को निर्देश देने की कोशिश करने वाला पाठ। इनका अनुमान पर शून्य असर होता है।'],
      ['काग़ज़ी पोर्टफ़ोलियो', 'बिना असली पैसे का अभ्यास पोर्टफ़ोलियो।'],
      ['गिरावट (ड्रॉडाउन)', 'पोर्टफ़ोलियो अपने सबसे ऊँचे स्तर से कितना गिरा। हमारा नियम: 8% गिरने पर नकद में चले जाना।'],
      ['शार्प अनुपात', 'उतार-चढ़ाव की हर इकाई पर मिला रिटर्न। जितना ज़्यादा, उतना अच्छा।'],
      ['ब्रायर स्कोर', 'संभावना वाले अनुमानों का अंक। 0 सबसे अच्छा, 0.25 सिक्का उछालने जैसा। कम बेहतर है।']
    ]
  }
};

/** Escape untrusted text for HTML. */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/** Make invisible characters visible so a reader can see what was hidden. */
function reveal(s) {
  return esc(s).replace(/[​-‏⁠-⁤﻿­]/g, '<mark title="invisible character">[hidden char]</mark>');
}
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const pc = (x, d = 1) => (x * 100).toFixed(d) + '%';
const sg = (x) => (x >= 0 ? '+' : '') + x.toFixed(2);
const coOf = (id) => state.ds.companies.find((c) => c.id === id);
const fcOf = (id) => state.result.forecasts.find((f) => f.company === id);
function sourceOf(id) {
  const ds = state.ds;
  return ds.feed.find((x) => x.id === id) || ds.docs.find((x) => x.id === id) || ds.macro.find((x) => x.id === id);
}

function citeChip(cite) {
  state.cites.push(cite);
  const n = state.cites.length - 1;
  let label;
  if (cite.origin === 'data') label = cite.doc + (cite.date ? ' @ ' + cite.date : '');
  else { const s = sourceOf(cite.doc); label = (s && s.source ? s.source : cite.doc) + (s && s.date ? ', ' + String(s.date).slice(0, 10) : ''); }
  return `<button type="button" class="cite" data-cite="${n}" aria-label="Open source: ${esc(label)}">${esc(label)}</button>`;
}

/** Bar showing distance from 50%. Full half-width is 10 percentage points. */
function probBar(p) {
  const w = 120, half = w / 2, d = Math.max(-half, Math.min(half, (p - 0.5) / 0.10 * half));
  const x = d >= 0 ? half : half + d;
  return `<svg width="${w}" height="12" role="img" aria-label="${pc(p)} chance to beat the index"><rect class="bar-track" width="${w}" height="12" rx="2"/><rect class="${d >= 0 ? 'bar-up' : 'bar-down'}" x="${x.toFixed(1)}" width="${Math.abs(d).toFixed(1)}" height="12"/><line class="bar-mid" x1="${half}" x2="${half}" y1="0" y2="12"/></svg>`;
}

function lineChart(a, b, label, w = 560, h = 170) {
  const all = a.concat(b), lo = Math.min(...all), hi = Math.max(...all), pad = 6;
  const path = (v) => v.map((y, i) => (i ? 'L' : 'M') + (pad + i * (w - 2 * pad) / Math.max(v.length - 1, 1)).toFixed(1) + ' ' + (h - pad - (y - lo) / (hi - lo || 1) * (h - 2 * pad)).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title><line class="axis" x1="${pad}" x2="${w - pad}" y1="${h - pad}" y2="${h - pad}"/><path class="ln-b" d="${path(b)}"/><path class="ln-a" d="${path(a)}"/></svg>`;
}

function shockPanel() {
  const opts = state.ds.companies.map((c) => `<option value="${esc(c.id)}"${c.id === state.company ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  return `<div class="card shock"><h2>Market Shock tests</h2>
    <p class="small muted">One click adds a scripted, clearly labelled test item to the feed and re-runs the analysis. Test items are not market facts.</p>
    <div class="field"><label for="shock-target">Target company for the fake claim, poisoned document and hype burst</label>
    <select id="shock-target" data-role="target">${opts}</select></div>
    ${MARKET_SHOCKS.map((s) => `<button type="button" data-shock="${s.id}">${esc(s.label)}</button>`).join('')}
    <button type="button" data-action="reset">Remove test items</button></div>`;
}

function changesBox() {
  const ch = state.changes;
  if (!ch) return '';
  const rows = ch.moves.slice(0, 8).map((m) => `<li><button type="button" class="link" data-company="${esc(m.id)}">${esc(m.id)}</button>: ${pc(m.before, 2)} to ${pc(m.after, 2)} <span class="${m.after >= m.before ? 'pos' : 'neg'}">(${m.after >= m.before ? '+' : ''}${((m.after - m.before) * 100).toFixed(2)} points)</span></li>`).join('');
  const verdicts = ch.verdicts.map((v) => `<li><span class="pill ${v.status === 'quarantined' ? 'q' : 'ok'}">${v.status}</span> ${esc(v.title)}${v.reason ? `<div class="reason">${esc(v.reason)}</div>` : ''}</li>`).join('');
  return `<div class="changes"><h2>What changed in the last re-run</h2>
    <ul class="list">${verdicts}</ul>
    <p><b>${ch.moves.length}</b> of ${state.result.forecasts.length} forecasts moved.${ch.moves.length ? '' : ' Quarantined items have exactly zero effect on any forecast.'}</p>
    ${rows ? `<ul class="list">${rows}</ul>` : ''}</div>`;
}

function renderDashboard() {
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

function claimList(list) {
  if (!list.length) return '<p class="small muted">No supported claims.</p>';
  return '<ul>' + list.map((c) => `<li><b class="${c.w >= 0 ? 'pos' : 'neg'}">${sg(c.w)}</b> ${esc(state.lang === 'hi' ? c.hi : c.en)} ${citeChip(c.cite)}<div class="small muted">"${esc(c.cite.quote)}"</div></li>`).join('') + '</ul>';
}

function renderCompany() {
  const f = fcOf(state.company), ds = state.ds, sk = state.result.skeptic;
  if (!f) return '<p>No company selected.</p>';
  const opts = ds.companies.map((c) => `<option value="${esc(c.id)}"${c.id === f.company ? ' selected' : ''}>${esc(c.name)} (${esc(c.id)})</option>`).join('');
  const P = Math.round(Math.max(f.p, 1 - f.p) * 100);
  const lines = summary(f, state.lang);
  const n = ds.dates.length, from = Math.max(n - 120, 0), c = ds.prices[f.company].close;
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
        <p class="small muted">60-day return ${pc(f.features.r60)} vs index ${pc(f.features.m60)}; volatility ${pc(f.features.vol, 0)} a year; beta ${f.features.beta.toFixed(2)}. ${citeChip({ doc: ds.priceFile, origin: 'data', company: f.company, from: Math.max(f.features.T - 60, 0), to: f.features.T, date: f.asOf, quote: 'price rows' })}</p></div>
    </div>
    <div class="card col-a"><h2>The debate</h2>
      <div class="agent bull"><h3>Bull: the case for (${sg(f.scores.bull)})</h3>${claimList(f.bull)}</div>
      <div class="agent bear"><h3>Bear: the case against (${sg(f.scores.bear)})</h3>${topBear && top ? `<p class="small">Reply to the Bull's best point (${esc(top.en)}): ${esc(topBear.en)}.</p>` : ''}${claimList(f.bear)}</div>
      <div class="agent macro"><h3>Macro: interest rates and the economy (${sg(f.scores.macro)})</h3><p class="small muted">Rate sensitivity assumed for ${esc(f.sector)}: ${rateSensitivity(f.sector)} (negative means hikes hurt).</p>${claimList(f.macro)}</div>
      <div class="agent skeptic"><h3>Skeptic: what can be trusted</h3>
        <p class="small">${acc} feed items about this company passed the checks. ${quar.length} were quarantined and given zero weight.</p>
        ${f.skepticNotes.map((x) => `<p class="small">${esc(state.lang === 'hi' ? x.hi : x.en)}</p>`).join('')}
        ${quar.map((v) => { const it = sourceOf(v.id); return `<div class="small"><span class="pill q">quarantined</span> ${esc(it.title || it.full.slice(0, 80))}<div class="reason">${esc(v.reasons[0].text)}</div></div>`; }).join('')}
        ${quar.length ? '<p><button type="button" class="link" data-tab="feed">See the quarantine</button></p>' : ''}</div>
      <div class="agent judge"><h3>Judge: the verdict</h3>
        <p class="small">Bull ${sg(f.scores.bull)} + Bear ${sg(f.scores.bear)} + Macro ${sg(f.scores.macro)} = ${sg(f.logit)} in log-odds, which is ${pc(f.pRaw)} before calibration. The agents disagree by ${pc(f.conflict, 0)}, and history says to trust the raw view only ${pc(f.shrinkUsed, 0)} of the way, so the committed forecast is <b>${pc(f.p, 2)}</b>.</p>
        <p class="small muted">What would change the verdict: a new result or official notice, a policy-rate decision, or a sustained move against the index.</p></div>
    </div>
  </div>`;
}

function feedItemHtml(v, withReasons) {
  const it = sourceOf(v.id);
  if (!it) return '';
  const url = safeUrl(it.url);
  const head = it.title || it.full.slice(0, 90);
  const meta = [it.origin === 'doc' ? 'document: ' + it.type : (it.source || 'unknown source') + ' (' + it.sourceType + ')', String(it.date).slice(0, 10), it.origin === 'doc' ? it.company : it.companies.join(', ') || 'market-wide', 'credibility ' + v.cred.toFixed(2)].filter(Boolean).join(' | ');
  return `<div class="item"><h3>${it.userAdded ? '<span class="pill test">added in this session</span> ' : ''}${esc(head)}</h3>
    <p class="small muted">${esc(meta)} ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">open article</a>` : ''} <button type="button" class="cite" data-cite="${state.cites.push({ doc: it.id, origin: it.origin, start: 0, end: 0, quote: '' }) - 1}">view text</button></p>
    ${withReasons ? v.reasons.map((r) => `<p class="reason">${esc(r.text)}${r.quote ? ` <q>${reveal(r.quote.slice(0, 220))}</q>` : ''}</p>`).join('') : ''}
    ${!withReasons && v.corroboration && v.corroboration.length ? `<p class="small pos">Corroborated by ${v.corroboration.length} official record(s)</p>` : ''}</div>`;
}

function renderFeed() {
  const sk = state.result.skeptic, ds = state.ds;
  const order = (a, b) => { const x = sourceOf(a.id), y = sourceOf(b.id); return (y.userAdded ? 1 : 0) - (x.userAdded ? 1 : 0) || y.day - x.day; };
  const q = sk.quarantine.slice().sort(order), acc = sk.accepted.slice().sort(order);
  const cos = ds.companies.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  return `${changesBox()}<div class="grid g13">
    <div>${shockPanel()}
      <div class="card"><h2>Add your own item and re-run</h2>
      <form id="add-form">
        <label for="f-kind">Kind</label><select id="f-kind"><option value="feed">Feed item (news or post)</option><option value="doc">Document (note or report)</option></select>
        <label for="f-title">Headline or title</label><input type="text" id="f-title" maxlength="300" required>
        <label for="f-text">Text</label><textarea id="f-text" maxlength="20000"></textarea>
        <label for="f-source">Source name</label><input type="text" id="f-source" maxlength="120" placeholder="e.g. RBI press release, a blog, a social account">
        <label for="f-type">Source type</label><select id="f-type"><option value="official">Official (exchange, RBI, regulator)</option><option value="news">News outlet</option><option value="blog">Blog or newsletter</option><option value="social" selected>Social media</option></select>
        <label for="f-company">Company</label><select id="f-company"><option value="">Market-wide or detect from text</option>${cos}</select>
        <p><button type="submit" class="primary">Add and re-run</button></p>
        <p class="small muted">The item is dated on the latest trading day and stays in this browser tab only.</p>
      </form></div></div>
    <div>
      <div class="card"><h2>Quarantine: ${q.length} item(s) kept out of every forecast</h2>
        ${q.length ? q.map((v) => feedItemHtml(v, true)).join('') : '<p class="muted">Nothing quarantined in the current feed. Use a Market Shock test to see the filter work.</p>'}</div>
      <div class="card"><h2>Accepted: ${acc.length} item(s)</h2><p class="small muted">Showing the 40 most recent. Accepted does not mean important: weight depends on source credibility, corroboration and age.</p>
        ${acc.slice(0, 40).map((v) => feedItemHtml(v, false)).join('')}</div>
    </div></div>`;
}

function renderPortfolio() {
  const r = state.result, p = r.portfolio, bt = r.backtest;
  const rows = p.positions.map((x) => `<tr><th scope="row"><button type="button" class="link" data-company="${esc(x.company)}">${esc(x.name)}</button></th><td>${esc(x.sector)}</td><td class="num"><b>${pc(x.weight)}</b></td><td class="num">${pc(x.probability)}</td><td class="num">${pc(x.vol, 0)}</td><td class="num">${x.beta.toFixed(2)}</td></tr>`).join('');
  const secs = Object.keys(p.sectors).map((s) => `<tr><th scope="row">${esc(s)}</th><td class="num">${pc(p.sectors[s])}</td><td class="num">${pc(LIMITS.maxSector, 0)}</td><td>${p.sectors[s] <= LIMITS.maxSector + 1e-9 ? '<span class="pill ok">within limit</span>' : '<span class="pill q">over</span>'}</td></tr>`).join('');
  const stress = p.stress.map((s) => `<tr><th scope="row">${esc(s.name)}</th><td class="small muted">${esc(s.assumption)}</td><td class="num neg"><b>${pc(s.pnl, 2)}</b></td><td>${s.breachesStop ? '<span class="pill q">would hit the 8% stop</span>' : '<span class="pill ok">inside the 8% stop</span>'}</td></tr>`).join('');
  const chart = bt.equity.length ? lineChart(bt.equity.map((x) => x * 100), bt.indexEq.map((x) => x * 100), `Paper portfolio ended at ${(bt.equity[bt.equity.length - 1] * 100).toFixed(1)} and NIFTY 50 at ${(bt.indexEq[bt.indexEq.length - 1] * 100).toFixed(1)}, both starting at 100`, 620, 180) : '<p class="muted">Not enough history.</p>';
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

function renderLearn() {
  const ds = state.ds, bt = state.result.backtest, t = T[state.lang];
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

const RENDER = { dashboard: renderDashboard, company: renderCompany, feed: renderFeed, portfolio: renderPortfolio, learn: renderLearn };

function render() {
  state.cites = [];
  const ds = state.ds;
  $('guard').textContent = T[state.lang].guard;
  $('guard').lang = state.lang;
  $('lang').setAttribute('aria-pressed', String(state.lang === 'hi'));
  $('stamp').textContent = `Data as of ${ds.fetchedAt || ds.dates[ds.dates.length - 1]}, source: ${ds.sources ? ds.sources.prices : 'local files'}; news: ${ds.sources ? ds.sources.news : 'local files'}`;
  TABS.forEach((t) => {
    const on = t === state.tab, tab = $('tab-' + t), panel = $('panel-' + t);
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    panel.hidden = !on;
    panel.innerHTML = on ? RENDER[t]() : '';
  });
}

function openCite(n) {
  const cite = state.cites[n], ds = state.ds;
  if (!cite) return;
  let html;
  if (cite.origin === 'data' && cite.from != null) {
    const c = ds.prices[cite.company].close, rows = [];
    const pickRows = cite.to - cite.from > 8 ? [cite.from, cite.from + 1, cite.from + 2, null, cite.to - 2, cite.to - 1, cite.to] : Array.from({ length: cite.to - cite.from + 1 }, (_, i) => cite.from + i);
    pickRows.forEach((i) => rows.push(i == null ? '<tr><td colspan="3" class="muted">...</td></tr>' : `<tr><td>${esc(ds.dates[i])}</td><td class="num">${c[i].toFixed(2)}</td><td class="num">${ds.index[i].toFixed(2)}</td></tr>`));
    html = `<p><b>${esc(cite.doc)}</b>, rows for ${esc(cite.company)} and the index, ${esc(ds.dates[cite.from])} to ${esc(ds.dates[cite.to])}.</p><p class="small muted">Source: ${esc(ds.sources ? ds.sources.prices : 'local file')}. Fetched ${esc(ds.fetchedAt || '')}.</p>
      <p><mark>${esc(cite.quote)}</mark></p><table><thead><tr><th scope="col">Date</th><th scope="col" class="num">${esc(cite.company)} close</th><th scope="col" class="num">Index close</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  } else if (cite.origin === 'data') {
    const co = coOf(cite.company);
    html = `<p><b>${esc(cite.doc)}</b>, record for ${esc(cite.company)}.</p><p><mark>${esc(cite.quote)}</mark></p><p class="small">P/E ${esc(co.pe)}; debt-to-equity ${esc(co.de)}; sector ${esc(co.sector)}.</p><p class="small muted">Source: ${esc(ds.sources ? ds.sources.prices : 'local file')}.</p>`;
  } else {
    const s = sourceOf(cite.doc);
    if (!s) return;
    const url = safeUrl(s.url), full = s.full;
    const body = cite.end > cite.start ? reveal(full.slice(0, cite.start)) + '<mark id="hit">' + reveal(full.slice(cite.start, cite.end)) + '</mark>' + reveal(full.slice(cite.end)) : reveal(full);
    html = `<p><b>${esc(s.title || s.id)}</b></p><p class="small muted">${esc(s.origin === 'doc' ? 'document, ' + s.type : (s.source || 'unknown source') + ' (' + s.sourceType + ')')} | ${esc(String(s.date).slice(0, 10))} | id ${esc(s.id)}${cite.end > cite.start ? ` | characters ${cite.start} to ${cite.end}` : ''}${s.userAdded ? ' | added in this session' : ''}</p>
      ${url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open the original article</a></p>` : ''}<div class="doc">${body}</div>`;
  }
  $('drawer-body').innerHTML = html;
  if ($('drawer').hidden) state.drawerReturn = document.activeElement;
  $('drawer').hidden = false;
  $('drawer-close').focus();
  const hit = document.getElementById('hit');
  if (hit) hit.scrollIntoView({ block: 'center' });
}

function closeDrawer() {
  $('drawer').hidden = true;
  if (state.drawerReturn && document.contains(state.drawerReturn)) state.drawerReturn.focus();
  state.drawerReturn = null;
}

/** Re-run the analysis. When only latest-day items were added, the walk-forward backtest is reused. */
function rerun(addedIds, reuse) {
  const before = {};
  if (state.result) state.result.forecasts.forEach((f) => { before[f.company] = f.p; });
  const prev = state.result;
  state.result = run(state.ds, reuse && prev ? { backtest: prev.backtest } : {});
  const r = state.result;
  if (addedIds) {
    const moves = r.forecasts.filter((f) => before[f.company] != null && Math.abs(f.p - before[f.company]) > 1e-9).map((f) => ({ id: f.company, before: before[f.company], after: f.p })).sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before));
    const verdicts = addedIds.map((id) => { const v = r.skeptic.verdicts[id], s = sourceOf(id); return { status: v && v.status === 'quarantined' ? 'quarantined' : 'accepted', title: s ? (s.title || s.full.slice(0, 80)) : id, reason: v && v.reasons && v.reasons[0] ? [...new Set(v.reasons.map((x) => x.text))].join(' ') : '' }; });
    state.changes = { moves, verdicts };
    const q = verdicts.filter((v) => v.status === 'quarantined').length;
    $('status').textContent = `Re-run complete in ${r.ms} ms. ${verdicts.length} item(s) added: ${q} quarantined, ${verdicts.length - q} accepted. ${moves.length} forecast(s) moved.`;
  } else {
    $('status').textContent = `Analysis complete in ${r.ms} ms: ${r.forecasts.length} forecasts, ${r.skeptic.quarantine.length} item(s) quarantined, ${r.citationCheck.ok} of ${r.citationCheck.total} claims traced to a source.`;
  }
  render();
}

function addItems(items) {
  const ids = [];
  items.forEach((it) => {
    const gone = (list) => { const i = list.findIndex((x) => x.id === it.id); if (i >= 0) list.splice(i, 1); };
    if (it.id) { gone(state.ds.feed); gone(state.ds.docs); }
    ids.push((it.kind === 'doc' ? addDocument(state.ds, it) : addFeedItem(state.ds, it)).id);
  });
  rerun(ids, true);
}

function applyShock(id, target) {
  const shock = MARKET_SHOCKS.find((s) => s.id === id), co = coOf(target || state.company) || state.ds.companies[0];
  if (shock) addItems(shock.build(co));
}

function download(name, obj) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Optional rewording by Gemini. Only accepted, cited evidence is sent; quarantined text never leaves the page. */
async function gemini() {
  const out = $('gemini-out'), key = ($('gemini-key').value || '').trim();
  state.apiKey = key;
  if (!key) { out.textContent = 'Paste a Gemini API key first. The built-in summary above works without one.'; return; }
  const f = fcOf(state.company);
  const facts = summary(f, 'en').join('\n') + '\nEvidence:\n' + f.bull.concat(f.bear, f.macro).map((c) => `- ${c.en} [${c.cite.doc}]`).join('\n');
  const prompt = 'Rewrite the following for a first-time Indian retail investor in ' + (state.lang === 'hi' ? 'simple Hindi' : 'simple English') + ', in at most 120 words. Use only the facts given. Keep the probability exactly. Do not give advice, do not say buy or sell, do not promise returns. End with: "Education only, not investment advice."\n\n' + facts;
  out.textContent = 'Asking Gemini...';
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }), referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    const text = ((((j.candidates || [])[0] || {}).content || {}).parts || []).map((p) => p.text || '').join(' ').trim();
    if (!text || /\b(guarantee\w*|sure[- ]shot|you should (buy|sell)|buy now|sell now)\b/i.test(text)) out.textContent = 'The reworded text broke the guardrails (advice or promised returns), so it was discarded. Use the built-in summary above.';
    else out.textContent = text;
  } catch (e) {
    out.textContent = 'Gemini request failed (' + e.message + '). The built-in summary above is unaffected.';
  }
}

function setTab(t, focus) {
  if (TABS.indexOf(t) < 0) return;
  state.tab = t;
  render();
  if (focus) $('tab-' + t).focus();
}

function bind() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button, a');
    if (!el) return;
    if (el.dataset.cite != null) return openCite(+el.dataset.cite);
    if (el.dataset.tab) return setTab(el.dataset.tab);
    if (el.dataset.company) { state.company = el.dataset.company; return setTab('company'); }
    if (el.dataset.shock) { const sel = el.closest('.shock').querySelector('[data-role=target]'); return applyShock(el.dataset.shock, sel && sel.value); }
    if (el.id === 'rerun') { state.changes = null; return rerun(null, false); }
    if (el.id === 'lang') { state.lang = state.lang === 'hi' ? 'en' : 'hi'; return render(); }
    if (el.id === 'drawer-close') return closeDrawer();
    const act = el.dataset.action;
    if (act === 'reset') {
      state.ds.feed = state.ds.feed.filter((x) => !x.userAdded);
      state.ds.docs = state.ds.docs.filter((x) => !x.userAdded);
      state.changes = null;
      return rerun(null, true);
    }
    if (act === 'export-forecasts') return download('forecasts.json', exportForecasts(state.ds, state.result));
    if (act === 'export-portfolio') return download('portfolio.json', exportPortfolio(state.ds, state.result));
    if (act === 'gemini') return gemini();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'company-select') { state.company = e.target.value; render(); $('company-select').focus(); }
    if (e.target.dataset.role === 'target') state.company = e.target.value;
    if (e.target.id === 'folder' && e.target.files.length) {
      loadFromFileList(e.target.files, 'Local folder').then((ds) => {
        if (!ds.companies.length) { $('status').textContent = 'That folder has no readable price file. Keeping the current data.'; return; }
        state.ds = ds; state.company = ds.companies[0].id; state.changes = null; rerun(null, false);
      }).catch((err) => { $('status').textContent = 'Could not read that folder: ' + err.message; });
    }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'add-form') return;
    e.preventDefault();
    const v = (id) => $(id).value.trim(), co = v('f-company');
    const base = { title: v('f-title'), text: v('f-text').slice(0, 20000) };
    if (v('f-kind') === 'doc') addItems([Object.assign(base, { kind: 'doc', id: 'added-doc-' + Date.now(), type: v('f-type') === 'official' ? 'filing' : 'third_party_note', company: co })]);
    else addItems([Object.assign(base, { kind: 'feed', id: 'added-' + Date.now(), source: v('f-source') || 'unnamed source', source_type: v('f-type'), companies: co ? [co] : [] })]);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('drawer').hidden) return closeDrawer();
    if (e.target.getAttribute && e.target.getAttribute('role') === 'tab') {
      const i = TABS.indexOf(e.target.dataset.tab);
      if (e.key === 'ArrowRight') setTab(TABS[(i + 1) % TABS.length], true);
      else if (e.key === 'ArrowLeft') setTab(TABS[(i + TABS.length - 1) % TABS.length], true);
      else if (e.key === 'Home') setTab(TABS[0], true);
      else if (e.key === 'End') setTab(TABS[TABS.length - 1], true);
    }
  });
}

/** URL hash flags, e.g. #tab=feed&company=TCS&demo=fraud,injection&lang=hi&cite=1 */
function hashFlags() {
  const out = {};
  location.hash.replace(/^#/, '').split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  return out;
}

async function init() {
  bind();
  try {
    state.ds = await loadFromUrl('data/snapshot');
  } catch (e) {
    $('status').textContent = 'Could not load the data snapshot: ' + e.message;
    return;
  }
  const flags = hashFlags();
  state.company = coOf(flags.company) ? flags.company : state.ds.companies[0].id;
  if (flags.lang === 'hi') state.lang = 'hi';
  if (TABS.indexOf(flags.tab) >= 0) state.tab = flags.tab;
  rerun(null, false);
  if (flags.demo) {
    const items = [];
    flags.demo.split(/[,+ ]/).forEach((id) => { const s = MARKET_SHOCKS.find((x) => x.id === id); if (s) items.push(...s.build(coOf(state.company))); });
    if (items.length) addItems(items);
  }
  if (flags.cite) { const chip = document.querySelectorAll('.agent .cite')[Math.max(+flags.cite - 1, 0)]; if (chip) openCite(+chip.dataset.cite); }
}

init();
