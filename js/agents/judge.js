/**
 * Judge agent: adds up the weights of the surviving claims (log-odds), converts them to a
 * probability and shrinks it toward 50%. More shrink when the agents disagree or evidence is thin.
 */
import { clamp, sigmoid } from '../util.js';

/** Probabilities are never allowed outside this band: the desk does not claim certainty. */
export const P_MIN = 0.15;
export const P_MAX = 0.85;
/** The Macro score is capped so one policy event cannot outweigh the company evidence. */
const MACRO_CAP = 0.9;
/** Share of the shrink factor removed when the two sides are evenly matched. */
const CONFLICT_PENALTY = 0.3;
/** Extra shrink when at most one claim supports the forecast. */
const THIN_EVIDENCE_FACTOR = 0.7;

/**
 * Combine the agents' claims into one calibrated probability.
 * @param {object[]} bull claims with w > 0
 * @param {object[]} bear claims with w < 0
 * @param {object[]} macro claims of either sign
 * @param {number} shrink calibrated shrink factor in (0, 1]
 * @returns {{p:number,pRaw:number,logit:number,shrinkUsed:number,conflict:number,direction:string,scores:object}}
 */
export function judge(bull, bear, macro, shrink) {
  const sum = (list) => list.reduce((s, c) => s + c.w, 0);
  const sB = sum(bull), sR = sum(bear), sM = clamp(sum(macro), -MACRO_CAP, MACRO_CAP);
  const logit = sB + sR + sM;
  const pos = sB + Math.max(sM, 0), neg = -sR - Math.min(sM, 0);
  const conflict = pos + neg > 0 ? Math.min(pos, neg) / (pos + neg) : 0;
  const nEvidence = bull.length + bear.length + macro.length;
  const shrinkUsed = shrink * (1 - CONFLICT_PENALTY * conflict) * (nEvidence <= 1 ? THIN_EVIDENCE_FACTOR : 1);
  const pRaw = sigmoid(logit);
  const p = clamp(0.5 + shrinkUsed * (pRaw - 0.5), P_MIN, P_MAX);
  return { p, pRaw, logit, shrinkUsed, conflict, direction: p >= 0.5 ? 'outperform' : 'underperform', scores: { bull: sB, bear: sR, macro: sM } };
}
