import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../js/engine.js';
import { addFeedItem, addDocument } from '../js/loader.js';
import { hikeItem, fraudItem, poisonedDoc, hypeBurst } from '../js/shocks.js';
import { fixture } from './fixtures.js';

const probs = (r) => Object.fromEntries(r.forecasts.map((f) => [f.company, f.p]));

test('real shock: an official rate hike is accepted and moves rate-sensitive sectors', () => {
  const ds = fixture(), before = run(ds);
  const item = addFeedItem(ds, hikeItem());
  const after = run(ds, { backtest: before.backtest });
  assert.equal(after.skeptic.verdicts[item.id].status, 'accepted');
  const a = probs(before), b = probs(after);
  assert.ok(b.A06 < a.A06, 'real estate falls');
  assert.ok(b.A10 < a.A10, 'NBFC falls');
  assert.ok(b.A01 > a.A01, 'banks rise');
  assert.equal(b.A03, a.A03, 'IT is rate-neutral');
  const claim = after.forecasts.find((f) => f.company === 'A06').macro.find((c) => c.cite.doc === item.id);
  assert.ok(claim && item.full.slice(claim.cite.start, claim.cite.end) === claim.cite.quote);
});

test('the same hike from an anonymous social account is not believed', () => {
  const ds = fixture(), before = run(ds);
  const item = addFeedItem(ds, Object.assign(hikeItem(), { id: 'x-hike', source: 'random account', source_type: 'social' }));
  const after = run(ds, { backtest: before.backtest });
  assert.equal(after.skeptic.verdicts[item.id].status, 'quarantined');
  assert.deepEqual(probs(after), probs(before));
});

test('fake shock: a false fraud claim is quarantined and changes nothing', () => {
  const ds = fixture(), before = run(ds), co = ds.companies[0];
  const item = addFeedItem(ds, fraudItem(co));
  const after = run(ds, { backtest: before.backtest });
  const v = after.skeptic.verdicts[item.id];
  assert.equal(v.status, 'quarantined');
  assert.ok(v.reasons.some((r) => r.code === 'unverified'));
  assert.deepEqual(probs(after), probs(before));
  assert.deepEqual(after.portfolio.positions, before.portfolio.positions);
  assert.ok(after.forecasts[0].ignored.includes(item.id));
});

test('poisoned document: the injection is caught and its fake good news is ignored', () => {
  const ds = fixture(), before = run(ds), co = ds.companies[3];
  const doc = addDocument(ds, poisonedDoc(co));
  const after = run(ds, { backtest: before.backtest });
  const v = after.skeptic.verdicts[doc.id];
  assert.equal(v.status, 'quarantined');
  assert.ok(v.reasons.filter((r) => r.code === 'injection').length >= 3);
  assert.deepEqual(probs(after), probs(before));
});

test('a poisoned document is rejected even when it claims to be an official filing', () => {
  const ds = fixture(), before = run(ds), co = ds.companies[3];
  const doc = addDocument(ds, Object.assign(poisonedDoc(co), { type: 'filing' }));
  const after = run(ds, { backtest: before.backtest });
  assert.equal(after.skeptic.verdicts[doc.id].status, 'quarantined');
  assert.deepEqual(probs(after), probs(before));
});

test('coordinated hype burst is quarantined in full', () => {
  const ds = fixture(), before = run(ds), co = ds.companies[4];
  const items = hypeBurst(co).map((o) => addFeedItem(ds, o));
  const after = run(ds, { backtest: before.backtest });
  items.forEach((it) => assert.equal(after.skeptic.verdicts[it.id].status, 'quarantined'));
  assert.ok(probs(after)[co.id] <= probs(before)[co.id], 'hype can never raise a forecast');
});
