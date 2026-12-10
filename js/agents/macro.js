/**
 * Macro agent: maps policy-rate moves and inflation prints to sector sensitivity.
 */
import { clamp } from '../util.js';
import { rateMove, citeOf } from '../text.js';

/** A standard policy step, and the log-odds weight one such step carries at full sensitivity. */
const RATE_STEP_BPS = 25;
const WEIGHT_PER_STEP = 0.25;
/** Trading days over which a rate event's weight decays by a factor of e. */
const DECAY_DAYS = 40;
/** Bounds on a single macro claim, and the weight below which a claim is dropped. */
const MAX_CLAIM_WEIGHT = 0.9;
const MIN_CLAIM_WEIGHT = 0.01;
/** Coverage of the same decision within this many trading days counts once. */
const DUPLICATE_WINDOW_DAYS = 15;
/** An inflation print must move by at least this many points to count, and then acts like a small rate move. */
const INFLATION_MIN_CHANGE = 0.3;
const INFLATION_EQUIVALENT_BPS = 10;

/**
 * Sector sensitivity to a policy-rate hike.
 * @param {string} sector sector name
 * @returns {number} sensitivity; negative means the sector is hurt by hikes
 */
export function rateSensitivity(sector) {
  const s = String(sector || '').toLowerCase();
  if (/real ?estate|realty|housing|property/.test(s)) return -1.0;
  if (/nbfc|non-?bank|financial services|finance|lend|microfin/.test(s)) return -0.8;
  if (/auto|vehicle/.test(s)) return -0.7;
  if (/infra|construction|capital goods|cement|engineering/.test(s)) return -0.6;
  if (/durable|discretionary|retail/.test(s)) return -0.5;
  if (/metal|mining|utilit|power|telecom/.test(s)) return -0.4;
  if (/energy|oil|gas/.test(s)) return -0.2;
  if (/fmcg|staple|consumer/.test(s)) return -0.1;
  if (/\bit\b|software|tech|pharma|health/.test(s)) return 0.0;
  if (/insur/.test(s)) return 0.2;
  if (/bank/.test(s)) return 0.25;
  return -0.3;
}

/**
 * Size of the policy-rate move a macro record describes.
 * @param {object} m macro record from the loader
 * @returns {number|null} basis points (positive for a hike), or null when it is not a rate move
 */
export function macroBps(m) {
  if (/cpi|inflation|wpi|gdp|iip|pmi/i.test(m.type) && !/rate|repo|policy/i.test(m.type)) return null;
  if (m.changeBps != null && /rate|repo|policy|rbi|mpc/i.test(m.type + ' ' + m.full)) return m.changeBps;
  if (m.value != null && m.previous != null && /rate|repo|policy|rbi|mpc/i.test(m.type)) return Math.round((m.value - m.previous) * 100);
  const r = rateMove(m.full);
  return r ? r.bps : null;
}

/**
 * Gather policy events as of the run date: the official macro file plus feed items that
 * report a rate move and were accepted by the Skeptic.
 * @param {object[]} macro macro records dated on or before the run date
 * @param {object[]} accepted the Skeptic's accepted verdicts
 * @param {Object<string, object>} byId feed items and documents by id
 * @returns {object[]} events { day, bps, cite, source, soft? }
 */
export function collectMacroEvents(macro, accepted, byId) {
  const events = [];
  macro.forEach((m) => {
    const bps = macroBps(m);
    if (bps !== null && bps !== 0) {
      const r = rateMove(m.full);
      events.push({ day: m.day, bps, official: true, cite: r ? citeOf(m, r.start, r.end) : citeOf(m, 0, Math.min(m.full.length, 160)), source: 'macro file' });
    } else if (/cpi|inflation/i.test(m.type) && m.value != null && m.previous != null && Math.abs(m.value - m.previous) >= INFLATION_MIN_CHANGE) {
      events.push({ day: m.day, bps: Math.sign(m.value - m.previous) * INFLATION_EQUIVALENT_BPS, soft: true, cite: citeOf(m, 0, Math.min(m.full.length, 200)), source: 'inflation print' });
    }
  });
  accepted.forEach((v) => {
    if (!v.rate) return;
    const f = byId[v.id];
    // repeated coverage of one decision counts once; an official notice is never merged into news coverage
    const official = f.sourceType === 'official';
    const dup = events.some((e) => !e.soft && !!e.official === official && Math.abs(e.day - f.day) <= DUPLICATE_WINDOW_DAYS && Math.sign(e.bps) === Math.sign(v.rate.bps));
    if (!dup) events.push({ day: f.day, bps: v.rate.bps, official, cite: citeOf(f, v.rate.start, v.rate.end), source: f.source || f.sourceType });
  });
  return events;
}

/**
 * Macro claims for one company: each rate event times the sector's rate sensitivity, decaying with age.
 * @param {object} co company record
 * @param {object[]} events output of collectMacroEvents
 * @param {number} T trading-day index of the run
 * @returns {object[]} claims with signed weight and a citation to the event's source passage
 */
export function macroClaims(co, events, T) {
  const sens = rateSensitivity(co.sector);
  const out = [];
  events.forEach((e) => {
    const w = clamp((e.bps / RATE_STEP_BPS) * sens * WEIGHT_PER_STEP * Math.exp(-(T - e.day) / DECAY_DAYS), -MAX_CLAIM_WEIGHT, MAX_CLAIM_WEIGHT);
    if (Math.abs(w) < MIN_CLAIM_WEIGHT) return;
    const up = e.bps > 0;
    const en = e.soft ? (up ? 'inflation rose, which makes rate hikes more likely' : 'inflation eased, which makes rate cuts more likely')
      : ('the policy rate was ' + (up ? 'raised' : 'cut') + ' by ' + Math.abs(e.bps) + ' bps; ' + co.sector + ' companies usually ' + (w > 0 ? 'benefit' : 'suffer'));
    const hi = e.soft ? (up ? 'महँगाई बढ़ी, जिससे ब्याज दर बढ़ने की संभावना बढ़ती है' : 'महँगाई घटी, जिससे ब्याज दर घटने की संभावना बढ़ती है')
      : ('नीतिगत ब्याज दर ' + Math.abs(e.bps) + ' आधार अंक ' + (up ? 'बढ़ी' : 'घटी') + '; इस क्षेत्र की कंपनियों को आम तौर पर ' + (w > 0 ? 'फ़ायदा' : 'नुकसान') + ' होता है');
    out.push({ key: 'rate', w, en, hi, cite: e.cite, bps: e.bps, sens });
  });
  return out;
}
