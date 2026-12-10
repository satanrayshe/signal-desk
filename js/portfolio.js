/**
 * Long-only paper portfolio with position, sector and drawdown limits, plus stress tests.
 */
import { rateSensitivity } from './agents/macro.js';

/** Hard risk limits. Weights are fractions of the paper portfolio. */
export const LIMITS = Object.freeze({ maxPosition: 0.10, maxSector: 0.30, drawdownStop: 0.08, maxInvested: 0.90, minProb: 0.505 });

/* ---------- portfolio ---------- */

export function buildPortfolio(ds, forecasts) {
  var picks = forecasts.filter(function (f) { return f.p >= LIMITS.minProb; });
  var w = {}, raw = {}, tot = 0;
  picks.forEach(function (f) { raw[f.company] = (f.p - 0.5) / Math.max(f.features.vol, 0.1); tot += raw[f.company]; });
  // conviction scaling: when the calibrated edge is small, most of the portfolio stays in cash
  var avgEdge = picks.length ? picks.reduce(function (s, f) { return s + (f.p - 0.5); }, 0) / picks.length : 0;
  var conviction = Math.max(0.25, Math.min(1, avgEdge / 0.05));
  var target = Math.min(LIMITS.maxInvested, picks.length * LIMITS.maxPosition) * conviction;
  picks.forEach(function (f) { w[f.company] = tot > 0 ? raw[f.company] / tot * target : 0; });
  for (var iter = 0; iter < 6; iter++) {
    picks.forEach(function (f) { w[f.company] = Math.min(w[f.company], LIMITS.maxPosition); });
    var sec = {};
    picks.forEach(function (f) { sec[f.sector] = (sec[f.sector] || 0) + w[f.company]; });
    picks.forEach(function (f) { if (sec[f.sector] > LIMITS.maxSector) w[f.company] *= LIMITS.maxSector / sec[f.sector]; });
  }
  var positions = picks.map(function (f) {
    return { company: f.company, name: f.name, sector: f.sector, weight: w[f.company], probability: f.p, vol: f.features.vol, beta: f.features.beta, sens: rateSensitivity(f.sector) };
  }).filter(function (p) { return p.weight > 0.002; }).sort(function (a, b) { return b.weight - a.weight; });
  var invested = positions.reduce(function (s, p) { return s + p.weight; }, 0);
  var sectors = {};
  positions.forEach(function (p) { sectors[p.sector] = (sectors[p.sector] || 0) + p.weight; });
  var stress = [
    { id: 'market', name: 'Market falls 10%', assumption: 'each holding moves by its beta times -10%', pnl: positions.reduce(function (s, p) { return s + p.weight * p.beta * -0.10; }, 0) },
    { id: 'hike', name: 'Surprise 50 bps rate hike', assumption: 'index -2% times beta, plus 3% times the sector rate sensitivity', pnl: positions.reduce(function (s, p) { return s + p.weight * (p.beta * -0.02 + p.sens * 0.03); }, 0) },
    { id: 'single', name: 'Largest holding gaps down 20%', assumption: 'one position falls 20% overnight, others unchanged', pnl: positions.length ? -0.20 * positions[0].weight : 0 }
  ];
  stress.forEach(function (s) { s.breachesStop = -s.pnl >= LIMITS.drawdownStop; });
  return { conviction: conviction, positions: positions, cash: 1 - invested, invested: invested, sectors: sectors, stress: stress, limits: LIMITS };
}
