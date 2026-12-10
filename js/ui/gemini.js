/**
 * Optional rewording of the built-in summary by Google Gemini, with the user's own key.
 * The key is held in memory only. Quarantined text never leaves the page.
 */
import { summary } from '../explain.js';
import { state, $, fcOf } from './state.js';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
/** Reworded text containing advice or promised returns is discarded. */
const GUARDRAIL = /\b(guarantee\w*|sure[- ]shot|you should (buy|sell)|buy now|sell now)\b/i;

/**
 * Ask Gemini to reword the summary and show the result in #gemini-out. Only accepted, cited evidence is sent.
 * @returns {Promise<void>}
 */
export async function gemini() {
  const out = $('gemini-out'), key = ($('gemini-key').value || '').trim();
  state.apiKey = key;
  if (!key) { out.textContent = 'Paste a Gemini API key first. The built-in summary above works without one.'; return; }
  const f = fcOf(state.company);
  const facts = summary(f, 'en').join('\n') + '\nEvidence:\n' + f.bull.concat(f.bear, f.macro).map((c) => `- ${c.en} [${c.cite.doc}]`).join('\n');
  const prompt = 'Rewrite the following for a first-time Indian retail investor in ' + (state.lang === 'hi' ? 'simple Hindi' : 'simple English') + ', in at most 120 words. Use only the facts given. Keep the probability exactly. Do not give advice, do not say buy or sell, do not promise returns. End with: "Education only, not investment advice."\n\n' + facts;
  out.textContent = 'Asking Gemini...';
  try {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }), referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    const text = ((((j.candidates || [])[0] || {}).content || {}).parts || []).map((p) => p.text || '').join(' ').trim();
    if (!text || GUARDRAIL.test(text)) out.textContent = 'The reworded text broke the guardrails (advice or promised returns), so it was discarded. Use the built-in summary above.';
    else out.textContent = text;
  } catch (e) {
    out.textContent = 'Gemini request failed (' + e.message + '). The built-in summary above is unaffected.';
  }
}
