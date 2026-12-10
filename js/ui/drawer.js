/**
 * Source drawer: shows the passage or the price rows behind a citation chip.
 */
import { state, $, coOf, sourceOf } from './state.js';
import { esc, reveal, safeUrl } from './format.js';

/** Longer price ranges show only their first and last few rows. */
const MAX_ROWS_IN_FULL = 8;
const EDGE_ROWS = 3;

/**
 * Row indexes to show for a cited price range; null marks the gap in a long range.
 * @param {number} from first row
 * @param {number} to last row
 * @returns {(number|null)[]} row indexes
 */
function rowsToShow(from, to) {
  if (to - from <= MAX_ROWS_IN_FULL) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const head = Array.from({ length: EDGE_ROWS }, (_, i) => from + i);
  const tail = Array.from({ length: EDGE_ROWS }, (_, i) => to - (EDGE_ROWS - 1) + i);
  return [...head, null, ...tail];
}

/**
 * Open the drawer on one citation of the current render and move focus into it.
 * @param {number} n index from the chip's data-cite attribute
 * @returns {void}
 */
export function openCite(n) {
  const cite = state.cites[n], ds = state.ds;
  if (!cite) return;
  let html;
  if (cite.origin === 'data' && cite.from != null) {
    const c = ds.prices[cite.company].close, rows = [];
    rowsToShow(cite.from, cite.to).forEach((i) => rows.push(i == null ? '<tr><td colspan="3" class="muted">...</td></tr>' : `<tr><td>${esc(ds.dates[i])}</td><td class="num">${c[i].toFixed(2)}</td><td class="num">${ds.index[i].toFixed(2)}</td></tr>`));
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

/**
 * Close the drawer and return focus to the chip that opened it.
 * @returns {void}
 */
export function closeDrawer() {
  $('drawer').hidden = true;
  if (state.drawerReturn && document.contains(state.drawerReturn)) state.drawerReturn.focus();
  state.drawerReturn = null;
}
