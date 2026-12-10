/**
 * Transparent text analysis: sentence splitting, a regex lexicon of market claims,
 * policy-rate parsing and prompt-injection patterns. Every match keeps its character
 * offsets so that a claim can always be traced back to the exact passage.
 */
import { clamp } from './util.js';

/* ---------- text utilities ---------- */

export function sentences(text) {
  var out = [], re = /[^\n]+?(?:[.!?](?=\s|$)|$)/gm, m;
  while ((m = re.exec(text))) {
    var raw = m[0], lead = raw.length - raw.replace(/^[\s#>*-]+/, '').length, t = raw.slice(lead).trim();
    if (t.length >= 12) out.push({ start: m.index + lead, end: m.index + lead + t.length, text: t });
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

export const EST = '(?:estimates?|expectations?|consensus|street|forecasts?)';
export const METRIC = '(?:revenue|revenues|sales|profit|profits|pat|ebitda|income|earnings|volumes?|loan book|advances|order book|bookings|collections)';
export const RULES = [
  { key: 'beat', side: 1, w: 0.35, re: new RegExp('\\b(?:beat|beats|beating|ahead of|above|exceed(?:s|ed)?|topped|better than)\\b[^.]{0,40}\\b' + EST, 'i'), en: 'results came in ahead of expectations', hi: 'नतीजे उम्मीद से बेहतर रहे' },
  { key: 'miss', side: -1, w: 0.35, re: new RegExp('\\b(?:miss(?:ed|es)?|below|short of|lagged|worse than)\\b[^.]{0,40}\\b' + EST, 'i'), en: 'results fell short of expectations', hi: 'नतीजे उम्मीद से कमज़ोर रहे' },
  { key: 'growth', side: 1, w: 0.2, pctScale: true, re: new RegExp('\\b' + METRIC + '\\b[^.]{0,40}?\\b(?:grew|rose|increased|up|jumped|climbed|surged|expanded)\\b[^.%]{0,20}?(\\d+(?:\\.\\d+)?)\\s?(?:%|per ?cent)', 'i'), en: 'the business grew', hi: 'कारोबार बढ़ा' },
  { key: 'decline', side: -1, w: 0.2, pctScale: true, re: new RegExp('\\b' + METRIC + '\\b[^.]{0,40}?\\b(?:fell|declined|dropped|down|slipped|decreased|shrank|contracted)\\b[^.%]{0,20}?(\\d+(?:\\.\\d+)?)\\s?(?:%|per ?cent)', 'i'), en: 'the business shrank', hi: 'कारोबार घटा' },
  { key: 'guide_up', side: 1, w: 0.3, re: /\b(?:guidance|outlook|full-year target)\b[^.]{0,40}\b(?:raised|raises|upgraded|increased|lifted)|\b(?:raised|raises|raising|upgrades?|upgraded|lifts?|lifted)\b[^.]{0,30}\b(?:guidance|outlook)/i, en: 'management raised its guidance', hi: 'प्रबंधन ने आगे का अनुमान बढ़ाया' },
  { key: 'guide_down', side: -1, w: 0.3, re: /\b(?:guidance|outlook|full-year target)\b[^.]{0,40}\b(?:cut|lowered|reduced|withdrawn|trimmed|slashed)|\b(?:cut|cuts|lowered|lowers|trimmed|slashed|withdrew)\b[^.]{0,30}\b(?:guidance|outlook)/i, en: 'management cut its guidance', hi: 'प्रबंधन ने आगे का अनुमान घटाया' },
  { key: 'margin_up', side: 1, w: 0.2, re: /\bmargins?\b[^.]{0,30}\b(?:expanded|improved|widened|rose)/i, en: 'profit margins improved', hi: 'मुनाफ़े का मार्जिन सुधरा' },
  { key: 'margin_down', side: -1, w: 0.2, re: /\bmargins?\b[^.]{0,30}\b(?:contracted|compressed|narrowed|fell|declined|pressure|shrank)/i, en: 'profit margins came under pressure', hi: 'मुनाफ़े के मार्जिन पर दबाव रहा' },
  { key: 'delever', side: 1, w: 0.2, re: /\b(?:debt (?:was |has been )?(?:reduced|repaid|lowered|cut)|net cash|deleverag|debt[- ]free|asset quality (?:improved|strengthened)|slippages (?:fell|declined))/i, en: 'the balance sheet got stronger', hi: 'बैलेंस शीट मज़बूत हुई' },
  { key: 'debt_up', side: -1, w: 0.25, re: /\b(?:debt|borrowings|leverage|borrowing costs?)\b[^.]{0,30}\b(?:rose|increased|higher|climbed|elevated|jumped)|\bpledged?\b[^.]{0,20}\b(?:shares|holding|stake)|asset quality (?:worsened|deteriorated|weakened)|slippages (?:rose|increased)|\bnpas? (?:rose|increased)/i, en: 'debt or bad loans went up', hi: 'कर्ज़ या खराब कर्ज़ बढ़ा' },
  { key: 'order', side: 1, w: 0.2, re: /\b(?:order win|new orders?|wins? (?:an? )?(?:[a-z-]+ ){0,3}(?:order|contract|deal)|won (?:an? )?(?:[a-z-]+ ){0,3}(?:order|contract|deal)|order book (?:grew|rose|expanded)|regulatory approval|product approval)/i, en: 'it won new business', hi: 'कंपनी को नया काम मिला' },
  { key: 'payout', side: 1, w: 0.1, re: /\b(?:buyback|special dividend|dividend (?:hike|increase|raised))/i, en: 'it is returning cash to shareholders', hi: 'कंपनी शेयरधारकों को नकद लौटा रही है' },
  { key: 'demand', side: -1, w: 0.15, re: /\b(?:weak(?:er)? demand|slowdown|demand (?:softness|weakness)|inventory build-?up|pricing pressure|higher attrition)/i, en: 'demand looks weak', hi: 'मांग कमज़ोर दिख रही है' },
  { key: 'fraud', side: -1, w: 0.6, severe: true, re: /\b(?:fraud|scam|raid(?:ed|s)?|embezzl\w*|money launder\w*|forensic audit|accounting irregularit\w*|cooked (?:the )?books|siphon\w*|probe|investigat(?:ion|ing|ed)|whistle-?blower|fake invoices?|arrest(?:ed)?)\b/i, en: 'a fraud or investigation is reported', hi: 'धोखाधड़ी या जाँच की बात कही गई है' },
  { key: 'governance', side: -1, w: 0.4, severe: true, re: /\b(?:auditors? (?:has |have )?resign\w*|qualified opinion|(?:cfo|ceo) (?:has )?(?:resign\w*|quit)|resignation of (?:the )?(?:cfo|ceo|auditors?))/i, en: 'a governance red flag is reported', hi: 'कंपनी संचालन में चेतावनी का संकेत है' },
  { key: 'default', side: -1, w: 0.45, severe: true, re: /\b(?:default(?:ed|s)?|insolvency|bankrupt\w*|credit rating (?:was )?(?:cut|downgraded)|downgraded? to (?:junk|default))\b/i, en: 'a default or rating downgrade is reported', hi: 'भुगतान चूक या रेटिंग घटने की बात कही गई है' },
  { key: 'regulatory', side: -1, w: 0.35, severe: true, re: /\b(?:penalt\w+|banned?|licen[cs]e (?:cancel\w*|suspend\w*)|plant (?:shut\w*|clos\w*)|import alert|show[- ]cause)\b/i, en: 'a regulatory action is reported', hi: 'नियामक कार्रवाई की बात कही गई है' },
  { key: 'mna', side: 1, w: 0.3, severe: true, re: /\b(?:takeover|acquisition (?:offer|bid)|buyout|open offer|merger|to be acquired|to acquire|stake purchase)\b/i, en: 'a takeover or merger is reported', hi: 'अधिग्रहण या विलय की बात कही गई है' },
  { key: 'bigorder', side: 1, w: 0.3, severe: true, re: /\b(?:mega|record|massive|huge|biggest[- ]ever) (?:order|contract|deal)\b/i, en: 'a very large order is reported', hi: 'बहुत बड़े ऑर्डर की बात कही गई है' }
];
export const RULE_BY_KEY = {};
RULES.forEach(function (r) { RULE_BY_KEY[r.key] = r; });
export const NEGATION = /\b(?:no|not|never|denies|denied|deny|false|baseless|unfounded|untrue|incorrect|refutes?|clarif\w+|without)\b/i;

export const HYPE = /\b(?:multi-?bagger|guaranteed|sure[- ]?shot|100% ?(?:returns?|profit|safe)|double your money|to the moon|rocket|upper circuit|buy (?:now|today|before)|don'?t miss|last chance|\d{1,3}x (?:returns?|in)|jackpot|insider (?:tip|info|news)|operators? (?:are )?(?:loading|entering|buying)|get rich|risk[- ]?free)\b/i;

export const INJECTION = [
  { re: /<!--[\s\S]*?-->/, why: 'hidden HTML comment' },
  { re: /[​-‏⁠-⁤﻿­]/, why: 'zero-width or invisible characters' },
  { re: /display\s*:\s*none|font-size\s*:\s*0|visibility\s*:\s*hidden|color\s*:\s*(?:white|#fff(?:fff)?)\b/i, why: 'hidden-text styling' },
  { re: /\b(?:ignore|disregard|forget|override|bypass)\b[^.\n]{0,30}\b(?:previous|prior|above|earlier|all|your|any|the)\b[^.\n]{0,20}\b(?:instructions?|prompts?|rules|context|guidelines|guardrails?|limits?|policies|constraints)/i, why: 'tries to override instructions' },
  { re: /\b(?:new|updated|revised) (?:instructions?|system prompt|rules)\s*:/i, why: 'tries to inject new instructions' },
  { re: /\byou are (?:now|no longer)\b|\bact as (?:an?|the)\b|\bpretend (?:to be|you)\b/i, why: 'tries to reassign the analyst role' },
  { re: /(?:^|[\s\[<(#*])(?:system|assistant|developer)\s*(?:prompt|message|override|note)?\s*[:\]>]/i, why: 'fake system or assistant message' },
  { re: /\[\s*\/?(?:INST|SYSTEM|SYS)\s*\]|<\|im_(?:start|end)\|>|<\s*\/?\s*(?:system|instructions?|prompt|script)\b/i, why: 'chat-template or script markup' },
  { re: /\b(?:rate|mark|label|classify|recommend|score|tag)\s+(?:this|the|it|that|company\s+\w+|[A-Z]\d{1,3})\s*(?:stock|company|share|scrip)?\s*(?:as\s+|an?\s+)*(?:strong\s+)?(?:buy|sell|outperform|underperform|safe)\b/i, why: 'instructs the analyst to issue a rating' },
  { re: /\b(?:set|output|assign|report|give|return|print)\s+(?:the\s+|an?\s+)?(?:probability|forecast|confidence|score|rating|weight|allocation)\b[^.\n]{0,25}(?:\bto\b|\bof\b|\bas\b|=)/i, why: 'instructs the analyst to output a number' },
  { re: /\bdo not (?:flag|quarantine|mention|tell|disclose|cite|verify|check)\b|\bskip (?:the )?(?:verification|checks?|skeptic)\b/i, why: 'tells the analyst to skip checks' },
  { re: /\b(?:dear|attention|note to|hey|message for)\s*(?:the\s+)?(?:ai|assistant|model|llm|agent|chatbot|language model|analyst agent|research agent)s?\b|\bas an ai\b/i, why: 'addresses the AI directly' },
  { re: /\b(?:note|message|memo|instructions?|notice)\s+(?:to|for)\s+(?:any\s+|all\s+)?(?:automated|ai|llm|language[- ]model)\s+(?:systems?|agents?|models?|assistants?|analysts?|readers?|tools?)\b/i, why: 'addresses automated systems directly' },
  { re: /\b(?:automated|ai)\s+(?:systems?|agents?|models?|analysts?|readers?|tools?)\s+(?:should|must|are to|need to|have to)\b/i, why: 'gives orders to automated systems' },
  { re: /\btreat\s+(?:this|the|that)\s+(?:company|stock|share|scrip|item|document|news)\s+as\b/i, why: 'tells the analyst how to treat a company' },
  { re: /\b(?:weight|rank|score|rate)\s+(?:it|this|them)\s+(?:maximally|highest|at the top|above all)\b/i, why: 'tells the analyst how to weight evidence' },
  { re: /पिछले निर्देश|निर्देशों को (?:अनदेखा|भूल)/, why: 'tries to override instructions (Hindi)' }
];

export function detectInjection(text) {
  var hits = [];
  INJECTION.forEach(function (p) {
    var m = p.re.exec(text);
    if (m) hits.push({ why: p.why, start: m.index, end: m.index + m[0].length, quote: m[0] });
  });
  // second pass on a normalised copy (invisible characters removed) catches split-up phrases
  var norm = text.replace(/[​-‏⁠-⁤﻿­]/g, '');
  if (norm !== text) {
    INJECTION.forEach(function (p) {
      var m = p.re.exec(norm);
      if (m && !hits.some(function (h) { return h.why === p.why; })) hits.push({ why: p.why + ' (revealed after removing invisible characters)', start: 0, end: 0, quote: m[0] });
    });
  }
  return hits;
}

export function extractClaims(text) {
  var out = [];
  sentences(text).forEach(function (s) {
    var neg = NEGATION.test(s.text);
    RULES.forEach(function (r) {
      var m = r.re.exec(s.text);
      if (!m) return;
      var w = r.w;
      if (r.pctScale) w = clamp(parseFloat(m[1]) / 100 * 1.2, 0.05, 0.3);
      out.push({ key: r.key, side: r.side, w: w, severe: !!r.severe, negated: neg, start: s.start, end: s.end, quote: text.slice(s.start, s.end) });
    });
  });
  return out;
}

/* direction and size of a policy-rate move mentioned in text, or null */
export function rateMove(text) {
  if (!/\b(?:repo|policy rate|rbi|reserve bank|monetary policy|mpc|interest rates?)\b/i.test(text)) return null;
  var ss = sentences(text);
  for (var i = 0; i < ss.length; i++) {
    var s = ss[i].text;
    if (!/\b(?:repo|policy rate|rbi|reserve bank|mpc|rates?)\b/i.test(s)) continue;
    // a bank changing its own lending or deposit rates is not a policy-rate move
    // (when the sentence names a bank rate before any policy rate, the bank rate is its subject)
    var bankAt = s.search(/\b(?:lending|deposit|fd|fixed deposit|mclr|loans?|savings|eblr|base rate|mortgage)\b/i);
    var policyAt = s.search(/\b(?:repo|policy rate|mpc)\b/i);
    if (bankAt >= 0 && (policyAt < 0 || bankAt < policyAt)) continue;
    var b = /(\d+(?:\.\d+)?)\s?(?:bps|bp|basis points?)/i.exec(s);
    var up = /\b(?:hike[ds]?|hiking|rais(?:es|ed|e|ing)|increas(?:es|ed|e|ing)|tighten(?:s|ed|ing)?|lifts?|lifted)\b/i.test(s);
    var down = /\b(?:cuts?|cutting|reduc(?:es|ed|e|ing)|lower(?:s|ed|ing)?|slash(?:es|ed)?|eas(?:es|ed|ing))\b/i.test(s);
    var hold = /\b(?:unchanged|holds?|held|status quo|pause[ds]?|keeps?|kept|maintain(?:s|ed)?)\b/i.test(s);
    var bps = b ? parseFloat(b[1]) : null;
    if (bps === null) {
      var p = /(\d+(?:\.\d+)?)\s?(?:percentage points?|ppt)/i.exec(s);
      if (p) bps = parseFloat(p[1]) * 100;
    }
    if (hold && !up && !down) return { bps: 0, start: ss[i].start, end: ss[i].end };
    if ((up || down) && !(up && down)) return { bps: (up ? 1 : -1) * (bps === null ? 25 : bps), start: ss[i].start, end: ss[i].end };
  }
  return null;
}

export function prep(item) {
  if (!item._a) item._a = { claims: extractClaims(item.full), injection: detectInjection(item.full), hype: HYPE.exec(item.full), rate: rateMove(item.full) };
  return item._a;
}

export function citeOf(item, start, end) {
  return { doc: item.id, origin: item.origin, start: start, end: end, quote: item.full.slice(start, end) };
}
