/* Signal Desk - tolerant dataset loader.
 * Works in the browser (fetch or folder picker) and in Node (tools/*.mjs).
 * Input: a map of { relativePath: fileText }. Output: one normalised dataset object.
 */

export const UNOFFICIAL_DOC = /note|blog|third|broker|research|social|news|rumou?r|forum|tip|opinion/i;
export const INDEX_ID = /^(index|nifty|bench|benchmark|market|mkt|idx|nse[_ -]?index|universe)/i;

export function pick(obj, keys) {
  if (!obj) return undefined;
  var lower = {};
  Object.keys(obj).forEach(function (k) { lower[k.toLowerCase().replace(/[\s-]+/g, '_')] = obj[k]; });
  for (var i = 0; i < keys.length; i++) {
    var v = lower[keys[i]];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

export function normId(s) {
  return String(s == null ? '' : s).trim().replace(/^company[\s_-]*/i, '');
}

export function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  var first = text.split(/\r?\n/)[0] || '';
  var delim = ',';
  if (first.split(';').length > first.split(',').length) delim = ';';
  if (first.split('\t').length > first.split(delim).length) delim = '\t';
  var rows = [], row = [], cur = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
}

export function csvObjects(text) {
  var rows = parseCSV(text);
  if (!rows.length) return [];
  var head = rows[0].map(function (h) { return h.trim(); });
  return rows.slice(1).map(function (r) {
    var o = {};
    head.forEach(function (h, i) { o[h] = r[i] === undefined ? '' : r[i].trim(); });
    return o;
  });
}

export function findCol(head, names) {
  for (var i = 0; i < names.length; i++) {
    var ix = head.indexOf(names[i]);
    if (ix >= 0) return ix;
  }
  return -1;
}

export function sortDates(list) {
  var allParse = list.every(function (d) { return !isNaN(Date.parse(d)); });
  var out = list.slice();
  if (allParse) out.sort(function (a, b) { return Date.parse(a) - Date.parse(b); });
  else out.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
  return out;
}

export function parsePrices(text, warnings) {
  var rows = parseCSV(text);
  if (rows.length < 2) { warnings.push('prices file is empty'); return { dates: [], series: {}, sectors: {} }; }
  var head = rows[0].map(function (h) { return h.trim().toLowerCase().replace(/[\s-]+/g, '_'); });
  var cDate = findCol(head, ['date', 'day', 'trade_date', 'trading_day', 'timestamp', 'dt', 't', 'time']);
  if (cDate < 0) { cDate = 0; warnings.push('prices: no date column found, using the first column'); }
  var cCo = findCol(head, ['company', 'company_id', 'company_code', 'ticker', 'symbol', 'code', 'scrip', 'name', 'id', 'stock']);
  var cClose = findCol(head, ['close', 'adj_close', 'adjclose', 'adjusted_close', 'close_price', 'price', 'last', 'ltp']);
  var cVol = findCol(head, ['volume', 'vol', 'qty', 'traded_volume', 'shares_traded']);
  var cSec = findCol(head, ['sector', 'industry']);
  var raw = {}, dateSet = {}, sectors = {};
  function put(id, date, close, vol) {
    if (!id || !date || !isFinite(close) || close <= 0) return;
    dateSet[date] = 1;
    (raw[id] = raw[id] || {})[date] = [close, isFinite(vol) ? vol : NaN];
  }
  var r, i;
  if (cCo >= 0 && cClose >= 0) {
    for (r = 1; r < rows.length; r++) {
      var id = normId(rows[r][cCo]);
      put(id, String(rows[r][cDate]).trim(), parseFloat(rows[r][cClose]), cVol >= 0 ? parseFloat(rows[r][cVol]) : NaN);
      if (cSec >= 0 && rows[r][cSec]) sectors[id] = rows[r][cSec].trim();
    }
  } else {
    // wide format: date, A01, A02, ...
    for (r = 1; r < rows.length; r++) {
      for (i = 0; i < head.length; i++) {
        if (i === cDate) continue;
        put(normId(rows[0][i]), String(rows[r][cDate]).trim(), parseFloat(rows[r][i]), NaN);
      }
    }
  }
  var dates = sortDates(Object.keys(dateSet));
  var series = {};
  Object.keys(raw).forEach(function (id) {
    var close = [], volume = [], last = NaN;
    dates.forEach(function (d) {
      var v = raw[id][d];
      if (v) { last = v[0]; close.push(v[0]); volume.push(v[1]); }
      else { close.push(last); volume.push(NaN); }
    });
    // back-fill leading gaps
    var firstOk = close.findIndex(function (x) { return isFinite(x); });
    for (var k = 0; k < firstOk; k++) close[k] = close[firstOk];
    series[id] = { close: close, volume: volume };
  });
  return { dates: dates, series: series, sectors: sectors };
}

export function frontMatter(text) {
  var m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  var meta = {};
  m[1].split(/\r?\n/).forEach(function (line) {
    var ix = line.indexOf(':');
    if (ix > 0) meta[line.slice(0, ix).trim().toLowerCase()] = line.slice(ix + 1).trim().replace(/^["']|["']$/g, '');
  });
  return { meta: meta, body: text.slice(m[0].length) };
}

export function guessDocType(s) {
  s = String(s).toLowerCase();
  if (/transcript|concall|earnings[_ -]?call|call/.test(s)) return 'transcript';
  if (/result|earnings|quarter|q[1-4]/.test(s)) return 'result';
  if (/annual/.test(s)) return 'annual_report';
  if (/filing|announce|disclos|clarif|exchange/.test(s)) return 'filing';
  if (UNOFFICIAL_DOC.test(s)) return 'third_party_note';
  return 'document';
}

export function docFromObject(o, path) {
  var text = pick(o, ['text', 'content', 'body', 'passage', 'raw_text', 'document']);
  var passages = pick(o, ['passages', 'paragraphs', 'sections', 'chunks']);
  if (text === undefined && Array.isArray(passages)) {
    text = passages.map(function (p) { return typeof p === 'string' ? p : (pick(p, ['text', 'content', 'body']) || ''); }).join('\n\n');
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
    path: path
  };
}

export function parseDocFile(path, text, warnings) {
  var base = path.split('/').pop();
  if (/\.jsonl?$/i.test(path)) {
    var arr = parseJsonLoose(text, warnings, path);
    if (!arr) return [];
    if (!Array.isArray(arr)) arr = arr.docs || arr.documents || arr.items || [arr];
    return arr.map(function (o, i) {
      var d = docFromObject(o, path);
      if (d && !d.id) d.id = base.replace(/\.[^.]+$/, '') + (arr.length > 1 ? '#' + (i + 1) : '');
      return d;
    }).filter(Boolean);
  }
  var fm = frontMatter(text);
  var d = docFromObject(Object.assign({ text: fm.body }, fm.meta), path);
  if (!d.id) d.id = base.replace(/\.[^.]+$/, '');
  if (!d.title) {
    var h = /^#\s+(.+)$/m.exec(fm.body);
    d.title = h ? h[1].trim() : d.id;
  }
  return [d];
}

export function parseJsonLoose(text, warnings, path) {
  text = String(text).replace(/^﻿/, '');
  try { return JSON.parse(text); } catch (e) { /* maybe JSONL */ }
  var out = [], bad = 0;
  text.split(/\r?\n/).forEach(function (line) {
    line = line.trim();
    if (!line) return;
    try { out.push(JSON.parse(line)); } catch (e) { bad++; }
  });
  if (!out.length) { warnings.push(path + ': could not parse JSON'); return null; }
  if (bad) warnings.push(path + ': skipped ' + bad + ' unparseable lines');
  return out;
}

export function sourceType(explicit, source) {
  var s = (String(explicit || '') + ' ' + String(source || '')).toLowerCase();
  if (/official|exchange|\bnse\b|\bbse\b|sebi|\brbi\b|regulator|filing|press release|ministry|government|gov\.in|\bpib\b/.test(s)) return 'official';
  if (/social|twitter|tweet|x\.com|reddit|telegram|whatsapp|forum|stocktwits|youtube|facebook|instagram|linkedin|threads|post|chat/.test(s)) return 'social';
  if (/blog|substack|medium|newsletter|opinion|tipster/.test(s)) return 'blog';
  if (/news|times|wire|reuters|pti|mint|standard|express|tv|journal|press|media|daily|herald|business/.test(s)) return 'news';
  return 'unknown';
}

export function feedFromObject(o, i, path) {
  var title = String(pick(o, ['title', 'headline', 'subject']) || '');
  var text = String(pick(o, ['text', 'content', 'body', 'message', 'post', 'summary', 'description']) || '');
  var comp = pick(o, ['companies', 'company', 'company_id', 'tickers', 'ticker', 'symbols', 'symbol', 'entities', 'code']);
  var companies = comp === undefined ? [] : (Array.isArray(comp) ? comp : String(comp).split(/[,;|]/)).map(normId).filter(Boolean);
  var source = String(pick(o, ['source', 'publisher', 'outlet', 'platform', 'site', 'channel']) || '');
  var num = function (v) { v = parseFloat(v); return isFinite(v) ? v : null; };
  return {
    id: String(pick(o, ['id', 'item_id', 'post_id', 'uid']) || ('feed-' + (i + 1))),
    date: String(pick(o, ['date', 'timestamp', 'time', 'published_at', 'published', 'created_at', 'day']) || ''),
    source: source,
    sourceType: sourceType(pick(o, ['source_type', 'type', 'kind', 'category', 'medium']), source),
    author: String(pick(o, ['author', 'user', 'handle', 'account', 'username', 'byline']) || ''),
    accountAgeDays: num(pick(o, ['account_age_days', 'account_age', 'age_days'])),
    followers: num(pick(o, ['followers', 'follower_count'])),
    verified: !!pick(o, ['verified', 'is_verified']),
    companies: companies,
    title: title,
    text: text,
    url: String(pick(o, ['url', 'link', 'href', 'source_url']) || ''),
    path: path
  };
}

export function macroFromObject(o, i) {
  var num = function (v) { v = parseFloat(v); return isFinite(v) ? v : null; };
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

export function asArray(j, keys) {
  if (Array.isArray(j)) return j;
  if (!j) return [];
  for (var i = 0; i < keys.length; i++) if (Array.isArray(j[keys[i]])) return j[keys[i]];
  return [j];
}

/* files: { 'prices.csv': '...', 'docs/a.md': '...', ... }  meta: { label, synthetic } */
export function buildDataset(files, meta) {
  meta = meta || {};
  var warnings = [];
  var ds = { label: meta.label || 'Dataset', synthetic: !!meta.synthetic, fetchedAt: meta.fetched_at || null, sources: meta.sources || null, priceFile: 'prices', companyFile: 'companies', warnings: warnings, dates: [], companies: [], prices: {}, index: [], docs: [], feed: [], macro: [] };
  var paths = Object.keys(files).map(function (p) { return p.replace(/\\/g, '/'); });
  var sectors = {}, fundamentals = {};
  var priceText = null;

  paths.forEach(function (p) {
    var base = p.split('/').pop().toLowerCase();
    var dir = p.toLowerCase().split('/').slice(0, -1).join('/');
    var text = files[p];
    if (/\.json$/.test(base) && /^(prices?|ohlcv?|quotes?)/.test(base)) {
      // JSON price records: { records: [{ date, ticker, close, volume }] } -> same path as CSV
      var recs = asArray(parseJsonLoose(text, warnings, p), ['records', 'prices', 'rows', 'data']);
      var lines = ['date,company,close,volume'];
      recs.forEach(function (r) {
        lines.push([pick(r, ['date', 'day', 'timestamp']), pick(r, ['ticker', 'company', 'symbol', 'code', 'id']), pick(r, ['close', 'adj_close', 'price']), pick(r, ['volume', 'vol']) || ''].join(','));
      });
      priceText = lines.join('\n'); ds.priceFile = p; return;
    }
    if (base === 'manifest.json' || base === 'active.json' || /^readme/.test(base)) return;
    if (/\.csv$/.test(base) && /price|ohlc|quote|market_data|stock/.test(base) && !dir.match(/docs|filing|transcript/)) {
      if (priceText === null) { priceText = text; ds.priceFile = p; } return;
    }
    if (/^(companies|company|universe|metadata|fundamentals|sectors?)[\w-]*\.(json|csv)$/.test(base)) {
      var list = /\.csv$/.test(base) ? csvObjects(text) : asArray(parseJsonLoose(text, warnings, p), ['companies', 'universe', 'items']);
      if (list.length === 1 && !pick(list[0], ['id', 'company', 'ticker', 'symbol', 'code', 'company_id'])) {
        // object keyed by company id
        var obj = list[0];
        list = Object.keys(obj).map(function (k) { return Object.assign({ id: k }, typeof obj[k] === 'object' ? obj[k] : { sector: obj[k] }); });
      }
      list.forEach(function (o) {
        var id = normId(pick(o, ['id', 'company', 'company_id', 'company_code', 'ticker', 'symbol', 'code']) || '');
        if (!id) return;
        var f = function (keys) { var v = parseFloat(pick(o, keys)); return isFinite(v) ? v : null; };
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
      var items = /\.csv$/.test(base) ? csvObjects(text) : asArray(parseJsonLoose(text, warnings, p), ['items', 'feed', 'news', 'posts', 'data']);
      var offset = ds.feed.length;
      items.forEach(function (o, i) { if (o && typeof o === 'object') ds.feed.push(feedFromObject(o, offset + i, p)); });
      return;
    }
    if (/^(macro|rbi|events?|economy|inflation)[\w-]*\.(jsonl?|csv)$/.test(base)) {
      var ev = /\.csv$/.test(base) ? csvObjects(text) : asArray(parseJsonLoose(text, warnings, p), ['events', 'macro', 'items', 'data']);
      var off = ds.macro.length;
      ev.forEach(function (o, i) { if (o && typeof o === 'object') ds.macro.push(macroFromObject(o, off + i)); });
      return;
    }
    if (/\.(md|txt|jsonl?|markdown)$/.test(base)) {
      parseDocFile(p, text, warnings).forEach(function (d) { ds.docs.push(d); });
      return;
    }
    if (/\.csv$/.test(base) && priceText === null) { priceText = text; return; }
    warnings.push('ignored file: ' + p);
  });

  if (priceText === null) warnings.push('no prices CSV found (expected prices.csv)');
  var pr = parsePrices(priceText || '', warnings);
  ds.dates = pr.dates;
  Object.keys(pr.sectors).forEach(function (k) { sectors[k] = pr.sectors[k]; });

  var ids = Object.keys(pr.series);
  var indexId = ids.filter(function (id) { return INDEX_ID.test(id); })[0];
  ids.forEach(function (id) {
    if (id === indexId) return;
    var f = fundamentals[id] || {};
    ds.prices[id] = pr.series[id];
    ds.companies.push({ id: id, name: f.name || ('Company ' + id), sector: f.sector || sectors[id] || 'Unclassified', pe: f.pe == null ? null : f.pe, de: f.de == null ? null : f.de });
  });
  ds.companies.sort(function (a, b) { return a.id.localeCompare(b.id, undefined, { numeric: true }); });
  if (indexId) { ds.index = pr.series[indexId].close; ds.indexSource = 'provided (' + indexId + ')'; }
  else {
    // equal-weighted index of the universe
    var idx = [100];
    for (var t = 1; t < ds.dates.length; t++) {
      var s = 0, n = 0;
      ds.companies.forEach(function (c) {
        var cl = ds.prices[c.id].close;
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

export function dayOf(ds, date) {
  var n = ds.dates.length;
  if (!n) return 0;
  if (!date) return null;
  var d = String(date).trim();
  var ix = ds.dates.indexOf(d);
  if (ix >= 0) return ix;
  ix = ds.dates.indexOf(d.slice(0, 10));
  if (ix >= 0) return ix;
  var tv = Date.parse(d), allParse = !isNaN(tv) && !isNaN(Date.parse(ds.dates[0]));
  var pos = -1;
  for (var i = 0; i < n; i++) {
    var le = allParse ? Date.parse(ds.dates[i]) <= tv : ds.dates[i].localeCompare(d, undefined, { numeric: true }) <= 0;
    if (le) pos = i; else break;
  }
  return Math.max(pos, 0);
}

/* assigns day indexes, company links and combined text. Safe to call again after adding feed items. */
export function finalize(ds) {
  var last = Math.max(ds.dates.length - 1, 0);
  var known = ds.companies.map(function (c) { return c.id; });
  var mention = known.length ? new RegExp('(?:^|[^A-Za-z0-9])(' + known.slice().sort(function (a, b) { return b.length - a.length; }).map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')(?![A-Za-z0-9])', 'g') : null;
  function mentions(text) {
    var out = [], m;
    if (!mention) return out;
    mention.lastIndex = 0;
    while ((m = mention.exec(text))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
    var lower = text.toLowerCase();
    ds.companies.forEach(function (c) {
      var nm = String(c.name || '').toLowerCase();
      if (nm.length >= 5 && out.indexOf(c.id) < 0 && lower.indexOf(nm) >= 0) out.push(c.id);
    });
    return out;
  }
  var seen = {};
  function uniq(id) { var base = id, k = 2; while (seen[id]) id = base + '-' + (k++); seen[id] = 1; return id; }
  ds.docs.forEach(function (d) {
    if (d._done) { seen[d.id] = 1; return; }
    d.id = uniq(d.id || 'doc');
    d.full = d.text;
    if (!d.company || known.indexOf(d.company) < 0) {
      var m = mentions(d.id + ' ' + d.title + ' ' + d.text.slice(0, 600));
      d.company = m[0] || '';
    }
    var day = dayOf(ds, d.date);
    d.day = day == null ? 0 : day;
    d.official = !UNOFFICIAL_DOC.test(d.type);
    d.origin = 'doc';
    d._done = true;
  });
  ds.feed.forEach(function (f) {
    if (f._done) { seen[f.id] = 1; return; }
    f.id = uniq(f.id);
    f.full = (f.title ? f.title + '\n' : '') + f.text;
    f.companies = f.companies.filter(function (c) { return known.indexOf(c) >= 0; });
    if (!f.companies.length) f.companies = mentions(f.full);
    var day = dayOf(ds, f.date);
    f.day = day == null ? last : day;
    f.origin = 'feed';
    f._done = true;
  });
  ds.macro.forEach(function (m) {
    if (m._done) { seen[m.id] = 1; return; }
    m.id = uniq(m.id);
    m.full = (m.title ? m.title + '\n' : '') + m.text;
    var day = dayOf(ds, m.date);
    m.day = day == null ? last : day;
    m.origin = 'macro';
    m._done = true;
  });
  return ds;
}

/**
 * Add a document (for example a broker note) to a loaded dataset. Dated on the latest trading day.
 * @returns {object} the normalised document
 */
export function addDocument(ds, o) {
  var doc = docFromObject(o, 'added in browser');
  if (!doc.date) doc.date = ds.dates[ds.dates.length - 1] || '';
  if (!doc.id) doc.id = 'doc-added';
  doc.userAdded = true;
  ds.docs.push(doc);
  finalize(ds);
  return doc;
}

/**
 * Add one feed item to a loaded dataset. Dated on the latest trading day unless a date is given.
 * @returns {object} the normalised feed item
 */
export function addFeedItem(ds, o) {
  var item = feedFromObject(o, ds.feed.length, 'added in browser');
  if (!item.date) item.date = ds.dates[ds.dates.length - 1] || '';
  item.userAdded = true;
  ds.feed.push(item);
  finalize(ds);
  return item;
}

/*
 * Decode fetched bytes as UTF-8 text, gunzipping first when they start with the
 * gzip magic number. The large snapshot files are stored as .json.gz; checking the
 * bytes (not the name) also works if a server has already decoded them.
 */
function bytesToText(buf) {
  var u = new Uint8Array(buf);
  if (u.length > 2 && u[0] === 0x1f && u[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') return Promise.reject(new Error('This browser cannot decompress the data snapshot'));
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  return Promise.resolve(new TextDecoder('utf-8').decode(u));
}

/* Browser: load a dataset folder that carries a manifest.json listing its files. */
export function loadFromUrl(base) {
  base = base.replace(/\/+$/, '');
  return fetch(base + '/manifest.json', { cache: 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error('manifest.json not found in ' + base);
    return r.json();
  }).then(function (man) {
    var list = man.files || [];
    return Promise.all(list.map(function (p) {
      return fetch(base + '/' + p, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.arrayBuffer().then(bytesToText) : null; });
    })).then(function (texts) {
      var files = {};
      list.forEach(function (p, i) { if (texts[i] !== null) files[p.replace(/\.gz$/i, '')] = texts[i]; });
      return buildDataset(files, { label: man.label || base, synthetic: !!man.synthetic, fetched_at: man.fetched_at, sources: man.sources });
    });
  });
}

/* Browser: load from an <input type="file" webkitdirectory> selection. No upload, files stay local. */
export function loadFromFileList(fileList, label) {
  var arr = Array.prototype.slice.call(fileList).filter(function (f) { return /\.(csv|json|jsonl|md|txt|markdown)$/i.test(f.name) && f.size < 30e6; });
  return Promise.all(arr.map(function (f) { return f.text(); })).then(function (texts) {
    var files = {};
    arr.forEach(function (f, i) {
      var rel = (f.webkitRelativePath || f.name).split('/');
      if (rel.length > 1) rel.shift();
      files[rel.join('/')] = texts[i];
    });
    return buildDataset(files, { label: label || 'Local folder', synthetic: false });
  });
}
