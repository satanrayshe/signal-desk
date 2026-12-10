/**
 * Signal Desk - tolerant dataset loader.
 * Works in the browser (fetch or folder picker) and in Node (tools/*.mjs).
 * Input: a map of { relativePath: fileText }. Output: one normalised dataset object.
 */

/** Document types that are not official records. */
export const UNOFFICIAL_DOC = /note|blog|third|broker|research|social|news|rumou?r|forum|tip|opinion/i;
/** Series ids treated as the benchmark index. */
export const INDEX_ID = /^(index|nifty|bench|benchmark|market|mkt|idx|nse[_ -]?index|universe)/i;

/** Files larger than this are skipped by the folder picker. */
const MAX_FILE_BYTES = 30e6;
/** Characters of a document searched for a company mention. */
const MENTION_SCAN_CHARS = 600;
/** Company names shorter than this are too ambiguous to match in free text. */
const MIN_NAME_CHARS = 5;
/** Starting level of the equal-weighted index built when no index series is supplied. */
const INDEX_BASE = 100;
/** First two bytes of a gzip stream. */
const GZIP_MAGIC = [0x1f, 0x8b];

/** Parse a number, returning null when it is missing or not finite. */
const num = (v) => { v = parseFloat(v); return isFinite(v) ? v : null; };

/**
 * First non-empty value among several possible keys, ignoring case, spaces and dashes.
 * @param {object} obj record to read
 * @param {string[]} keys candidate keys, in snake_case
 * @returns {*} the value, or undefined
 */
export function pick(obj, keys) {
  if (!obj) return undefined;
  const lower = {};
  Object.keys(obj).forEach((k) => { lower[k.toLowerCase().replace(/[\s-]+/g, '_')] = obj[k]; });
  for (let i = 0; i < keys.length; i++) {
    const v = lower[keys[i]];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

/**
 * Normalise a company id.
 * @param {*} s raw id
 * @returns {string} trimmed id without a "company" prefix
 */
export function normId(s) {
  return String(s == null ? '' : s).trim().replace(/^company[\s_-]*/i, '');
}

/**
 * Parse CSV text with quoted fields; the delimiter (comma, semicolon or tab) is detected.
 * @param {string} text file text
 * @returns {string[][]} non-empty rows
 */
export function parseCSV(text) {
  text = String(text).replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/)[0] || '';
  let delim = ',';
  if (first.split(';').length > first.split(',').length) delim = ';';
  if (first.split('\t').length > first.split(delim).length) delim = '\t';
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

/**
 * Parse CSV text into one object per row, keyed by the header.
 * @param {string} text file text
 * @returns {object[]} rows as objects
 */
export function csvObjects(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const o = {};
    head.forEach((h, i) => { o[h] = r[i] === undefined ? '' : r[i].trim(); });
    return o;
  });
}

/**
 * Index of the first header that matches one of several names.
 * @param {string[]} head normalised header names
 * @param {string[]} names accepted names, in order of preference
 * @returns {number} column index, or -1
 */
export function findCol(head, names) {
  for (let i = 0; i < names.length; i++) {
    const ix = head.indexOf(names[i]);
    if (ix >= 0) return ix;
  }
  return -1;
}

/**
 * Sort date strings chronologically, or naturally when they are not parseable dates.
 * @param {string[]} list dates
 * @returns {string[]} a sorted copy
 */
export function sortDates(list) {
  const allParse = list.every((d) => !isNaN(Date.parse(d)));
  const out = list.slice();
  if (allParse) out.sort((a, b) => Date.parse(a) - Date.parse(b));
  else out.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return out;
}

/**
 * Parse a prices CSV in long or wide form into aligned series.
 * @param {string} text file text
 * @param {string[]} warnings loader notes, appended to
 * @returns {{dates: string[], series: Object<string, {close: number[], volume: number[]}>, sectors: Object<string, string>}}
 */
