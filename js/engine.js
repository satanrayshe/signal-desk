/**
 * Orchestrator: Skeptic screens the inputs, Bull / Bear / Macro argue from what survives,
 * the Judge commits to a probability, and the portfolio is built from the forecasts.
 * Deterministic: no network, no randomness, no model calls.
 */
import { HORIZON, DEFAULT_SHRINK } from './util.js';
import { prep, citeOf, RULE_BY_KEY } from './text.js';
import { priceFeatures } from './features.js';
import { runSkeptic } from './agents/skeptic.js';
import { collectMacroEvents, macroClaims } from './agents/macro.js';
import { bullClaims } from './agents/bull.js';
import { bearClaims } from './agents/bear.js';
import { judge } from './agents/judge.js';
import { buildPortfolio } from './portfolio.js';
import { backtest } from './backtest.js';

/** Weight multipliers by how well a text claim is supported. */
const UNOFFICIAL_WEIGHT = 0.35;
const CORROBORATED_WEIGHT = 0.5;
/** Trading days over which text evidence decays by a factor of e. */
const EVIDENCE_DECAY_DAYS = 45;
/** At most this many claims of one kind count, each repeat multiplied by the discount. */
const MAX_REPEATS = 3;
const REPEAT_DISCOUNT = 0.4;
/** Claims lighter than this are dropped. */
const MIN_CLAIM_WEIGHT = 0.01;
/** Quarantined hype within this many trading days marks a price rise as possibly pumped. */
const PUMP_WINDOW_DAYS = 10;

/**
 * Text claims about one company from sources the Skeptic accepted, strongest first, repeats discounted.
 * @param {object} co company record
 * @param {object[]} docs documents dated on or before the run date
 * @param {object} sk output of runSkeptic
 * @param {Object<string, object>} byId feed items and documents by id
 * @param {number} T trading-day index of the run
 * @returns {object[]} claims { key, w, en, hi, cite }
 */
function textEvidence(co, docs, sk, byId, T) {
  const pool = [];
  docs.forEach((d) => {
    if (d.company !== co.id || sk.verdicts[d.id]) return;
    prep(d).claims.forEach((c) => {
      if (c.negated || (!d.official && c.severe)) return;
      pool.push({ c, item: d, mult: d.official ? 1 : UNOFFICIAL_WEIGHT });
    });
  });
  sk.accepted.forEach((v) => {
    const item = byId[v.id];
    if (item.companies.indexOf(co.id) < 0) return;
    v.keep.forEach((k) => {
      pool.push({ c: k.claim, item, mult: item.sourceType === 'official' ? 1 : v.cred * (k.corroborated ? CORROBORATED_WEIGHT : UNOFFICIAL_WEIGHT) });
    });
  });
  pool.forEach((p) => { p.w = p.c.w * p.mult * Math.exp(-(T - p.item.day) / EVIDENCE_DECAY_DAYS); });
  pool.sort((a, b) => b.w - a.w);
  const seen = {}, out = [];
  pool.forEach((p) => {
    const rank = seen[p.c.key] || 0;
    seen[p.c.key] = rank + 1;
    if (rank >= MAX_REPEATS) return;
    const w = p.w * Math.pow(REPEAT_DISCOUNT, rank), rule = RULE_BY_KEY[p.c.key];
    if (w < MIN_CLAIM_WEIGHT) return;
    out.push({ key: p.c.key, w: p.c.side * w, en: rule.en, hi: rule.hi, cite: citeOf(p.item, p.c.start, p.c.end) });
  });
  return out;
}

/**
 * One analysis pass as of a trading day. Only data dated on or before that day is used.
 * @param {object} ds dataset from loader.buildDataset
 * @param {{asOf?: number, shrink?: number}} [opts]
 * @returns {object} { forecasts, skeptic, events, portfolio, asOf, asOfDate, shrink }
 */
