import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDataset, addFeedItem, parseCSV, normId } from '../js/loader.js';

const long = 'date,company,close,volume\n2030-01-01,Company A17,100,5\n2030-01-02,Company A17,110,6\n2030-01-01,B2,50,1\n2030-01-02,B2,49,2';

test('long CSV: ids are normalised and an equal-weight index is built when none is supplied', () => {
  const ds = buildDataset({ 'prices.csv': long });
  assert.deepEqual(ds.companies.map((c) => c.id), ['A17', 'B2']);
  assert.equal(ds.dates.length, 2);
  assert.ok(Math.abs(ds.index[1] - 100 * (1 + (0.10 - 0.02) / 2)) < 1e-9);
  assert.match(ds.indexSource, /equal-weighted/);
});

test('wide CSV, semicolons, quoted cells and a supplied index', () => {
  const ds = buildDataset({ 'data/Prices.csv': 'Date;A1;"B,2";NIFTY\nD1;10;20;1000\nD2;11;19;1010\nD10;12;18;1020' });
  assert.deepEqual(ds.companies.map((c) => c.id), ['A1', 'B,2']);
  assert.deepEqual(ds.dates, ['D1', 'D2', 'D10'], 'non-ISO day labels sort naturally');
  assert.deepEqual(ds.index, [1000, 1010, 1020]);
});

test('JSON price records with per-record source, as written by data/fetch.py', () => {
  const recs = { fetched_at: 'x', records: [{ date: '2030-01-01', ticker: 'TCS', close: 10, volume: 1, source: 's' }, { date: '2030-01-02', ticker: 'TCS', close: 11, volume: 1, source: 's' }, { date: '2030-01-01', ticker: 'NIFTY50', close: 100 }, { date: '2030-01-02', ticker: 'NIFTY50', close: 101 }] };
  const ds = buildDataset({ 'prices.json': JSON.stringify(recs), 'companies.json': JSON.stringify({ companies: [{ id: 'TCS', name: 'Tata Consultancy Services', sector: 'IT', pe: 25, debt_to_equity: 0.1 }] }) }, { fetched_at: 'now', sources: { prices: 'p', news: 'n' } });
  assert.equal(ds.companies.length, 1);
  assert.equal(ds.companies[0].pe, 25);
  assert.equal(ds.priceFile, 'prices.json');
  assert.deepEqual(ds.index, [100, 101]);
  assert.equal(ds.fetchedAt, 'now');
});

test('missing gaps are forward-filled and bad rows skipped', () => {
  const ds = buildDataset({ 'prices.csv': 'date,ticker,close\n2030-01-01,X,10\n2030-01-02,X,oops\n2030-01-03,X,12\n2030-01-01,Y,5\n2030-01-02,Y,6\n2030-01-03,Y,7' });
  assert.deepEqual(ds.prices.X.close, [10, 10, 12]);
});

test('feed as JSONL or wrapped JSON, with alternative field names and inferred source types', () => {
  const jsonl = '{"post_id":"p1","created_at":"2030-01-02T10:00:00","platform":"Twitter","user":"u","message":"A17 looks strong"}\nnot json\n{"id":"p2","timestamp":"2030-01-01","publisher":"Daily News","headline":"B2 wins order","tickers":"B2"}';
  const ds = buildDataset({ 'prices.csv': long, 'feed.jsonl': jsonl, 'news.json': JSON.stringify({ items: [{ id: 'n1', date: '2030-01-02', source: 'NSE exchange filing', company: 'Company A17', title: 'Board meeting' }] }) });
  const by = Object.fromEntries(ds.feed.map((f) => [f.id, f]));
  assert.equal(by.p1.sourceType, 'social');
  assert.deepEqual(by.p1.companies, ['A17'], 'company detected from the text');
  assert.equal(by.p1.day, 1);
  assert.equal(by.p2.sourceType, 'news');
  assert.equal(by.n1.sourceType, 'official');
  assert.deepEqual(by.n1.companies, ['A17']);
  assert.ok(ds.warnings.some((w) => /skipped 1/.test(w)));
});

test('documents: front matter, bare text and JSON are all accepted', () => {
  const ds = buildDataset({
    'prices.csv': long,
    'docs/a.md': '---\nid: D1\ncompany: A17\ntype: transcript\ndate: 2030-01-02\n---\n# Call\nRevenue grew 10%.',
    'docs/B2_results.txt': 'B2 profit rose 5%.',
    'docs/more.json': JSON.stringify([{ doc_id: 'J1', ticker: 'B2', category: 'broker note', passages: ['one', 'two'] }])
  });
  const by = Object.fromEntries(ds.docs.map((d) => [d.id, d]));
  assert.equal(by.D1.company, 'A17');
  assert.equal(by.D1.day, 1);
  assert.equal(by.B2_results.company, 'B2');
  assert.equal(by.B2_results.type, 'result');
  assert.equal(by.J1.full, 'one\n\ntwo');
  assert.equal(by.J1.official, false);
  assert.equal(by.D1.official, true);
});

test('empty or missing inputs do not throw', () => {
  const ds = buildDataset({});
  assert.equal(ds.companies.length, 0);
  assert.ok(ds.warnings.length > 0);
  assert.doesNotThrow(() => buildDataset({ 'prices.csv': '', 'feed.json': '{broken' }));
});

test('added items get unique ids and land on the latest trading day', () => {
  const ds = buildDataset({ 'prices.csv': long });
  const a = addFeedItem(ds, { id: 'same', title: 'x about A17' }), b = addFeedItem(ds, { id: 'same', title: 'y' });
  assert.notEqual(a.id, b.id);
  assert.equal(a.day, 1);
  assert.equal(a.userAdded, true);
});

test('helpers', () => {
  assert.deepEqual(parseCSV('a,b\n"x ""q""",2\n'), [['a', 'b'], ['x "q"', '2']]);
  assert.equal(normId(' Company_A17 '), 'A17');
});