export function parsePrices(text, warnings) {
  const rows = parseCSV(text);
  if (rows.length < 2) { warnings.push('prices file is empty'); return { dates: [], series: {}, sectors: {} }; }
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  let cDate = findCol(head, ['date', 'day', 'trade_date', 'trading_day', 'timestamp', 'dt', 't', 'time']);
  if (cDate < 0) { cDate = 0; warnings.push('prices: no date column found, using the first column'); }
  const cCo = findCol(head, ['company', 'company_id', 'company_code', 'ticker', 'symbol', 'code', 'scrip', 'name', 'id', 'stock']);
  const cClose = findCol(head, ['close', 'adj_close', 'adjclose', 'adjusted_close', 'close_price', 'price', 'last', 'ltp']);
  const cVol = findCol(head, ['volume', 'vol', 'qty', 'traded_volume', 'shares_traded']);
  const cSec = findCol(head, ['sector', 'industry']);
  const raw = {}, dateSet = {}, sectors = {};
  const put = (id, date, close, vol) => {
    if (!id || !date || !isFinite(close) || close <= 0) return;
    dateSet[date] = 1;
    (raw[id] = raw[id] || {})[date] = [close, isFinite(vol) ? vol : NaN];
  };
  if (cCo >= 0 && cClose >= 0) {
    for (let r = 1; r < rows.length; r++) {
      const id = normId(rows[r][cCo]);
      put(id, String(rows[r][cDate]).trim(), parseFloat(rows[r][cClose]), cVol >= 0 ? parseFloat(rows[r][cVol]) : NaN);
      if (cSec >= 0 && rows[r][cSec]) sectors[id] = rows[r][cSec].trim();
    }
  } else {
    // wide format: date, A01, A02, ...
    for (let r = 1; r < rows.length; r++) {
      for (let i = 0; i < head.length; i++) {
        if (i === cDate) continue;
        put(normId(rows[0][i]), String(rows[r][cDate]).trim(), parseFloat(rows[r][i]), NaN);
      }
    }
  }
  const dates = sortDates(Object.keys(dateSet));
  const series = {};
  Object.keys(raw).forEach((id) => {
    const close = [], volume = [];
    let last = NaN;
    dates.forEach((d) => {
      const v = raw[id][d];
      if (v) { last = v[0]; close.push(v[0]); volume.push(v[1]); }
      else { close.push(last); volume.push(NaN); }
    });
    // back-fill leading gaps
    const firstOk = close.findIndex((x) => isFinite(x));
    for (let k = 0; k < firstOk; k++) close[k] = close[firstOk];
    series[id] = { close, volume };
  });
  return { dates, series, sectors };
}

/**
 * Split a Markdown file into its front matter and body.
 * @param {string} text file text
 * @returns {{meta: Object<string, string>, body: string}}
 */
