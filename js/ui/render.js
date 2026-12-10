/**
 * Page render: the banner, the data stamp, the tab strip and the active tab's panel.
 */
import { state, TABS, $ } from './state.js';
import { STRINGS } from './strings.js';
import { renderDashboard } from './dashboard.js';
import { renderCompany } from './company.js';
import { renderFeed } from './feed.js';
import { renderPortfolio } from './portfolio.js';
import { renderLearn } from './learn.js';

/** Render function for each tab id. */
const RENDER = { dashboard: renderDashboard, company: renderCompany, feed: renderFeed, portfolio: renderPortfolio, learn: renderLearn };

/**
 * Re-render the page from the current state. Only the active panel holds markup.
 * @returns {void}
 */
export function render() {
  state.cites = [];
  const ds = state.ds;
  $('guard').textContent = STRINGS[state.lang].guard;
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

/**
 * Switch to a tab.
 * @param {string} t tab id; unknown ids are ignored
 * @param {boolean} [focus] move keyboard focus to the tab button
 * @returns {void}
 */
export function setTab(t, focus) {
  if (TABS.indexOf(t) < 0) return;
  state.tab = t;
  render();
  if (focus) $('tab-' + t).focus();
}