export function analyze(ds, opts = {}) {
  const T = opts.asOf != null ? opts.asOf : ds.dates.length - 1;
  const shrink = opts.shrink != null ? opts.shrink : DEFAULT_SHRINK;
  const feed = ds.feed.filter((f) => f.day <= T);
  const docs = ds.docs.filter((d) => d.day <= T);
  const macro = ds.macro.filter((m) => m.day <= T);
  const sk = runSkeptic(feed, docs, macro);
  const byId = {};
  feed.forEach((f) => { byId[f.id] = f; });
  docs.forEach((d) => { byId[d.id] = d; });
  const events = collectMacroEvents(macro, sk.accepted, byId);
  const pes = ds.companies.map((c) => c.pe).filter((x) => x != null && x > 0).sort((a, b) => a - b);
  const medPe = pes.length ? pes[Math.floor(pes.length / 2)] : null;

  const forecasts = ds.companies.map((co) => {
    const f = priceFeatures(ds, co.id, T);
    const about = (item) => item && (item.origin === 'doc' ? item.company === co.id : item.companies.indexOf(co.id) >= 0);
    const pumped = sk.quarantine.some((v) => {
      const item = byId[v.id];
      return about(item) && item.origin === 'feed' && T - item.day <= PUMP_WINDOW_DAYS && v.reasons.some((r) => r.code === 'burst' || r.code === 'hype');
    });
    const ctx = { ds, co, f, T, medPe, pumped, text: textEvidence(co, docs, sk, byId, T) };
    const bull = bullClaims(ctx), bear = bearClaims(ctx), mac = macroClaims(co, events, T);
    const verdict = judge(bull.claims, bear.claims, mac, shrink);
    return Object.assign({
      company: co.id, name: co.name, sector: co.sector, asOf: ds.dates[T], horizonDays: HORIZON,
      bull: bull.claims, bear: bear.claims, macro: mac, skepticNotes: bull.notes,
      ignored: sk.quarantine.filter((v) => about(byId[v.id])).map((v) => v.id), features: f
    }, verdict);
  });
  return { asOf: T, asOfDate: ds.dates[T], forecasts, skeptic: sk, events, shrink, portfolio: buildPortfolio(ds, forecasts) };
}

/**
 * Every text citation must be a verbatim substring of its source at the stated offsets.
 * @param {object} ds dataset
 * @param {object} result output of analyze
 * @returns {{total:number, ok:number, bad:string[]}}
 */
export function verifyCitations(ds, result) {
  const byId = {};
  ds.docs.concat(ds.feed, ds.macro).forEach((d) => { byId[d.id] = d; });
  let total = 0, ok = 0;
  const bad = [];
  result.forecasts.forEach((f) => {
    f.bull.concat(f.bear, f.macro).forEach((c) => {
      total++;
      const ci = c.cite;
      if (ci.origin === 'data') { if (ci.quote) ok++; else bad.push(ci.doc); return; }
      const src = byId[ci.doc];
      if (src && ci.quote.length > 0 && src.full.slice(ci.start, ci.end) === ci.quote) ok++; else bad.push(ci.doc);
    });
  });
  return { total, ok, bad };
}

/**
 * Full pipeline: walk-forward calibration, then the live analysis with the calibrated shrink.
 * Pass the previous backtest in opts.backtest to skip recomputing it when only items dated on
 * the latest day were added (they cannot change any earlier checkpoint).
 * @param {object} ds dataset from loader.buildDataset
 * @param {{backtest?: object}} [opts]
 * @returns {object} the live analysis plus { backtest, backtestReused, citationCheck, ms }
 */
export function run(ds, opts = {}) {
  const t0 = Date.now();
  const bt = opts.backtest || backtest(ds, analyze);
  const live = analyze(ds, { shrink: bt.shrink });
  live.backtest = bt;
  live.backtestReused = !!opts.backtest;
  live.citationCheck = verifyCitations(ds, live);
  live.ms = Date.now() - t0;
  return live;
}
