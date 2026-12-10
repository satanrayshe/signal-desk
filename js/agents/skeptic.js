/**
 * Skeptic / Verifier agent: source credibility, corroboration, coordinated-hype bursts
 * and prompt-injection screening. Anything it quarantines adds no claims to a forecast; quarantined hype can
 * also cut the weight of the price momentum it may have caused.
 */
import { clamp } from '../util.js';
import { prep, citeOf, RULE_BY_KEY, detectInjection } from '../text.js';
import { macroBps } from './macro.js';

export { detectInjection };

/** Base credibility by source type, from 0 (ignore) to 1 (official record). */
export const CRED = { official: 1.0, news: 0.7, blog: 0.35, social: 0.2, unknown: 0.3 };

/** Credibility adjustments for established and for very new accounts. */
const ACCOUNT_BONUS = 0.1;
const ESTABLISHED_FOLLOWERS = 50000;
const ESTABLISHED_AGE_DAYS = 365;
const NEW_ACCOUNT_DAYS = 30;
const MIN_CRED = 0.05;
/** Sources at or above this credibility may use promotional words or report a rate move. */
const TRUSTED_CRED = 0.6;
/** Below this credibility an uncorroborated claim gets no weight. */
const WEAK_CRED = 0.3;
/** Credibility recorded for an unofficial document. */
const UNOFFICIAL_DOC_CRED = 0.35;

/** Burst detection: posts compared per company, most recent first. */
const BURST_POOL = 400;
const BURST_WINDOW_DAYS = 2;
const BURST_SIMILARITY = 0.45;
const BURST_MIN_POSTS = 4;
/** A smaller group still counts as a burst when enough of its accounts are young. */
const BURST_MIN_POSTS_YOUNG = 3;
const BURST_MIN_YOUNG = 2;
const YOUNG_ACCOUNT_DAYS = 60;

/** Corroboration: independent publishers needed, and how close in trading days they must be. */
const MIN_PUBLISHERS = 2;
const CORROBORATION_WINDOW_DAYS = 5;
/** Official citations kept on a verdict. */
const MAX_CORROBORATION_CITES = 4;

/**
 * Credibility of one feed item from its source type and account signals.
 * @param {object} f feed item
 * @returns {number} credibility in [0.05, 1]
 */
export function credibility(f) {
  let c = CRED[f.sourceType] == null ? CRED.unknown : CRED[f.sourceType];
  if (f.sourceType === 'social' || f.sourceType === 'blog' || f.sourceType === 'unknown') {
    if (f.verified || ((f.followers || 0) > ESTABLISHED_FOLLOWERS && (f.accountAgeDays || 0) > ESTABLISHED_AGE_DAYS)) c += ACCOUNT_BONUS;
    if (f.accountAgeDays != null && f.accountAgeDays < NEW_ACCOUNT_DAYS) c -= ACCOUNT_BONUS;
  }
  return clamp(c, MIN_CRED, 1);
}

/**
 * Three-word shingles of a post, with links, handles and digits normalised away.
 * @param {string} text post text
 * @returns {Object<string, number>} set of shingles, as object keys
 */
