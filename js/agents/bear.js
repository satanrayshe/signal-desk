/**
 * Bear agent: argues the case against from misses, guidance cuts, debt, weak momentum,
 * stretched prices and rich valuation. It only sees evidence the Skeptic accepted.
 */
import { clamp, pct } from '../util.js';
import { priceCite } from '../features.js';

/**
 * Build the Bear's claims for one company.
 * @param {object} ctx { ds, co, f, T, text, medPe } built by engine.analyze
 * @returns {{claims: object[]}} negative-weight claims, each with a citation
 */
export function bearClaims(ctx) {
  const { ds, co, f, T, text, medPe } = ctx;
  const claims = text.filter((c) => c.w < 0);
  const dataCite = (quote) => ({ doc: ds.companyFile || 'companies', origin: 'data', company: co.id, quote });
  const mom = clamp(2.0 * f.rel60 + 1.5 * f.rel20, -0.5, 0.5);
  if (mom <= -0.04) {
    const quote = co.id + ' ' + pct(f.r60) + ' vs index ' + pct(f.m60) + ' over 60 trading days; ' + pct(f.r20) + ' vs ' + pct(f.m20) + ' over 20';
    claims.push({ key: 'momentum', w: mom, en: 'the share price has been lagging the index', hi: 'शेयर की कीमत सूचकांक से पीछे चल रही है', cite: priceCite(ds, co.id, T, 60, quote) });
  }
  if (f.r60 > 0.30 && f.rel20 > 0.10) {
    claims.push({ key: 'stretched', w: -0.15, en: 'the price has run up very fast and may be stretched', hi: 'कीमत बहुत तेज़ी से बढ़ी है और खिंची हुई हो सकती है', cite: priceCite(ds, co.id, T, 60, co.id + ' up ' + pct(f.r60) + ' in 60 trading days') });
  }
  if (medPe && co.pe != null && co.pe > 1.5 * medPe) {
    claims.push({ key: 'valuation', w: -0.2, en: 'the stock is priced well above its peers', hi: 'शेयर अपने जैसी कंपनियों से काफ़ी महँगा है', cite: dataCite(co.id + ' P/E ' + co.pe + ' vs universe median ' + medPe) });
  }
  if (co.de != null && co.de > 1.5 && !/bank|nbfc|financ|insur/i.test(co.sector)) {
    claims.push({ key: 'leverage', w: -0.15, en: 'the company carries a lot of debt', hi: 'कंपनी पर कर्ज़ ज़्यादा है', cite: dataCite(co.id + ' debt-to-equity ' + co.de) });
  }
  claims.sort((a, b) => a.w - b.w);
  return { claims };
}
