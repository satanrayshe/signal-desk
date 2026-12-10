/**
 * Feed and quarantine tab: the add-an-item form, quarantined items with their reasons,
 * and the most recent accepted items.
 */
import { state, sourceOf, registerCite } from './state.js';
import { esc, reveal, safeUrl } from './format.js';
import { shockPanel, changesBox } from './components.js';

/** Accepted items listed. */
const MAX_ACCEPTED_SHOWN = 40;
/** Characters of an untitled item shown as its heading, and of a quoted reason. */
const UNTITLED_PREVIEW_CHARS = 90;
const REASON_QUOTE_CHARS = 220;

/**
 * One feed item or document with the Skeptic's verdict on it.
 * @param {object} v verdict from the Skeptic
 * @param {boolean} withReasons show quarantine reasons rather than corroboration
 * @returns {string} HTML, or an empty string when the source is gone
 */
function feedItemHtml(v, withReasons) {
  const it = sourceOf(v.id);
  if (!it) return '';
  const url = safeUrl(it.url);
  const head = it.title || it.full.slice(0, UNTITLED_PREVIEW_CHARS);
  const meta = [it.origin === 'doc' ? 'document: ' + it.type : (it.source || 'unknown source') + ' (' + it.sourceType + ')', String(it.date).slice(0, 10), it.origin === 'doc' ? it.company : it.companies.join(', ') || 'market-wide', 'credibility ' + v.cred.toFixed(2)].filter(Boolean).join(' | ');
  return `<div class="item"><h3>${it.userAdded ? '<span class="pill test">added in this session</span> ' : ''}${esc(head)}</h3>
    <p class="small muted">${esc(meta)} ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">open article</a>` : ''} <button type="button" class="cite" data-cite="${registerCite({ doc: it.id, origin: it.origin, start: 0, end: 0, quote: '' })}">view text</button></p>
    ${withReasons ? v.reasons.map((r) => `<p class="reason">${esc(r.text)}${r.quote ? ` <q>${reveal(r.quote.slice(0, REASON_QUOTE_CHARS))}</q>` : ''}</p>`).join('') : ''}
    ${!withReasons && v.corroboration && v.corroboration.length ? `<p class="small pos">Corroborated by ${v.corroboration.length} official record(s)</p>` : ''}</div>`;
}

/**
 * Render the Feed and quarantine tab.
 * @returns {string} HTML
 */
export function renderFeed() {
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
        ${acc.slice(0, MAX_ACCEPTED_SHOWN).map((v) => feedItemHtml(v, false)).join('')}</div>
    </div></div>`;
}