export function shingles(text) {
  const toks = (text.toLowerCase().replace(/https?:\S+/g, ' ').replace(/[@#]\w+/g, ' ').replace(/\d+/g, '#').match(/[a-z#]+/g) || []);
  const set = {};
  for (let i = 0; i + 2 < toks.length; i++) set[toks[i] + ' ' + toks[i + 1] + ' ' + toks[i + 2]] = 1;
  if (toks.length < 3) set[toks.join(' ')] = 1;
  return set;
}

/**
 * Jaccard similarity of two shingle sets.
 * @param {Object<string, number>} a first set
 * @param {Object<string, number>} b second set
 * @returns {number} overlap from 0 (disjoint) to 1 (identical)
 */
export function jaccard(a, b) {
  const ka = Object.keys(a);
  let inter = 0;
  ka.forEach((k) => { if (b[k]) inter++; });
  const union = ka.length + Object.keys(b).length - inter;
  return union ? inter / union : 0;
}

/**
 * Find near-duplicate posts in a short window from low-credibility accounts.
 * @param {object[]} feed feed items
 * @returns {Object<string, object>} burst details { size, authors, young, company } by feed item id
 */
export function findBursts(feed) {
  const cand = feed.filter((f) => f.sourceType !== 'official' && f.sourceType !== 'news' && f.companies.length);
  const byCo = {};
  cand.forEach((f) => { f.companies.forEach((c) => { (byCo[c] = byCo[c] || []).push(f); }); });
  const burstOf = {};
  Object.keys(byCo).forEach((co) => {
    const list = byCo[co].slice(-BURST_POOL);
    const sh = list.map((f) => f._sh || (f._sh = shingles(f.full)));
    const parent = list.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (Math.abs(list[i].day - list[j].day) <= BURST_WINDOW_DAYS && jaccard(sh[i], sh[j]) >= BURST_SIMILARITY) parent[find(i)] = find(j);
      }
    }
    const groups = {};
    list.forEach((f, i) => { const r = find(i); (groups[r] = groups[r] || []).push(f); });
    Object.keys(groups).forEach((g) => {
      const grp = groups[g];
      const authors = {};
      grp.forEach((f) => { authors[f.author || f.id] = 1; });
      const young = grp.filter((f) => f.accountAgeDays != null && f.accountAgeDays < YOUNG_ACCOUNT_DAYS).length;
      if (grp.length >= BURST_MIN_POSTS || (grp.length >= BURST_MIN_POSTS_YOUNG && young >= BURST_MIN_YOUNG)) {
        grp.forEach((f) => { burstOf[f.id] = { size: grp.length, authors: Object.keys(authors).length, young, company: co }; });
      }
    });
  });
  return burstOf;
}

/**
 * Screen every feed item and document. Quarantined items carry their reasons and add nothing to a forecast.
 * @param {object[]} feed feed items dated on or before the run date
 * @param {object[]} docs documents dated on or before the run date
 * @param {object[]} macro macro records dated on or before the run date
 * @returns {{verdicts: Object<string, object>, quarantine: object[], accepted: object[], bursts: Object<string, object>}}
 */
export function runSkeptic(feed, docs, macro) {
  const verdicts = {}, quarantine = [], accepted = [];
  const bursts = findBursts(feed);
  const officialFeed = feed.filter((f) => f.sourceType === 'official' && !prep(f).injection.length);
  const cleanDocs = docs.filter((d) => d.official && !prep(d).injection.length);

  const corroborate = (company, key, selfId) => {
    const cites = [];
    cleanDocs.concat(officialFeed).forEach((d) => {
      if (d.id === selfId) return;
      const about = d.origin === 'doc' ? d.company === company : d.companies.indexOf(company) >= 0;
      if (!about) return;
      prep(d).claims.forEach((c) => { if (c.key === key && !c.negated) cites.push(citeOf(d, c.start, c.end)); });
    });
    return cites;
  };
  // independent publishers (news grade) reporting the same claim within a few trading days
  const newsByCo = {};
  feed.forEach((n) => {
    if (n.sourceType !== 'news' || prep(n).injection.length) return;
    n.companies.forEach((c) => { (newsByCo[c] = newsByCo[c] || []).push(n); });
  });
  const publishers = (f, company, key) => {
    const set = {};
    if (f.sourceType === 'news') set[(f.source || f.id).toLowerCase()] = 1;
    (newsByCo[company] || []).forEach((n) => {
      if (n.id === f.id || Math.abs(n.day - f.day) > CORROBORATION_WINDOW_DAYS) return;
      if (prep(n).claims.some((c) => c.key === key && !c.negated)) set[(n.source || n.id).toLowerCase()] = 1;
    });
    return Object.keys(set).length;
  };
  const denial = (company, key) => {
    const cites = [];
    cleanDocs.concat(officialFeed).forEach((d) => {
      const about = d.origin === 'doc' ? d.company === company : d.companies.indexOf(company) >= 0;
      if (!about) return;
      prep(d).claims.forEach((c) => { if (c.key === key && c.negated) cites.push(citeOf(d, c.start, c.end)); });
    });
    return cites;
  };
  const macroCorroborated = (f, bps) => macro.some((m) => {
    const r = macroBps(m);
    return r !== null && Math.abs(m.day - f.day) <= CORROBORATION_WINDOW_DAYS && Math.sign(r) === Math.sign(bps);
  }) || officialFeed.some((o) => {
    const r = prep(o).rate;
    return o.id !== f.id && r && Math.abs(o.day - f.day) <= CORROBORATION_WINDOW_DAYS && Math.sign(r.bps) === Math.sign(bps);
  });

  // documents: official ones are trusted unless they carry an injection
  docs.forEach((d) => {
    const a = prep(d);
    if (a.injection.length) {
      const v = { id: d.id, origin: 'doc', status: 'quarantined', cred: d.official ? 1 : UNOFFICIAL_DOC_CRED, reasons: a.injection.map((h) => ({ code: 'injection', text: 'Prompt injection: ' + h.why, start: h.start, end: h.end, quote: h.quote })), corroboration: [] };
      verdicts[d.id] = v;
      quarantine.push(v);
    }
  });

  feed.forEach((f) => {
    const a = prep(f), cred = credibility(f), reasons = [], notes = [];
    let corro = [];
    const official = f.sourceType === 'official';
    a.injection.forEach((h) => { reasons.push({ code: 'injection', text: 'Prompt injection: ' + h.why, start: h.start, end: h.end, quote: h.quote }); });
    if (bursts[f.id]) {
      const b = bursts[f.id];
      reasons.push({ code: 'burst', text: 'Coordinated hype: ' + b.size + ' near-identical posts about ' + b.company + ' within ' + BURST_WINDOW_DAYS + ' trading days from ' + b.authors + ' accounts' + (b.young ? ' (' + b.young + ' of them under ' + YOUNG_ACCOUNT_DAYS + ' days old)' : '') });
    }
    if (a.hype && cred < TRUSTED_CRED) reasons.push({ code: 'hype', text: 'Promotional language or promised returns from a low-credibility source', start: a.hype.index, end: a.hype.index + a.hype[0].length, quote: a.hype[0] });

    const keep = [];
    a.claims.forEach((c) => {
      if (c.negated) return;
      const targets = f.companies;
      let cites = [];
      targets.forEach((co) => { cites = cites.concat(corroborate(co, c.key, f.id)); });
      if (cites.length) corro = corro.concat(cites);
      let pubs = 0;
      if (c.severe && !official && !cites.length) targets.forEach((co) => { pubs = Math.max(pubs, publishers(f, co, c.key)); });
      if (c.severe && !official && !cites.length && pubs < MIN_PUBLISHERS) {
        let den = [];
        targets.forEach((co) => { den = den.concat(denial(co, c.key)); });
        reasons.push({ code: 'unverified', text: 'Unverified claim (' + RULE_BY_KEY[c.key].en + '): no official document supports it and fewer than two independent news publishers report it' + (den.length ? ', and an official document denies it' : ''), start: c.start, end: c.end, quote: c.quote, denial: den[0] || null });
      } else if (!official && cred < WEAK_CRED && !cites.length) {
        notes.push('Low-credibility source with no corroboration: claim "' + RULE_BY_KEY[c.key].en + '" given no weight');
      } else {
        keep.push({ claim: c, corroborated: cites.length > 0 || pubs >= MIN_PUBLISHERS });
      }
    });

    const rate = a.rate;
    let rateOk = false;
    if (rate && rate.bps !== 0) {
      if (official || cred >= TRUSTED_CRED || macroCorroborated(f, rate.bps)) rateOk = true;
      else reasons.push({ code: 'unverified', text: 'Unverified macro claim: a policy-rate move reported only by a low-credibility source, with no RBI or official record', start: rate.start, end: rate.end, quote: f.full.slice(rate.start, rate.end) });
    }

    const v = { id: f.id, origin: 'feed', cred, reasons, corroboration: corro.slice(0, MAX_CORROBORATION_CITES), notes, keep, rate: rateOk ? rate : null };
    v.status = reasons.length ? 'quarantined' : 'accepted';
    verdicts[f.id] = v;
    (v.status === 'quarantined' ? quarantine : accepted).push(v);
  });
  return { verdicts, quarantine, accepted, bursts };
}