export function frontMatter(text) {
  const m = /^\ufeff?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  m[1].split(/\r?\n/).forEach((line) => {
    const ix = line.indexOf(':');
    if (ix > 0) meta[line.slice(0, ix).trim().toLowerCase()] = line.slice(ix + 1).trim().replace(/^["']|["']$/g, '');
  });
  return { meta, body: text.slice(m[0].length) };
}

/**
 * Guess a document type from its path or declared type.
 * @param {string} s path or type
 * @returns {string} 'transcript', 'result', 'annual_report', 'filing', 'third_party_note' or 'document'
 */
export function guessDocType(s) {
  s = String(s).toLowerCase();
  if (/transcript|concall|earnings[_ -]?call|call/.test(s)) return 'transcript';
  if (/result|earnings|quarter|q[1-4]/.test(s)) return 'result';
  if (/annual/.test(s)) return 'annual_report';
  if (/filing|announce|disclos|clarif|exchange/.test(s)) return 'filing';
  if (UNOFFICIAL_DOC.test(s)) return 'third_party_note';
  return 'document';
}

/**
 * Normalise one document record.
 * @param {object} o raw record
 * @param {string} path file it came from
 * @returns {object|null} the document, or null when it has no text
 */
export function docFromObject(o, path) {
  let text = pick(o, ['text', 'content', 'body', 'passage', 'raw_text', 'document']);
  const passages = pick(o, ['passages', 'paragraphs', 'sections', 'chunks']);
  if (text === undefined && Array.isArray(passages)) {
    text = passages.map((p) => typeof p === 'string' ? p : (pick(p, ['text', 'content', 'body']) || '')).join('\n\n');
  }
  if (text === undefined) return null;
  return {
    id: String(pick(o, ['id', 'doc_id', 'document_id', 'uid']) || ''),
    company: normId(pick(o, ['company', 'company_id', 'company_code', 'ticker', 'symbol', 'code']) || ''),
    type: String(pick(o, ['type', 'doc_type', 'category', 'kind']) || guessDocType(path)),
    date: String(pick(o, ['date', 'published', 'published_at', 'timestamp', 'filing_date', 'day']) || ''),
    title: String(pick(o, ['title', 'headline', 'name', 'subject']) || ''),
    text: String(text),
    url: String(pick(o, ['url', 'link', 'href']) || ''),
    path
  };
}

/**
 * Parse a document file: JSON or JSONL records, or Markdown/text with optional front matter.
 * @param {string} path file path
 * @param {string} text file text
 * @param {string[]} warnings loader notes, appended to
 * @returns {object[]} documents
 */
export function parseDocFile(path, text, warnings) {
  const base = path.split('/').pop();
  if (/\.jsonl?$/i.test(path)) {
    let arr = parseJsonLoose(text, warnings, path);
    if (!arr) return [];
    if (!Array.isArray(arr)) arr = arr.docs || arr.documents || arr.items || [arr];
    return arr.map((o, i) => {
      const d = docFromObject(o, path);
      if (d && !d.id) d.id = base.replace(/\.[^.]+$/, '') + (arr.length > 1 ? '#' + (i + 1) : '');
      return d;
    }).filter(Boolean);
  }
  const fm = frontMatter(text);
  const d = docFromObject(Object.assign({ text: fm.body }, fm.meta), path);
  if (!d.id) d.id = base.replace(/\.[^.]+$/, '');
  if (!d.title) {
    const h = /^#\s+(.+)$/m.exec(fm.body);
    d.title = h ? h[1].trim() : d.id;
  }
  return [d];
}

/**
 * Parse JSON, falling back to JSONL with unparseable lines skipped.
 * @param {string} text file text
 * @param {string[]} warnings loader notes, appended to
 * @param {string} path file path, used in warnings
 * @returns {*} the parsed value, or null
 */
export function parseJsonLoose(text, warnings, path) {
  text = String(text).replace(/^\ufeff/, '');
  try { return JSON.parse(text); } catch { /* maybe JSONL */ }
  const out = [];
  let bad = 0;
  text.split(/\r?\n/).forEach((line) => {
    line = line.trim();
    if (!line) return;
    try { out.push(JSON.parse(line)); } catch { bad++; }
  });
  if (!out.length) { warnings.push(path + ': could not parse JSON'); return null; }
  if (bad) warnings.push(path + ': skipped ' + bad + ' unparseable lines');
  return out;
}

/**
 * Classify a source from its declared type and its name.
 * @param {string} explicit declared source type, if any
 * @param {string} source publisher or platform name
 * @returns {string} 'official', 'social', 'blog', 'news' or 'unknown'
 */
export function sourceType(explicit, source) {
  const s = (String(explicit || '') + ' ' + String(source || '')).toLowerCase();
  if (/official|exchange|\bnse\b|\bbse\b|sebi|\brbi\b|regulator|filing|press release|ministry|government|gov\.in|\bpib\b/.test(s)) return 'official';
  if (/social|twitter|tweet|x\.com|reddit|telegram|whatsapp|forum|stocktwits|youtube|facebook|instagram|linkedin|threads|post|chat/.test(s)) return 'social';
  if (/blog|substack|medium|newsletter|opinion|tipster/.test(s)) return 'blog';
  if (/news|times|wire|reuters|pti|mint|standard|express|tv|journal|press|media|daily|herald|business/.test(s)) return 'news';
  return 'unknown';
}

/**
 * Normalise one feed record.
 * @param {object} o raw record
 * @param {number} i position, used for a fallback id
 * @param {string} path file it came from
 * @returns {object} feed item
 */
export function feedFromObject(o, i, path) {
  const title = String(pick(o, ['title', 'headline', 'subject']) || '');
  const text = String(pick(o, ['text', 'content', 'body', 'message', 'post', 'summary', 'description']) || '');
  const comp = pick(o, ['companies', 'company', 'company_id', 'tickers', 'ticker', 'symbols', 'symbol', 'entities', 'code']);
  const companies = comp === undefined ? [] : (Array.isArray(comp) ? comp : String(comp).split(/[,;|]/)).map(normId).filter(Boolean);
  const source = String(pick(o, ['source', 'publisher', 'outlet', 'platform', 'site', 'channel']) || '');
  return {
    id: String(pick(o, ['id', 'item_id', 'post_id', 'uid']) || ('feed-' + (i + 1))),
    date: String(pick(o, ['date', 'timestamp', 'time', 'published_at', 'published', 'created_at', 'day']) || ''),
    source,
    sourceType: sourceType(pick(o, ['source_type', 'type', 'kind', 'category', 'medium']), source),
    author: String(pick(o, ['author', 'user', 'handle', 'account', 'username', 'byline']) || ''),
    accountAgeDays: num(pick(o, ['account_age_days', 'account_age', 'age_days'])),
    followers: num(pick(o, ['followers', 'follower_count'])),
    verified: !!pick(o, ['verified', 'is_verified']),
    companies,
    title,
    text,
    url: String(pick(o, ['url', 'link', 'href', 'source_url']) || ''),
    path
  };
}

/**
 * Normalise one macro record.
 * @param {object} o raw record
 * @param {number} i position, used for a fallback id
 * @returns {object} macro record
 */
export function macroFromObject(o, i) {
  return {
    id: String(pick(o, ['id', 'event_id']) || ('macro-' + (i + 1))),
    date: String(pick(o, ['date', 'timestamp', 'day', 'published']) || ''),
    type: String(pick(o, ['type', 'event', 'category', 'kind', 'indicator']) || ''),
    title: String(pick(o, ['title', 'headline', 'name']) || ''),
    text: String(pick(o, ['text', 'description', 'content', 'body', 'summary', 'statement']) || ''),
    value: num(pick(o, ['value', 'actual', 'rate', 'new_rate', 'level'])),
    previous: num(pick(o, ['previous', 'prior', 'old_rate', 'expected', 'consensus'])),
    changeBps: num(pick(o, ['change_bps', 'delta_bps', 'bps', 'change']))
  };
}

/**
 * Find the array in a parsed JSON value: the value itself or one of several wrapper keys.
 * @param {*} j parsed JSON
 * @param {string[]} keys wrapper keys to try
 * @returns {Array} the records, or the value wrapped in an array
 */
export function asArray(j, keys) {
  if (Array.isArray(j)) return j;
  if (!j) return [];
  for (let i = 0; i < keys.length; i++) if (Array.isArray(j[keys[i]])) return j[keys[i]];
  return [j];
}

/**
 * Build one normalised dataset from a map of files.
 * @param {Object<string, string>} files file text by relative path, e.g. { 'prices.csv': '...', 'docs/a.md': '...' }
 * @param {{label?: string, synthetic?: boolean, fetched_at?: string, sources?: object}} [meta] manifest fields
 * @returns {object} dataset { label, dates, companies, prices, index, docs, feed, macro, warnings, ... }
 */
export function buildDataset(files, meta) {
  meta = meta || {};
  const warnings = [];
  const ds = { label: meta.label || 'Dataset', synthetic: !!meta.synthetic, fetchedAt: meta.fetched_at || null, sources: meta.sources || null, priceFile: 'prices', companyFile: 'companies', warnings, dates: [], companies: [], prices: {}, index: [], docs: [], feed: [], macro: [] };
  const paths = Object.keys(files).map((p) => p.replace(/\\/g, '/'));
  const sectors = {}, fundamentals = {};
  let priceText = null;

  paths.forEach((p) => {
    const base = p.split('/').pop().toLowerCase();
    const dir = p.toLowerCase().split('/').slice(0, -1).join('/');
    const text = files[p];
    if (/\.json$/.test(base) && /^(prices?|ohlcv?|quotes?)/.test(base)) {
      // JSON price records: { records: [{ date, ticker, close, volume }] } -> same path as CSV
      const recs = asArray(parseJsonLoose(text, warnings, p), ['records', 'prices', 'rows', 'data']);
      const lines = ['date,company,close,volume'];
      recs.forEach((r) => {
        lines.push([pick(r, ['date', 'day', 'timestamp']), pick(r, ['ticker', 'company', 'symbol', 'code', 'id']), pick(r, ['close', 'adj_close', 'price']), pick(r, ['volume', 'vol']) || ''].join(','));
      });
      priceText = lines.join('\n'); ds.priceFile = p; return;
    }
    if (base === 'manifest.json' || base === 'active.json' || /^readme/.test(base)) return;
    if (/\.csv$/.test(base) && /price|ohlc|quote|market_data|stock/.test(base) && !dir.match(/docs|filing|transcript/)) {
      if (priceText === null) { priceText = text; ds.priceFile = p; } return;
    }
    if (/^(companies|company|universe|metadata|fundamentals|sectors?)[\w-]*\.(json|csv)$/.test(base)) {
      let list = /\.csv$/.test(base) ? csvObjects(text) : asArray(parseJsonLoose(text, warnings, p), ['companies', 'universe', 'items']);
      if (list.length === 1 && !pick(list[0], ['id', 'company', 'ticker', 'symbol', 'code', 'company_id'])) {
        // object keyed by company id
        const obj = list[0];
        list = Object.keys(obj).map((k) => Object.assign({ id: k }, typeof obj[k] === 'object' ? obj[k] : { sector: obj[k] }));
      }
      list.forEach((o) => {
        const id = normId(pick(o, ['id', 'company', 'company_id', 'company_code', 'ticker', 'symbol', 'code']) || '');
        if (!id) return;
        const f = (keys) => num(pick(o, keys));
        ds.companyFile = p;
        fundamentals[id] = {
          name: pick(o, ['name', 'display_name', 'label']),
          sector: pick(o, ['sector', 'industry']),
          pe: f(['pe', 'p_e', 'pe_ratio', 'price_to_earnings', 'trailing_pe']),
          de: f(['debt_to_equity', 'de', 'd_e', 'de_ratio', 'leverage'])
        };
      });
      return;
    }
    if (/^(feed|news|social|posts?|tweets?|headlines?|sentiment)[\w-]*\.(jsonl?|csv)$/.test(base)) {
      const items = /\.csv$/.test(base) ? csvObjects(text) : asArray(parseJsonLoose(text, warnings, p), ['items', 'feed', 'news', 'posts', 'data']);
      const offset = ds.feed.length;
      items.forEach((o, i) => { if (o && typeof o === 'object') ds.feed.push(feedFromObject(o, offset + i, p)); });
      return;
    }
    if (/^(macro|rbi|events?|economy|inflation)[\w-]*\.(jsonl?|csv)$/.test(base)) {
      const ev = /\.csv$/.test(base) ? csvObjects(text) : asArray(parseJsonLoose(text, warnings, p), ['events', 'macro', 'items', 'data']);
      const off = ds.macro.length;
      ev.forEach((o, i) => { if (o && typeof o === 'object') ds.macro.push(macroFromObject(o, off + i)); });
      return;
    }
    if (/\.(md|txt|jsonl?|markdown)$/.test(base)) {
      parseDocFile(p, text, warnings).forEach((d) => { ds.docs.push(d); });
      return;
    }
    if (/\.csv$/.test(base) && priceText === null) { priceText = text; return; }
    warnings.push('ignored file: ' + p);
  });

  if (priceText === null) warnings.push('no prices CSV found (expected prices.csv)');
  const pr = parsePrices(priceText || '', warnings);
  ds.dates = pr.dates;
  Object.keys(pr.sectors).forEach((k) => { sectors[k] = pr.sectors[k]; });

  const ids = Object.keys(pr.series);
  const indexId = ids.filter((id) => INDEX_ID.test(id))[0];
  ids.forEach((id) => {
    if (id === indexId) return;
    const f = fundamentals[id] || {};
    ds.prices[id] = pr.series[id];
    ds.companies.push({ id, name: f.name || ('Company ' + id), sector: f.sector || sectors[id] || 'Unclassified', pe: f.pe == null ? null : f.pe, de: f.de == null ? null : f.de });
  });
  ds.companies.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  if (indexId) { ds.index = pr.series[indexId].close; ds.indexSource = 'provided (' + indexId + ')'; }
  else {
    // equal-weighted index of the universe
    const idx = [INDEX_BASE];
    for (let t = 1; t < ds.dates.length; t++) {
      let s = 0, n = 0;
      ds.companies.forEach((c) => {
        const cl = ds.prices[c.id].close;
        if (isFinite(cl[t]) && isFinite(cl[t - 1]) && cl[t - 1] > 0) { s += cl[t] / cl[t - 1] - 1; n++; }
      });
      idx.push(idx[t - 1] * (1 + (n ? s / n : 0)));
    }
    ds.index = idx;
    ds.indexSource = 'equal-weighted average of the universe (no index series supplied)';
  }
  finalize(ds);
  return ds;
}

/**
 * Trading-day index for a date: an exact match, or the last trading day on or before it.
 * @param {object} ds dataset
 * @param {string} date date or timestamp
 * @returns {number|null} day index, or null when no date is given
 */
export function dayOf(ds, date) {
  const n = ds.dates.length;
  if (!n) return 0;
  if (!date) return null;
  const d = String(date).trim();
  let ix = ds.dates.indexOf(d);
  if (ix >= 0) return ix;
  ix = ds.dates.indexOf(d.slice(0, 10));
  if (ix >= 0) return ix;
  const tv = Date.parse(d), allParse = !isNaN(tv) && !isNaN(Date.parse(ds.dates[0]));
  let pos = -1;
  for (let i = 0; i < n; i++) {
    const le = allParse ? Date.parse(ds.dates[i]) <= tv : ds.dates[i].localeCompare(d, undefined, { numeric: true }) <= 0;
    if (le) pos = i; else break;
  }
  return Math.max(pos, 0);
}

/**
 * Assign day indexes, company links and combined text. Safe to call again after adding items.
 * @param {object} ds dataset, updated in place
 * @returns {object} the same dataset
 */
export function finalize(ds) {
  const last = Math.max(ds.dates.length - 1, 0);
  const known = ds.companies.map((c) => c.id);
  const mention = known.length ? new RegExp('(?:^|[^A-Za-z0-9])(' + known.slice().sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![A-Za-z0-9])', 'g') : null;
  const mentions = (text) => {
    const out = [];
    let m;
    if (!mention) return out;
    mention.lastIndex = 0;
    while ((m = mention.exec(text))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
    const lower = text.toLowerCase();
    ds.companies.forEach((c) => {
      const nm = String(c.name || '').toLowerCase();
      if (nm.length >= MIN_NAME_CHARS && out.indexOf(c.id) < 0 && lower.indexOf(nm) >= 0) out.push(c.id);
    });
    return out;
  };
  const seen = {};
  const uniq = (id) => {
    const base = id;
    let k = 2;
    while (seen[id]) id = base + '-' + (k++);
    seen[id] = 1;
    return id;
  };
  ds.docs.forEach((d) => {
    if (d._done) { seen[d.id] = 1; return; }
    d.id = uniq(d.id || 'doc');
    d.full = d.text;
    if (!d.company || known.indexOf(d.company) < 0) {
      const m = mentions(d.id + ' ' + d.title + ' ' + d.text.slice(0, MENTION_SCAN_CHARS));
      d.company = m[0] || '';
    }
    const day = dayOf(ds, d.date);
    d.day = day == null ? 0 : day;
    d.official = !UNOFFICIAL_DOC.test(d.type);
    d.origin = 'doc';
    d._done = true;
  });
  ds.feed.forEach((f) => {
    if (f._done) { seen[f.id] = 1; return; }
    f.id = uniq(f.id);
    f.full = (f.title ? f.title + '\n' : '') + f.text;
    f.companies = f.companies.filter((c) => known.indexOf(c) >= 0);
    if (!f.companies.length) f.companies = mentions(f.full);
    const day = dayOf(ds, f.date);
    f.day = day == null ? last : day;
    f.origin = 'feed';
    f._done = true;
  });
  ds.macro.forEach((m) => {
    if (m._done) { seen[m.id] = 1; return; }
    m.id = uniq(m.id);
    m.full = (m.title ? m.title + '\n' : '') + m.text;
    const day = dayOf(ds, m.date);
    m.day = day == null ? last : day;
    m.origin = 'macro';
    m._done = true;
  });
  return ds;
}

/**
 * Add a document (for example a broker note) to a loaded dataset. Dated on the latest trading day.
 * @param {object} ds dataset, updated in place
 * @param {object} o raw document record
 * @returns {object} the normalised document
 */
export function addDocument(ds, o) {
  const doc = docFromObject(o, 'added in browser');
  if (!doc.date) doc.date = ds.dates[ds.dates.length - 1] || '';
  if (!doc.id) doc.id = 'doc-added';
  doc.userAdded = true;
  ds.docs.push(doc);
  finalize(ds);
  return doc;
}

/**
 * Add one feed item to a loaded dataset. Dated on the latest trading day unless a date is given.
 * @param {object} ds dataset, updated in place
 * @param {object} o raw feed record
 * @returns {object} the normalised feed item
 */
export function addFeedItem(ds, o) {
  const item = feedFromObject(o, ds.feed.length, 'added in browser');
  if (!item.date) item.date = ds.dates[ds.dates.length - 1] || '';
  item.userAdded = true;
  ds.feed.push(item);
  finalize(ds);
  return item;
}

/**
 * Decode fetched bytes as UTF-8 text, gunzipping first when they start with the
 * gzip magic number. The large snapshot files are stored as .json.gz; checking the
 * bytes (not the name) also works if a server has already decoded them.
 * @param {ArrayBuffer} buf fetched bytes
 * @returns {Promise<string>} the text
 */
function bytesToText(buf) {
  const u = new Uint8Array(buf);
  if (u.length > 2 && u[0] === GZIP_MAGIC[0] && u[1] === GZIP_MAGIC[1]) {
    if (typeof DecompressionStream !== 'function') return Promise.reject(new Error('This browser cannot decompress the data snapshot'));
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  return Promise.resolve(new TextDecoder('utf-8').decode(u));
}

/**
 * Browser: load a dataset folder that carries a manifest.json listing its files.
 * @param {string} base folder URL
 * @returns {Promise<object>} the dataset
 */
export function loadFromUrl(base) {
  base = base.replace(/\/+$/, '');
  return fetch(base + '/manifest.json', { cache: 'no-cache' }).then((r) => {
    if (!r.ok) throw new Error('manifest.json not found in ' + base);
    return r.json();
  }).then((man) => {
    const list = man.files || [];
    return Promise.all(list.map((p) => fetch(base + '/' + p, { cache: 'no-cache' }).then((r) => r.ok ? r.arrayBuffer().then(bytesToText) : null))).then((texts) => {
      const files = {};
      list.forEach((p, i) => { if (texts[i] !== null) files[p.replace(/\.gz$/i, '')] = texts[i]; });
      return buildDataset(files, { label: man.label || base, synthetic: !!man.synthetic, fetched_at: man.fetched_at, sources: man.sources });
    });
  });
}

/**
 * Browser: load from an <input type="file" webkitdirectory> selection. No upload, files stay local.
 * @param {FileList} fileList the selected files
 * @param {string} [label] name shown for the dataset
 * @returns {Promise<object>} the dataset
 */
export function loadFromFileList(fileList, label) {
  const arr = Array.prototype.slice.call(fileList).filter((f) => /\.(csv|json|jsonl|md|txt|markdown)$/i.test(f.name) && f.size < MAX_FILE_BYTES);
  return Promise.all(arr.map((f) => f.text())).then((texts) => {
    const files = {};
    arr.forEach((f, i) => {
      const rel = (f.webkitRelativePath || f.name).split('/');
      if (rel.length > 1) rel.shift();
      files[rel.join('/')] = texts[i];
    });
    return buildDataset(files, { label: label || 'Local folder', synthetic: false });
  });
}
