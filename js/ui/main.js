/**
 * Browser entry point: wires the delegated event listeners, loads the snapshot, applies
 * the URL hash flags and runs the first analysis. No inline handlers; one listener per event.
 */
import { loadFromUrl, loadFromFileList } from '../loader.js';
import { exportForecasts, exportPortfolio } from '../explain.js';
import { MARKET_SHOCKS } from '../shocks.js';
import { state, TABS, $, coOf } from './state.js';
import { render, setTab } from './render.js';
import { openCite, closeDrawer } from './drawer.js';
import { rerun, addItems, applyShock, download } from './actions.js';
import { gemini } from './gemini.js';

/** Folder the committed data snapshot is served from. */
const SNAPSHOT_URL = 'data/snapshot';
/** Longest text accepted from the add-an-item form, matching the textarea's maxlength. */
const MAX_TEXT_CHARS = 20000;

/** Remove every item added in this session and re-run. */
function resetAdded() {
  state.ds.feed = state.ds.feed.filter((x) => !x.userAdded);
  state.ds.docs = state.ds.docs.filter((x) => !x.userAdded);
  state.changes = null;
  rerun(null, true);
}

/** Buttons that carry a data-action attribute. */
const ACTIONS = {
  reset: resetAdded,
  'export-forecasts': () => download('forecasts.json', exportForecasts(state.ds, state.result)),
  'export-portfolio': () => download('portfolio.json', exportPortfolio(state.ds, state.result)),
  gemini
};

/**
 * Clicks on any button or link, routed by data attribute or id.
 * @param {MouseEvent} e click event
 * @returns {void}
 */
function onClick(e) {
  const el = e.target.closest('button, a');
  if (!el) return;
  const data = el.dataset;
  if (data.cite != null) return openCite(+data.cite);
  if (data.tab) return setTab(data.tab);
  if (data.company) {
    state.company = data.company;
    return setTab('company');
  }
  if (data.shock) {
    const sel = el.closest('.shock').querySelector('[data-role=target]');
    return applyShock(data.shock, sel && sel.value);
  }
  if (el.id === 'rerun') {
    state.changes = null;
    return rerun(null, false);
  }
  if (el.id === 'lang') {
    state.lang = state.lang === 'hi' ? 'en' : 'hi';
    return render();
  }
  if (el.id === 'drawer-close') return closeDrawer();
  if (Object.hasOwn(ACTIONS, data.action || '')) ACTIONS[data.action]();
}

/**
 * Load a dataset from the folder picker and analyse it; keep the current data if it is unusable.
 * @param {FileList} files the selected files
 * @returns {void}
 */
function loadFolder(files) {
  loadFromFileList(files, 'Local folder').then((ds) => {
    if (!ds.companies.length) {
      $('status').textContent = 'That folder has no readable price file. Keeping the current data.';
      return;
    }
    state.ds = ds;
    state.company = ds.companies[0].id;
    state.changes = null;
    rerun(null, false);
  }).catch((err) => {
    $('status').textContent = 'Could not read that folder: ' + err.message;
  });
}

/**
 * Changes to the company pickers and the folder picker.
 * @param {Event} e change event
 * @returns {void}
 */
function onChange(e) {
  const el = e.target;
  if (el.id === 'company-select') {
    state.company = el.value;
    render();
    $('company-select').focus();
  }
  if (el.dataset.role === 'target') state.company = el.value;
  if (el.id === 'folder' && el.files.length) loadFolder(el.files);
}

/**
 * Submission of the add-an-item form: adds a feed item or a document and re-runs.
 * @param {SubmitEvent} e submit event
 * @returns {void}
 */
function onSubmit(e) {
  if (e.target.id !== 'add-form') return;
  e.preventDefault();
  const v = (id) => $(id).value.trim();
  const co = v('f-company');
  const base = { title: v('f-title'), text: v('f-text').slice(0, MAX_TEXT_CHARS) };
  if (v('f-kind') === 'doc') {
    addItems([Object.assign(base, { kind: 'doc', id: 'added-doc-' + Date.now(), type: v('f-type') === 'official' ? 'filing' : 'third_party_note', company: co })]);
  } else {
    addItems([Object.assign(base, { kind: 'feed', id: 'added-' + Date.now(), source: v('f-source') || 'unnamed source', source_type: v('f-type'), companies: co ? [co] : [] })]);
  }
}

/**
 * Keyboard support: Escape closes the drawer; arrows, Home and End move between tabs.
 * @param {KeyboardEvent} e keydown event
 * @returns {void}
 */
function onKeydown(e) {
  if (e.key === 'Escape' && !$('drawer').hidden) return closeDrawer();
  if (!e.target.getAttribute || e.target.getAttribute('role') !== 'tab') return;
  const i = TABS.indexOf(e.target.dataset.tab);
  if (e.key === 'ArrowRight') setTab(TABS[(i + 1) % TABS.length], true);
  else if (e.key === 'ArrowLeft') setTab(TABS[(i + TABS.length - 1) % TABS.length], true);
  else if (e.key === 'Home') setTab(TABS[0], true);
  else if (e.key === 'End') setTab(TABS[TABS.length - 1], true);
}

/** Attach the delegated listeners. */
function bind() {
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onKeydown);
}

/**
 * URL hash flags, e.g. #tab=feed&company=TCS&demo=fraud,injection&lang=hi&cite=1
 * @returns {Object<string, string>} decoded flags by name
 */
function hashFlags() {
  const out = {};
  location.hash.replace(/^#/, '').split('&').forEach((kv) => {
    const i = kv.indexOf('=');
    if (i > 0) out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  return out;
}

/**
 * Apply the #demo and #cite flags once the first analysis is on screen.
 * @param {Object<string, string>} flags output of hashFlags
 * @returns {void}
 */
function applyDemoFlags(flags) {
  if (flags.demo) {
    const items = [];
    flags.demo.split(/[,+ ]/).forEach((id) => {
      const shock = MARKET_SHOCKS.find((x) => x.id === id);
      if (shock) items.push(...shock.build(coOf(state.company)));
    });
    if (items.length) addItems(items);
  }
  if (flags.cite) {
    const chip = document.querySelectorAll('.agent .cite')[Math.max(+flags.cite - 1, 0)];
    if (chip) openCite(+chip.dataset.cite);
  }
}

/**
 * Load the snapshot, apply the hash flags and render.
 * @returns {Promise<void>}
 */
async function init() {
  bind();
  try {
    state.ds = await loadFromUrl(SNAPSHOT_URL);
  } catch (e) {
    $('status').textContent = 'Could not load the data snapshot: ' + e.message;
    return;
  }
  const flags = hashFlags();
  state.company = coOf(flags.company) ? flags.company : state.ds.companies[0].id;
  if (flags.lang === 'hi') state.lang = 'hi';
  if (TABS.indexOf(flags.tab) >= 0) state.tab = flags.tab;
  rerun(null, false);
  applyDemoFlags(flags);
}

init();
