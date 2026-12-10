/**
 * Bull agent: argues the case for outperformance from momentum, earnings beats,
 * guidance, order wins and cheap valuation. It only sees evidence the Skeptic accepted.
 */
import { clamp, pct } from '../util.js';
import { priceCite } from '../features.js';

/**
 * Build the Bull's claims for one company.
 * @param {object} ctx { ds, co, f, T, text, medPe, pumped } built by engine.analyze
 * @returns {{claims: object[], notes: object[]}} positive-weight claims, each with a citation
 */
export function bullClaims(ctx) {
  const { ds, co, f, T, text, medPe, pumped } = ctx;
  const claims = text.filter((c) => c.w > 0);
  const notes = [];
  const mom = clamp(2.0 * f.rel60 + 1.5 * f.rel20, -0.5, 0.5);
  if (mom >= 0.04) {
    let w = mom;
    if (pumped) {
      w = mom * 0.3;
      notes.push({
        en: 'The recent price rise overlaps with promotional posts we quarantined, so the Skeptic cut the weight of price momentum by 70%.',
        hi: 'हाल की तेज़ी उन प्रचार वाली पोस्ट के साथ आई है जिन्हें हमने अलग रखा, इसलिए कीमत की रफ़्तार को 70% कम वज़न दिया गया।'
      });
    }
    const quote = co.id + ' ' + pct(f.r60) + ' vs index ' + pct(f.m60) + ' over 60 trading days; ' + pct(f.r20) + ' vs ' + pct(f.m20) + ' over 20';
    claims.push({ key: 'momentum', w, en: 'the share price has been beating the index', hi: 'शेयर की कीमत सूचकांक से बेहतर चल रही है', cite: priceCite(ds, co.id, T, 60, quote) });
  }
  if (medPe && co.pe != null && co.pe > 0 && co.pe < 0.7 * medPe) {
    claims.push({ key: 'valuation', w: 0.1, en: 'the stock is priced below its peers', hi: 'शेयर अपने जैसी कंपनियों से सस्ता है', cite: { doc: ds.companyFile || 'companies', origin: 'data', company: co.id, quote: co.id + ' P/E ' + co.pe + ' vs universe median ' + medPe } });
  }
  claims.sort((a, b) => b.w - a.w);
  return { claims, notes };
}
