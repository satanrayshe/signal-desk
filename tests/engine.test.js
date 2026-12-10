import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, run, verifyCitations } from '../js/engine.js';
import { judge, P_MIN, P_MAX } from '../js/agents/judge.js';
import { backtest } from '../js/backtest.js';
import { LIMITS } from '../js/portfolio.js';
import { summary, exportForecasts, exportPortfolio } from '../js/explain.js';
import { rateMove, extractClaims } from '../js/text.js';
import { fixture } from './fixtures.js';

const ds = fixture();
const result = run(ds);

test('citation integrity: every quoted snippet sits at its cited offsets in its source', () => {
  const byId = {};
  ds.docs.concat(ds.feed, ds.macro).forEach((d) => { byId[d.id] = d; });
  let textCites = 0;
  result.forecasts.forEach((f) => f.bull.concat(f.bear, f.macro).forEach((c) => {
    assert.ok(c.cite && c.cite.quote, 'claim without a citation: ' + c.en);
    if (c.cite.origin === 'data') return;
    textCites++;
    const src = byId[c.cite.doc];
    assert.ok(src, 'unknown source ' + c.cite.doc);
    assert.equal(src.full.slice(c.cite.start, c.cite.end), c.cite.quote);
  }));
  assert.ok(textCites >= 5);
  assert.deepEqual(verifyCitations(ds, result).bad, []);
  assert.equal(result.citationCheck.ok, result.citationCheck.total);
});

test('no claim cites a quarantined source', () => {
  const bad = new Set(result.skeptic.quarantine.map((v) => v.id));
  result.forecasts.forEach((f) => f.bull.concat(f.bear, f.macro).forEach((c) => assert.ok(!bad.has(c.cite.doc))));
});

test('judge: probabilities stay inside the allowed band and 50% with no evidence', () => {
  result.forecasts.forEach((f) => assert.ok(f.p >= P_MIN && f.p <= P_MAX));
  assert.equal(judge([], [], [], 0.6).p, 0.5);
  assert.equal(judge([{ w: 50 }, { w: 1 }], [], [], 1).p, P_MAX);
  assert.equal(judge([], [{ w: -50 }, { w: -1 }], [], 1).p, P_MIN);
});

test('judge: more supporting weight never lowers the probability, and disagreement shrinks it', () => {
  let prev = 0;
  for (let w = -2; w <= 2; w += 0.25) {
    const p = judge(w > 0 ? [{ w }, { w: 0.01 }] : [], w < 0 ? [{ w }, { w: -0.01 }] : [], [], 0.6).p;
    assert.ok(p >= prev);
    prev = p;
  }
  const calm = judge([{ w: 0.6 }, { w: 0.2 }], [], [], 0.6), split = judge([{ w: 1.2 }, { w: 0.2 }], [{ w: -0.6 }], [], 0.6);
  assert.ok(split.shrinkUsed < calm.shrinkUsed);
});

test('beats and misses in filings move the forecast the right way', () => {
  const p = (id) => result.forecasts.find((f) => f.company === id);
  assert.ok(p('A01').bull.some((c) => c.key === 'beat' && c.cite.doc === 'A01-Q1'));
  assert.ok(p('A04').bear.some((c) => c.key === 'miss' && c.cite.doc === 'A04-Q1'));
  assert.ok(p('A01').p > p('A04').p);
});

test('portfolio respects position, sector and invested limits', () => {
  const pf = result.portfolio;
  assert.ok(pf.positions.length > 0);
  pf.positions.forEach((x) => { assert.ok(x.weight <= LIMITS.maxPosition + 1e-9); assert.ok(x.weight > 0); assert.ok(x.probability >= LIMITS.minProb); });
  Object.values(pf.sectors).forEach((w) => assert.ok(w <= LIMITS.maxSector + 1e-9));
  assert.ok(pf.invested <= LIMITS.maxInvested + 1e-9);
  assert.ok(Math.abs(pf.invested + pf.cash - 1) < 1e-9);
  assert.equal(pf.stress.length, 3);
  pf.stress.forEach((s) => assert.ok(s.pnl <= 0));
  assert.ok(-pf.stress.find((s) => s.id === 'single').pnl <= 0.2 * LIMITS.maxPosition + 1e-9);
});

test('drawdown stop moves the paper portfolio to cash in a crash', () => {
  const crash = fixture({ crashFrom: 100 });
  const bt = backtest(crash, analyze);
  assert.ok(bt.stops >= 1, 'stop should fire');
  const day = bt.equity.findIndex((x, i) => i > 0 && x === bt.equity[i - 1] && x < 1);
  assert.ok(day > 0, 'equity goes flat (cash) after the stop fires');
  assert.ok(bt.maxDD < bt.indexMaxDD, 'loss is cut well short of the index fall');
});

test('walk-forward backtest reports a Brier score and never looks ahead', () => {
  const bt = result.backtest;
  assert.ok(bt.samples.length > 0);
  assert.ok(bt.brier >= 0 && bt.brier <= 1);
  assert.ok(bt.shrink > 0 && bt.shrink <= 1);
  const early = analyze(ds, { asOf: 60 });
  assert.ok(!early.skeptic.verdicts.F02, 'items dated after the run date are invisible');
  assert.equal(early.events.length, 0);
});

test('text rules: rate moves and negation', () => {
  assert.equal(rateMove('RBI raises the repo rate by 50 bps').bps, 50);
  assert.equal(rateMove('The MPC cut the policy rate by 25 basis points').bps, -25);
  assert.equal(rateMove('RBI keeps the repo rate unchanged').bps, 0);
  assert.equal(rateMove('Tata Steel sales rose 5%'), null);
  assert.ok(extractClaims('The company denies any fraud.').every((c) => c.negated));
});

test('summaries exist in English and Hindi and carry the guardrail', () => {
  const f = result.forecasts[0];
  assert.match(summary(f, 'en').join(' '), /not investment advice/);
  assert.match(summary(f, 'hi').join(' '), /निवेश की सलाह नहीं/);
  const out = exportForecasts(ds, result), pf = exportPortfolio(ds, result);
  assert.equal(out.forecasts.length, ds.companies.length);
  assert.match(out.disclaimer, /Not investment advice/);
  assert.match(pf.type, /paper/);
  assert.doesNotMatch(JSON.stringify(out) + JSON.stringify(summary(f, 'en')), /guaranteed|you should buy/i);
});
