/**
 * Long-only paper portfolio with position, sector and drawdown limits, plus stress tests.
 */
import { rateSensitivity } from './agents/macro.js';

/** Hard risk limits. Weights are fractions of the paper portfolio. */
export const LIMITS = Object.freeze({ maxPosition: 0.10, maxSector: 0.30, drawdownStop: 0.08, maxInvested: 0.90, minProb: 0.505 });

/** Floor on volatility when sizing by edge over volatility. */
const SIZING_MIN_VOL = 0.1;
/** Exposure never drops below this share of the maximum, and reaches it at this average edge. */
const CONVICTION_FLOOR = 0.25;
const FULL_CONVICTION_EDGE = 0.05;
/** Passes of the position and sector caps; each pass can only lower weights. */
const LIMIT_PASSES = 6;
/** Positions smaller than this are dropped as noise. */
const MIN_WEIGHT = 0.002;
/** Stress-test shocks, as fractions. */
const STRESS = Object.freeze({ marketFall: -0.10, hikeIndexMove: -0.02, hikeSectorMove: 0.03, singleGap: -0.20 });

/**
 * Build the paper portfolio from the forecasts and stress-test it.
 * @param {object} ds dataset (unused by the sizing rules, kept for a stable signature)
 * @param {object[]} forecasts output of engine.analyze, one per company
 * @returns {object} { conviction, positions, cash, invested, sectors, stress, limits }
 */
export function buildPortfolio(ds, forecasts) {
  const picks = forecasts.filter((f) => f.p >= LIMITS.minProb);
  const w = {}, raw = {};
  let tot = 0;
  picks.forEach((f) => { raw[f.company] = (f.p - 0.5) / Math.max(f.features.vol, SIZING_MIN_VOL); tot += raw[f.company]; });
  // conviction scaling: when the calibrated edge is small, most of the portfolio stays in cash
  const avgEdge = picks.length ? picks.reduce((s, f) => s + (f.p - 0.5), 0) / picks.length : 0;
  const conviction = Math.max(CONVICTION_FLOOR, Math.min(1, avgEdge / FULL_CONVICTION_EDGE));
  const target = Math.min(LIMITS.maxInvested, picks.length * LIMITS.maxPosition) * conviction;
  picks.forEach((f) => { w[f.company] = tot > 0 ? raw[f.company] / tot * target : 0; });
  for (let pass = 0; pass < LIMIT_PASSES; pass++) {
    picks.forEach((f) => { w[f.company] = Math.min(w[f.company], LIMITS.maxPosition); });
    const sec = {};
    picks.forEach((f) => { sec[f.sector] = (sec[f.sector] || 0) + w[f.company]; });
    picks.forEach((f) => { if (sec[f.sector] > LIMITS.maxSector) w[f.company] *= LIMITS.maxSector / sec[f.sector]; });
  }
  const positions = picks.map((f) => ({ company: f.company, name: f.name, sector: f.sector, weight: w[f.company], probability: f.p, vol: f.features.vol, beta: f.features.beta, sens: rateSensitivity(f.sector) })).filter((p) => p.weight > MIN_WEIGHT).sort((a, b) => b.weight - a.weight);
  const invested = positions.reduce((s, p) => s + p.weight, 0);
  const sectors = {};
  positions.forEach((p) => { sectors[p.sector] = (sectors[p.sector] || 0) + p.weight; });
  const stress = [
    { id: 'market', name: 'Market falls 10%', assumption: 'each holding moves by its beta times -10%', pnl: positions.reduce((s, p) => s + p.weight * p.beta * STRESS.marketFall, 0) },
    { id: 'hike', name: 'Surprise 50 bps rate hike', assumption: 'index -2% times beta, plus 3% times the sector rate sensitivity', pnl: positions.reduce((s, p) => s + p.weight * (p.beta * STRESS.hikeIndexMove + p.sens * STRESS.hikeSectorMove), 0) },
    { id: 'single', name: 'Largest holding gaps down 20%', assumption: 'one position falls 20% overnight, others unchanged', pnl: positions.length ? STRESS.singleGap * positions[0].weight : 0 }
  ];
  stress.forEach((s) => { s.breachesStop = -s.pnl >= LIMITS.drawdownStop; });
  return { conviction, positions, cash: 1 - invested, invested, sectors, stress, limits: LIMITS };
}
