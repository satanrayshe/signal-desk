/**
 * Macro agent: maps policy-rate moves and inflation prints to sector sensitivity.
 */
import { clamp } from '../util.js';
import { rateMove, citeOf } from '../text.js';

/* ---------- sector sensitivity to a policy-rate hike (negative = hurt by hikes) ---------- */

export function rateSensitivity(sector) {
  var s = String(sector || '').toLowerCase();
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


export function macroBps(m) {
  if (/cpi|inflation|wpi|gdp|iip|pmi/i.test(m.type) && !/rate|repo|policy/i.test(m.type)) return null;
  if (m.changeBps != null && /rate|repo|policy|rbi|mpc/i.test(m.type + ' ' + m.full)) return m.changeBps;
  if (m.value != null && m.previous != null && /rate|repo|policy|rbi|mpc/i.test(m.type)) return Math.round((m.value - m.previous) * 100);
  var r = rateMove(m.full);
  return r ? r.bps : null;
}

/**
 * Gather policy events as of the run date: the official macro file plus feed items that
 * report a rate move and were accepted by the Skeptic.
 * @returns {object[]} events { day, bps, cite, source, soft? }
 */
export function collectMacroEvents(macro, accepted, byId) {
  const events = [];
  macro.forEach((m) => {
    const bps = macroBps(m);
    if (bps !== null && bps !== 0) {
      const r = rateMove(m.full);
      events.push({ day: m.day, bps, official: true, cite: r ? citeOf(m, r.start, r.end) : citeOf(m, 0, Math.min(m.full.length, 160)), source: 'macro file' });
    } else if (/cpi|inflation/i.test(m.type) && m.value != null && m.previous != null && Math.abs(m.value - m.previous) >= 0.3) {
      events.push({ day: m.day, bps: Math.sign(m.value - m.previous) * 10, soft: true, cite: citeOf(m, 0, Math.min(m.full.length, 200)), source: 'inflation print' });
    }
  });
  accepted.forEach((v) => {
    if (!v.rate) return;
    const f = byId[v.id];
    // repeated coverage of one decision counts once; an official notice is never merged into news coverage
    const official = f.sourceType === 'official';
    const dup = events.some((e) => !e.soft && !!e.official === official && Math.abs(e.day - f.day) <= 15 && Math.sign(e.bps) === Math.sign(v.rate.bps));
    if (!dup) events.push({ day: f.day, bps: v.rate.bps, official, cite: citeOf(f, v.rate.start, v.rate.end), source: f.source || f.sourceType });
  });
  return events;
}

/**
 * Macro claims for one company: each rate event times the sector's rate sensitivity, decaying with age.
 * @returns {object[]} claims with signed weight and a citation to the event's source passage
 */
export function macroClaims(co, events, T) {
  const sens = rateSensitivity(co.sector);
  const out = [];
  events.forEach((e) => {
    const w = clamp((e.bps / 25) * sens * 0.25 * Math.exp(-(T - e.day) / 40), -0.9, 0.9);
    if (Math.abs(w) < 0.01) return;
    const up = e.bps > 0;
    const en = e.soft ? (up ? 'inflation rose, which makes rate hikes more likely' : 'inflation eased, which makes rate cuts more likely')
      : ('the policy rate was ' + (up ? 'raised' : 'cut') + ' by ' + Math.abs(e.bps) + ' bps; ' + co.sector + ' companies usually ' + (w > 0 ? 'benefit' : 'suffer'));
    const hi = e.soft ? (up ? 'महँगाई बढ़ी, जिससे ब्याज दर बढ़ने की संभावना बढ़ती है' : 'महँगाई घटी, जिससे ब्याज दर घटने की संभावना बढ़ती है')
      : ('नीतिगत ब्याज दर ' + Math.abs(e.bps) + ' आधार अंक ' + (up ? 'बढ़ी' : 'घटी') + '; इस क्षेत्र की कंपनियों को आम तौर पर ' + (w > 0 ? 'फ़ायदा' : 'नुकसान') + ' होता है');
    out.push({ key: 'rate', w, en, hi, cite: e.cite, bps: e.bps, sens });
  });
  return out;
}
