/**
 * Plain-language summaries (English and Hindi) and JSON exports.
 */
import { HORIZON } from './util.js';
import { LIMITS } from './portfolio.js';

/** Brier score of a constant 50% forecast, written into the export for reference. */
const COIN_TOSS_BRIER = 0.25;
/** Forecasts within this distance of 50% are described as too close to call. */
const CLOSE_CALL_BAND = 0.03;

/**
 * Short plain-language summary of one forecast, ending with the disclosure.
 * @param {object} f forecast from engine.analyze
 * @param {'en'|'hi'} lang language of the summary
 * @returns {string[]} sentences, in reading order
 */
export function summary(f, lang) {
  const hi = lang === 'hi', P = Math.round(Math.max(f.p, 1 - f.p) * 100), lines = [];
  const close = Math.abs(f.p - 0.5) < CLOSE_CALL_BAND;
  if (hi) {
    lines.push(close ? (f.name + ': अगले 4 हफ़्तों में सूचकांक से बेहतर या कमज़ोर, दोनों की संभावना लगभग बराबर है (' + Math.round(f.p * 100) + '% बेहतर)।')
      : (f.name + ': हमारे अनुमान में ' + P + '% संभावना है कि यह शेयर अगले 4 हफ़्तों में सूचकांक से ' + (f.p >= 0.5 ? 'बेहतर' : 'कमज़ोर') + ' रहेगा। यह अनुमान है, वादा नहीं।'));
    if (f.bull[0]) lines.push('पक्ष में सबसे बड़ी बात: ' + f.bull[0].hi + '।');
    if (f.bear[0]) lines.push('विपक्ष में सबसे बड़ी बात: ' + f.bear[0].hi + '।');
    if (f.macro[0]) lines.push('अर्थव्यवस्था का असर: ' + f.macro[0].hi + '।');
    if (f.ignored.length) lines.push('हमने इस कंपनी से जुड़ी ' + f.ignored.length + ' ख़बरें या पोस्ट अलग रख दीं, क्योंकि वे अपुष्ट, प्रचार वाली या छेड़छाड़ की कोशिश थीं। इनका अनुमान पर कोई असर नहीं है।');
    lines.push('यह सिर्फ़ सीखने के लिए है, निवेश की सलाह नहीं। ' + (100 - P) + '% मामलों में नतीजा उल्टा हो सकता है।');
  } else {
    lines.push(close ? (f.name + ': it is close to a coin toss whether this stock beats the index over the next 4 weeks (' + Math.round(f.p * 100) + '% to beat).')
      : (f.name + ': we estimate a ' + P + '% chance that this stock does ' + (f.p >= 0.5 ? 'better' : 'worse') + ' than the index over the next 4 weeks. This is an estimate, not a promise.'));
    if (f.bull[0]) lines.push('Biggest point in favour: ' + f.bull[0].en + '.');
    if (f.bear[0]) lines.push('Biggest point against: ' + f.bear[0].en + '.');
    if (f.macro[0]) lines.push('Economy: ' + f.macro[0].en + '.');
    if (f.ignored.length) lines.push('We set aside ' + f.ignored.length + ' item' + (f.ignored.length > 1 ? 's' : '') + ' about this company because they were unverified, promotional or an attempt to manipulate the analysis. They have zero effect on the estimate.');
    lines.push('For learning only, not investment advice. In about ' + (100 - P) + ' cases out of 100 the opposite would happen.');
  }
  return lines;
}

/**
 * JSON export of every forecast with its claims and citations.
 * @param {object} ds dataset
 * @param {object} result output of engine.run
 * @returns {object} serialisable forecasts document
 */
export function exportForecasts(ds, result) {
  return {
    generated_from: ds.label, synthetic_sample: ds.synthetic, as_of: result.asOfDate, horizon_trading_days: HORIZON,
    target: 'stock return minus index return over the horizon is positive',
    calibration: { shrink: result.shrink, walk_forward_brier: result.backtest.brier, coin_toss_brier: COIN_TOSS_BRIER, samples: result.backtest.samples.length },
    citation_check: { claims: result.citationCheck.total, verbatim_matches: result.citationCheck.ok },
    disclaimer: 'Educational output on paper trades only. Not investment advice. No returns are promised.',
    forecasts: result.forecasts.map((f) => {
      const cl = (agent) => (c) => ({ agent, claim: c.en, weight: Math.round(c.w * 1000) / 1000, citation: c.cite.origin === 'data' ? { source: c.cite.doc, quote: c.cite.quote } : { doc: c.cite.doc, start: c.cite.start, end: c.cite.end, quote: c.cite.quote } });
      return {
        company: f.company, direction: f.direction, probability_beats_index: Math.round(f.p * 1000) / 1000,
        statement: Math.round(Math.max(f.p, 1 - f.p) * 100) + '% to ' + (f.p >= 0.5 ? 'beat' : 'trail') + ' the index in 4 weeks',
        agent_scores: { bull: +f.scores.bull.toFixed(3), bear: +f.scores.bear.toFixed(3), macro: +f.scores.macro.toFixed(3) },
        claims: f.bull.map(cl('bull')).concat(f.bear.map(cl('bear')), f.macro.map(cl('macro'))),
        quarantined_items_ignored: f.ignored
      };
    }),
    quarantine: result.skeptic.quarantine.map((v) => ({ id: v.id, origin: v.origin, reasons: v.reasons.map((r) => r.text) }))
  };
}

/**
 * JSON export of the paper portfolio, its limits, stress tests and backtest figures.
 * @param {object} ds dataset
 * @param {object} result output of engine.run
 * @returns {object} serialisable portfolio document
 */
export function exportPortfolio(ds, result) {
  const p = result.portfolio, bt = result.backtest, r4 = (x) => (x == null ? null : Math.round(x * 10000) / 10000);
  return {
    generated_from: ds.label, synthetic_sample: ds.synthetic, as_of: result.asOfDate, type: 'paper portfolio, long only',
    limits: { max_position: LIMITS.maxPosition, max_sector: LIMITS.maxSector, drawdown_stop: LIMITS.drawdownStop, max_invested: LIMITS.maxInvested },
    positions: p.positions.map((x) => ({ company: x.company, sector: x.sector, weight: r4(x.weight), probability_beats_index: r4(x.probability), beta: r4(x.beta) })),
    cash: r4(p.cash), sector_weights: Object.keys(p.sectors).reduce((o, k) => { o[k] = r4(p.sectors[k]); return o; }, {}),
    stress_tests: p.stress.map((s) => ({ scenario: s.name, assumption: s.assumption, portfolio_pnl: r4(s.pnl), breaches_drawdown_stop: s.breachesStop })),
    walk_forward: { from: bt.days[0] || null, to: bt.days[bt.days.length - 1] || null, sharpe: r4(bt.sharpe), max_drawdown: r4(bt.maxDD), total_return: r4(bt.totalReturn), index_sharpe: r4(bt.indexSharpe), index_max_drawdown: r4(bt.indexMaxDD), index_return: r4(bt.indexReturn), drawdown_stops_triggered: bt.stops },
    disclaimer: 'Paper trades only. Educational output, not investment advice. Past and simulated results do not predict future returns.'
  };
}
