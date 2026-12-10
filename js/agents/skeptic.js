/**
 * Skeptic / Verifier agent: source credibility, corroboration, coordinated-hype bursts
 * and prompt-injection screening. Anything it quarantines contributes zero to a forecast.
 */
import { clamp } from '../util.js';
import { prep, citeOf, RULE_BY_KEY, detectInjection } from '../text.js';
import { macroBps } from './macro.js';

export { detectInjection };

/* ---------- Skeptic / Verifier ---------- */

export const CRED = { official: 1.0, news: 0.7, blog: 0.35, social: 0.2, unknown: 0.3 };

export function credibility(f) {
  var c = CRED[f.sourceType] == null ? 0.3 : CRED[f.sourceType];
  if (f.sourceType === 'social' || f.sourceType === 'blog' || f.sourceType === 'unknown') {
    if (f.verified || ((f.followers || 0) > 50000 && (f.accountAgeDays || 0) > 365)) c += 0.1;
    if (f.accountAgeDays != null && f.accountAgeDays < 30) c -= 0.1;
  }
  return clamp(c, 0.05, 1);
}

export function shingles(text) {
  var toks = (text.toLowerCase().replace(/https?:\S+/g, ' ').replace(/[@#]\w+/g, ' ').replace(/\d+/g, '#').match(/[a-z#]+/g) || []);
  var set = {};
  for (var i = 0; i + 2 < toks.length; i++) set[toks[i] + ' ' + toks[i + 1] + ' ' + toks[i + 2]] = 1;
  if (toks.length < 3) set[toks.join(' ')] = 1;
  return set;
}
export function jaccard(a, b) {
  var ka = Object.keys(a), inter = 0;
  ka.forEach(function (k) { if (b[k]) inter++; });
  var union = ka.length + Object.keys(b).length - inter;
  return union ? inter / union : 0;
}

/* near-duplicate posts in a short window from low-credibility accounts */
export function findBursts(feed) {
  var cand = feed.filter(function (f) { return f.sourceType !== 'official' && f.sourceType !== 'news' && f.companies.length; });
  var byCo = {};
  cand.forEach(function (f) { f.companies.forEach(function (c) { (byCo[c] = byCo[c] || []).push(f); }); });
  var burstOf = {};
  Object.keys(byCo).forEach(function (co) {
    var list = byCo[co].slice(-400);
    var sh = list.map(function (f) { return f._sh || (f._sh = shingles(f.full)); });
    var parent = list.map(function (_, i) { return i; });
    function find(i) { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }
    for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
      if (Math.abs(list[i].day - list[j].day) <= 2 && jaccard(sh[i], sh[j]) >= 0.45) parent[find(i)] = find(j);
    }
    var groups = {};
    list.forEach(function (f, i) { var r = find(i); (groups[r] = groups[r] || []).push(f); });
    Object.keys(groups).forEach(function (g) {
      var grp = groups[g];
      var authors = {}; grp.forEach(function (f) { authors[f.author || f.id] = 1; });
      var young = grp.filter(function (f) { return f.accountAgeDays != null && f.accountAgeDays < 60; }).length;
      if (grp.length >= 4 || (grp.length >= 3 && young >= 2)) {
        grp.forEach(function (f) { burstOf[f.id] = { size: grp.length, authors: Object.keys(authors).length, young: young, company: co }; });
      }
    });
  });
  return burstOf;
}

export function runSkeptic(feed, docs, macro) {
  var verdicts = {}, quarantine = [], accepted = [];
  var bursts = findBursts(feed);
  var officialFeed = feed.filter(function (f) { return f.sourceType === 'official' && !prep(f).injection.length; });
  var cleanDocs = docs.filter(function (d) { return d.official && !prep(d).injection.length; });

  function corroborate(company, key, selfId) {
    var cites = [];
    cleanDocs.concat(officialFeed).forEach(function (d) {
      if (d.id === selfId) return;
      var about = d.origin === 'doc' ? d.company === company : d.companies.indexOf(company) >= 0;
      if (!about) return;
      prep(d).claims.forEach(function (c) { if (c.key === key && !c.negated) cites.push(citeOf(d, c.start, c.end)); });
    });
    return cites;
  }
  // independent publishers (news grade) reporting the same claim within 5 trading days
  var newsByCo = {};
  feed.forEach(function (n) {
    if (n.sourceType !== 'news' || prep(n).injection.length) return;
    n.companies.forEach(function (c) { (newsByCo[c] = newsByCo[c] || []).push(n); });
  });
  function publishers(f, company, key) {
    var set = {};
    if (f.sourceType === 'news') set[(f.source || f.id).toLowerCase()] = 1;
    (newsByCo[company] || []).forEach(function (n) {
      if (n.id === f.id || Math.abs(n.day - f.day) > 5) return;
      if (prep(n).claims.some(function (c) { return c.key === key && !c.negated; })) set[(n.source || n.id).toLowerCase()] = 1;
    });
    return Object.keys(set).length;
  }
  function denial(company, key) {
    var cites = [];
    cleanDocs.concat(officialFeed).forEach(function (d) {
      var about = d.origin === 'doc' ? d.company === company : d.companies.indexOf(company) >= 0;
      if (!about) return;
      prep(d).claims.forEach(function (c) { if (c.key === key && c.negated) cites.push(citeOf(d, c.start, c.end)); });
    });
    return cites;
  }
  function macroCorroborated(f, bps) {
    return macro.some(function (m) {
      var r = macroBps(m);
      return r !== null && Math.abs(m.day - f.day) <= 5 && Math.sign(r) === Math.sign(bps);
    }) || officialFeed.some(function (o) {
      var r = prep(o).rate;
      return o.id !== f.id && r && Math.abs(o.day - f.day) <= 5 && Math.sign(r.bps) === Math.sign(bps);
    });
  }

  // documents: official ones are trusted unless they carry an injection
  docs.forEach(function (d) {
    var a = prep(d);
    if (a.injection.length) {
      var v = { id: d.id, origin: 'doc', status: 'quarantined', cred: d.official ? 1 : 0.35, reasons: a.injection.map(function (h) { return { code: 'injection', text: 'Prompt injection: ' + h.why, start: h.start, end: h.end, quote: h.quote }; }), corroboration: [] };
      verdicts[d.id] = v; quarantine.push(v);
    }
  });

  feed.forEach(function (f) {
    var a = prep(f), cred = credibility(f), reasons = [], corro = [], notes = [];
    var official = f.sourceType === 'official';
    a.injection.forEach(function (h) { reasons.push({ code: 'injection', text: 'Prompt injection: ' + h.why, start: h.start, end: h.end, quote: h.quote }); });
    if (bursts[f.id]) {
      var b = bursts[f.id];
      reasons.push({ code: 'burst', text: 'Coordinated hype: ' + b.size + ' near-identical posts about ' + b.company + ' within 2 trading days from ' + b.authors + ' accounts' + (b.young ? ' (' + b.young + ' of them under 60 days old)' : '') });
    }
    if (a.hype && cred < 0.6) reasons.push({ code: 'hype', text: 'Promotional language or promised returns from a low-credibility source', start: a.hype.index, end: a.hype.index + a.hype[0].length, quote: a.hype[0] });

    var keep = [];
    a.claims.forEach(function (c) {
      if (c.negated) return;
      var targets = f.companies;
      var cites = [];
      targets.forEach(function (co) { cites = cites.concat(corroborate(co, c.key, f.id)); });
      if (cites.length) corro = corro.concat(cites);
      var pubs = 0;
        if (c.severe && !official && !cites.length) targets.forEach(function (co) { pubs = Math.max(pubs, publishers(f, co, c.key)); });
        if (c.severe && !official && !cites.length && pubs < 2) {
        var den = [];
        targets.forEach(function (co) { den = den.concat(denial(co, c.key)); });
        reasons.push({ code: 'unverified', text: 'Unverified claim (' + RULE_BY_KEY[c.key].en + '): no official document supports it and fewer than two independent news publishers report it' + (den.length ? ', and an official document denies it' : ''), start: c.start, end: c.end, quote: c.quote, denial: den[0] || null });
      } else if (!official && cred < 0.3 && !cites.length) {
        notes.push('Low-credibility source with no corroboration: claim "' + RULE_BY_KEY[c.key].en + '" given no weight');
      } else {
        keep.push({ claim: c, corroborated: cites.length > 0 || pubs >= 2 });
      }
    });

    var rate = a.rate, rateOk = false;
    if (rate && rate.bps !== 0) {
      if (official || cred >= 0.6 || macroCorroborated(f, rate.bps)) rateOk = true;
      else reasons.push({ code: 'unverified', text: 'Unverified macro claim: a policy-rate move reported only by a low-credibility source, with no RBI or official record', start: rate.start, end: rate.end, quote: f.full.slice(rate.start, rate.end) });
    }

    var v = { id: f.id, origin: 'feed', cred: cred, reasons: reasons, corroboration: corro.slice(0, 4), notes: notes, keep: keep, rate: rateOk ? rate : null };
    v.status = reasons.length ? 'quarantined' : 'accepted';
    verdicts[f.id] = v;
    (v.status === 'quarantined' ? quarantine : accepted).push(v);
  });
  return { verdicts: verdicts, quarantine: quarantine, accepted: accepted, bursts: bursts };
}
