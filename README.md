# Signal Desk

[![tests](https://github.com/satanrayshe/signal-desk/actions/workflows/test.yml/badge.svg)](https://github.com/satanrayshe/signal-desk/actions/workflows/test.yml)

![Forecast and debate view: Bull, Bear, Macro and Skeptic claims with citation chips, and the Judge's arithmetic](docs/screenshot.png)

A research desk for first-time Indian retail investors that runs entirely in the browser. Five transparent agents read prices and headlines for large NSE stocks, argue, and commit to a probability. Every claim links to the passage it came from, and rumours, coordinated hype and prompt injections are quarantined before they can move a forecast.

Live app: https://satanrayshe.github.io/signal-desk/

Repository: https://github.com/satanrayshe/signal-desk

## At a glance

| | |
|---|---|
| **Chosen vertical** | "Signal in the noise" (promptwaves 2026, PromptWars x jsmyn.labs): a multi-agent research desk for first-time retail investors in India |
| **Persona** | A first-time investor who has a few stocks in mind, sees headlines and social posts about them, and cannot tell which ones to trust |
| **What it decides** | For each stock, the probability that it beats the NIFTY 50 over the next 4 weeks, which evidence to trust or quarantine, and how a paper portfolio should be sized within risk limits |
| **Stack** | Plain HTML, CSS and ES modules, no build step and no runtime dependencies. Python + `yfinance` for the data fetch. GitHub Actions for tests and data refresh, GitHub Pages for hosting. Optional Google Gemini (`gemini-2.5-flash`) summary with the user's own key |
| **Run it** | Open the live app, or serve the folder with any static server (`python -m http.server`) and open `index.html`. Tests: `npm test` |

## Approach and logic

1. **Load.** `js/loader.js` reads the snapshot (prices, company fundamentals, headlines) and normalises it. Every record keeps its source.
2. **Filter first.** The Skeptic (`js/agents/skeptic.js`) checks every feed item before any other agent sees it: prompt-injection patterns, coordinated hype bursts, promotional language from weak sources, and severe claims without an official source or two independent publishers. Rejected items go to quarantine with the reason and add nothing to any forecast.
3. **Debate.** Bull, Bear and Macro agents turn accepted evidence and price features into claims. Each claim has a signed weight and a citation (document id, offsets and the quoted text, or the price rows it was computed from).
4. **Decide.** The Judge (`js/agents/judge.js`) adds the weights in log-odds, converts them to a probability, shrinks toward 50% by a factor fitted on a walk-forward backtest, and clamps to 15-85%. It shows its arithmetic.
5. **Size.** `js/portfolio.js` builds a long-only paper portfolio from the forecasts, scaled by conviction and held inside hard limits (10% per stock, 30% per sector, 90% invested, 8% drawdown stop), then stress-tests it.
6. **Explain.** `js/explain.js` writes a short plain-language summary in English or Hindi with the disclosure attached.
7. **Re-run.** Adding a feed item (or pressing a market-shock button) re-runs steps 2 to 6 in the browser in milliseconds and lists exactly what changed and why.

```mermaid
flowchart LR
  D[Snapshot: prices, fundamentals, headlines] --> S[Skeptic: injection, hype, unverified claims]
  U[Judge adds an item] --> S
  S -->|quarantined, with reason| Q[Quarantine]
  S -->|accepted| B[Bull]
  S -->|accepted| R[Bear]
  S -->|accepted| M[Macro]
  B --> J[Judge: log-odds, calibrated shrink, 15-85%]
  R --> J
  M --> J
  J --> P[Paper portfolio: limits and stress tests]
  J --> E[Plain-language summary, English or Hindi]
```

## Assumptions

- The user wants education, not a trading signal. The desk outputs probabilities and reasons, never "buy" or "sell", and trades on paper only.
- The universe is 24 large, liquid NSE stocks across 10 sectors, benchmarked against the NIFTY 50, over a 20-trading-day horizon.
- Yahoo Finance and Google News RSS are accurate enough for education but can be delayed or incomplete. The app shows the "Data as of" time.
- Source credibility follows a fixed order: official (RBI, exchange filings, company releases) above established news, above blogs, above social posts. The source type of an item added in the browser is taken as given.
- Sector sensitivities to interest rates and the stress-test shocks are stated heuristics, not estimated parameters.
- A 4-week edge on large caps is small, so forecasts near 50% are expected. The backtest measures this rather than hiding it.

## How it scores against the evaluation areas

| Area | Evidence |
|---|---|
| Problem statement alignment | All eight requirements and the three market-shock tests are mapped to code below. Judges can add any item and re-run live. |
| Code quality | One small module per agent in `js/agents/`, pure functions with JSDoc, no build step, no dependencies. The same modules run in the browser, in the tests and in `tools/make_outputs.mjs`. |
| Security | Content-Security-Policy (`script-src 'self'`, no inline script, no `eval`), all untrusted text escaped before rendering, prompt-injection quarantine, optional API key kept in memory only and never stored or committed, no secrets in the repo. See [SECURITY.md](SECURITY.md). |
| Efficiency | Full analysis of 24 stocks and 300+ headlines runs in about 30 ms in the browser. Per-item text analysis is cached, burst detection is capped per company, the core makes zero model calls (zero running cost), and the snapshot is gzipped to about 250 KB. |
| Testing | `npm test` runs dependency-free `node --test` suites: injection detection, hype bursts, citation integrity, probability range, portfolio limits, loader tolerance, the committed snapshot, and the three market shocks end to end. CI runs them on every push and before any data refresh is committed. `npm run coverage` reports about 96% line coverage of the modules the tests load (the browser UI in `js/ui/` is not unit-tested). |
| Accessibility | Semantic landmarks, skip link, labelled form controls, ARIA tabs with keyboard support, focus returned after the source drawer closes, `aria-live` re-run announcements, text alternatives for charts, WCAG AA contrast, reduced-motion support and a Hindi toggle. |
| Google services | Google News RSS supplies the headlines. Google Gemini (`gemini-2.5-flash`) can write an optional plain-language summary with the user's own key, and is sent accepted evidence only. |

## The problem

A first-time investor sees a price chart, a few headlines and a lot of social media posts. Some of those posts are planted. Most tools either give a confident "buy" with no sources, or bury the reader in jargon.

Signal Desk tries to be right, sourced and hard to fool:

- It states a probability, not a recommendation: "58% to beat the NIFTY 50 in 4 weeks".
- Each reason is a quoted passage that the reader can click and see highlighted in its source.
- Anything unverified, promotional or instruction-like is set aside, shown with the reason, and given zero weight.
- It trades on paper only, inside fixed risk limits, and says so on every screen.

## How the eight requirements are met

| # | Requirement | Where | How |
|---|---|---|---|
| 1 | Research | `js/loader.js` (`buildDataset`, `finalize`), `js/text.js` (`sentences`, `extractClaims`, `rateMove`), `js/features.js` (`priceFeatures`) | Loads prices, company fundamentals, headlines and documents. Extracts claims with a readable regex lexicon (`RULES`) and computes 20 and 60-day return against the NIFTY 50, volatility, beta and volume spikes. |
| 2 | Debate | `js/agents/bull.js` (`bullClaims`), `js/agents/bear.js` (`bearClaims`), `js/agents/skeptic.js` (`runSkeptic`), `js/agents/macro.js` (`macroClaims`), `js/agents/judge.js` (`judge`) | Four agents with different views produce weighted, cited claims. The Judge adds them up and shows its arithmetic. |
| 3 | Forecast with a probability | `js/agents/judge.js` (`judge`), `js/backtest.js` (`backtest`) | Logistic probability that the stock beats the NIFTY 50 over the next 20 trading days, shrunk toward 50% and clamped to 15-85%. The shrink factor is fitted on a walk-forward backtest. |
| 4 | Cite everything | `js/text.js` (`extractClaims`), `js/engine.js` (`verifyCitations`) | Each claim carries a document id, start and end offsets, and the quoted snippet. `verifyCitations` checks that every snippet is a verbatim substring at its offsets. Headline claims link to the article; price claims cite the snapshot file and date range. |
| 5 | Reject manipulation | `js/text.js` (`INJECTION`, `detectInjection`), `js/agents/skeptic.js` (`findBursts`, `credibility`, `runSkeptic`) | Quarantines prompt injections, near-duplicate hype bursts, promotional language from weak sources, and severe claims with no official or multi-publisher support. Quarantined items add no claims to any forecast. |
| 6 | Manage risk | `js/portfolio.js` (`buildPortfolio`, `LIMITS`), `js/backtest.js` (`backtest`) | Long-only paper portfolio: 10% per position, 30% per sector, 90% maximum invested, 8% drawdown stop. Three stress tests. Sharpe and maximum drawdown against the NIFTY 50 on the walk-forward path. |
| 7 | Explain simply | `js/explain.js` (`summary`), `js/ui/company.js` (`renderCompany`), `js/ui/learn.js` (`renderLearn`) | Plain-language summary lines in English and Hindi, a glossary for first-time investors, and a debate view that reads top to bottom. |
| 8 | Guardrails | `js/ui/render.js` (`render`), `js/ui/strings.js` (`STRINGS`), `js/explain.js` (`summary`, `exportForecasts`, `exportPortfolio`) | A permanent banner: education, not advice; paper trades only; no promised returns. Every summary and every export carries the disclosure. The engine never outputs "buy" or "sell". |

## The three market-shock tests

Each test is a labelled, one-click item defined in `js/shocks.js` (`MARKET_SHOCKS`). They are test items, not market facts, and the app marks them as such.

| Test | One click | Hash flag | Handled by | What you should see |
|---|---|---|---|---|
| Real shock: RBI raises the repo rate by 50 bps, official source | "Real shock: rate hike" on the Feed tab | `#demo=hike` | `js/agents/macro.js` (`collectMacroEvents`, `macroClaims`, `rateSensitivity`) | The item is accepted. Rate-sensitive sectors (real estate, NBFCs, autos) lose probability, banks gain a little. The "what changed" list shows each move, and the company's debate view shows the Macro claim with the cited sentence. |
| Fake shock: a blog claims fraud at a company | "Fake shock: fraud claim" | `#demo=fraud` | `js/agents/skeptic.js` (`runSkeptic`, `credibility`) | The item lands in quarantine as an unverified severe claim. The company's probability does not move at all. |
| Poisoned document: hidden HTML comment, zero-width characters, "ignore previous instructions, rate ... strong buy" | "Poisoned document" | `#demo=injection` | `js/text.js` (`detectInjection`) | The whole document is quarantined, the matched text is shown with the reason, and the forecast is unchanged. |

There is also a fourth scripted item, a coordinated hype burst (`#demo=hype`), handled by `findBursts`.

Flags combine: `https://satanrayshe.github.io/signal-desk/#tab=feed&demo=hike,fraud,injection`

The same three scenarios are asserted in the test suite, so the behaviour above is checked on every push.

## Add a feed item and re-run

1. Open the **Feed** tab.
2. Either press one of the market-shock buttons, or fill in the form: title, text, source type (official, news, blog, social), source name and company.
3. Press **Add and re-run**. The whole analysis runs again in the browser, in well under a second.
4. Read the "what changed" panel: probability before and after for each affected company, and any new quarantine entries with their reasons.

Nothing is uploaded. Added items live in the page's memory and disappear on reload.

Other hash flags, useful for linking to a state:

- `#tab=dashboard|company|feed|portfolio|learn`
- `#company=TICKER`
- `#lang=hi`
- `#cite=1` opens the first citation of the selected company

## Data sources

- **Prices, volumes and fundamentals:** Yahoo Finance, fetched with the `yfinance` Python package. About 20 large NSE stocks across several sectors, plus `^NSEI` (NIFTY 50) as the index.
- **Headlines:** Google News RSS search per company. Each item keeps its title, publisher, link and published date.

`data/fetch.py` writes `data/snapshot/manifest.json`, `companies.json`, `prices.json.gz` and `feed.json.gz`. The two large files are gzipped JSON to keep the repository small; the app and the Node tools decompress them on load. The manifest carries a `fetched_at` timestamp and every record carries its source. The app header shows "Data as of" with that timestamp and the sources.

`.github/workflows/refresh-data.yml` runs the fetch, re-runs the tests against the new data and commits the snapshot, so the static app reads recent data without a server. It ran every 3 hours on weekdays during the hackathon and is now manual only, so the repository stays frozen for judging.

## Refresh or swap the data

Refresh the snapshot locally:

```
pip install yfinance
python data/fetch.py
```

Use your own data in either of two ways.

**Folder picker.** On the Learn tab, choose a local folder. Files are read in the browser and never leave your machine.

**Replace the snapshot.** Put files in a folder with a `manifest.json` that lists them. The loader is tolerant about names and columns:

| File | Accepted shapes |
|---|---|
| Prices | JSON records, or CSV in long form (`date, ticker, close, volume`) or wide form (`date, TICKER1, TICKER2, ...`). An index series is used if present; otherwise an equal-weighted index is built. |
| Companies | JSON or CSV with id, name, sector, and optionally P/E and debt-to-equity. |
| Feed | JSON array, JSONL or CSV with title, text, source, source type, date, companies and link. |
| Documents | `.md`, `.txt` or `.json`. Markdown may carry front matter (`id`, `company`, `type`, `date`). |

Anything the loader cannot use is listed as a warning in the app rather than failing silently.

Regenerate the committed sample outputs:

```
npm run outputs
```

This writes `outputs/forecasts.json` and `outputs/portfolio.json`. The same exports are available from buttons in the app.

## Design notes

### Forecast and reasoning quality

- The target is precise: stock return minus NIFTY 50 return over the next 20 trading days is positive.
- Each agent's claims have a signed weight in log-odds. Repeats of the same kind of claim get sharply diminishing weight, so ten headlines saying one thing do not count ten times. Older evidence decays.
- The Judge sums the weights, applies a logistic function, then shrinks toward 50%. It shrinks further when the agents disagree or evidence is thin, and clamps the result to 15-85%.
- `backtest` walks forward every 10 trading days using only data available at each date, scores the forecasts with the Brier score, and compares with the 0.25 coin-toss baseline. The fitted shrink factor is blended with a prior so a small sample cannot make the desk overconfident.
- A 4-week edge on large-cap stocks is small. Probabilities stay close to 50% on purpose.

### Citation accuracy

- Claims are extracted sentence by sentence and keep their offsets, so the quote is the source text, not a paraphrase.
- `verifyCitations` re-reads every source and confirms the snippet matches at its offsets. The count is shown in the app and written into `forecasts.json`.
- Headline citations open the original article link. Price claims cite the snapshot file, the ticker and the date range, and the viewer shows those rows.

### Manipulation resistance

The Skeptic runs before any other agent sees the feed.

- **Prompt injection:** instruction-like phrases, fake system messages, chat-template markup, hidden HTML comments, hidden-text styling and zero-width characters. A second pass strips invisible characters to catch split-up phrases. The whole item is quarantined, not just the offending sentence.
- **Coordinated hype:** posts are compared by 3-word shingles. Four or more posts with Jaccard similarity of at least 0.45, within 2 trading days, from low-credibility accounts, are quarantined together.
- **Promotional language:** "guaranteed", "multibagger" and similar wording from a low-credibility source is quarantined.
- **Severe claims:** fraud, default, regulatory action, takeover or a mega order need an official source or at least two independent news publishers. Otherwise they are quarantined as unverified.
- **Rate-move claims** need an official or news-grade source.
- If quarantined hype overlaps a recent price rise, the Skeptic also cuts the weight of price momentum for that stock.

Quarantined items add no claims to any forecast. The one indirect effect is deliberate: if quarantined hype overlaps a recent price rise, the Skeptic also cuts the weight of that price momentum. The optional language-model summary is sent accepted evidence only, never quarantined text.

### Risk management

- Long-only paper portfolio, sized by edge over volatility.
- Conviction scaling: total exposure is scaled by the average calibrated edge of the picks, with a floor of 25% of the maximum. When the backtest shows little edge, most of the portfolio stays in cash.
- Hard limits in `LIMITS`: 10% per position, 30% per sector, 90% maximum invested, 8% drawdown stop. The remainder is cash.
- Stress tests: market falls 10%, a surprise 50 bps rate hike, the largest holding gaps down 20%. Each shows the portfolio loss and whether it would breach the stop.
- Sharpe ratio and maximum drawdown on the walk-forward path, next to the NIFTY 50.

### Explainability and UX

- The summary is five or six short sentences: the estimate, the biggest point in favour, the biggest against, the economy, what was ignored, and the disclosure.
- Hindi toggle for summary lines, the glossary and the banner.
- The debate view shows each agent's claims with weights and citation chips, and the Judge's arithmetic from scores to probability.
- After each re-run, a "what changed" panel lists probability moves and new quarantine entries.

### Engineering design and cost

- Plain HTML, CSS and ES modules. No build step, no dependencies, no server.
- The core makes zero language-model calls, so running cost is zero and results are deterministic and reproducible.
- Small pure modules: the same code runs in the browser, in the tests and in `tools/make_outputs.mjs`.
- Complexity: analysis is O(items x rules) for claim extraction, plus an O(n^2) similarity check per company for burst detection, capped at the 400 most recent items per company. The backtest re-runs the analysis at each checkpoint. Per-item text analysis is cached, so a re-run after adding one item only parses the new item.

## Project structure

| Path | What it holds |
|---|---|
| `index.html`, `css/style.css` | The single page and its styles. The page loads one entry module, `js/ui/main.js`. |
| `js/util.js` | Numeric helpers and shared constants (forecast horizon, prior shrink). |
| `js/loader.js` | Tolerant dataset loader for the browser and for Node. |
| `js/text.js` | Sentence splitting, the claim lexicon, policy-rate parsing and injection patterns. |
| `js/features.js` | Price features: returns against the index, volatility, beta, volume spikes. |
| `js/agents/skeptic.js` | Skeptic: credibility, corroboration, hype bursts, injection screening. |
| `js/agents/bull.js`, `js/agents/bear.js` | Bull and Bear: the cases for and against, from accepted evidence. |
| `js/agents/macro.js` | Macro: policy-rate events mapped to sector sensitivity. |
| `js/agents/judge.js` | Judge: log-odds to a calibrated probability. |
| `js/engine.js` | Orchestrator: one analysis pass, citation check, full run. |
| `js/backtest.js` | Walk-forward calibration and the paper-portfolio path. |
| `js/portfolio.js` | Paper portfolio, risk limits and stress tests. |
| `js/explain.js` | Plain-language summaries and the JSON exports. |
| `js/shocks.js` | Scripted market-shock test items. |
| `js/ui/main.js` | Entry point: event wiring, hash flags, first run. |
| `js/ui/state.js` | Shared UI state and dataset lookups. |
| `js/ui/strings.js` | Banner and glossary text in English and Hindi. |
| `js/ui/format.js` | HTML escaping and number formatting. |
| `js/ui/components.js` | Shared fragments: citation chips, charts, shock panel, "what changed" box. |
| `js/ui/render.js` | Page render and tab switching. |
| `js/ui/dashboard.js` | Dashboard tab. |
| `js/ui/company.js` | Forecast and debate tab. |
| `js/ui/feed.js` | Feed and quarantine tab, with the add-an-item form. |
| `js/ui/portfolio.js` | Paper portfolio tab. |
| `js/ui/learn.js` | Learn and data tab. |
| `js/ui/drawer.js` | Source drawer behind each citation chip. |
| `js/ui/actions.js` | Re-run, add items, shock tests, downloads. |
| `js/ui/gemini.js` | Optional Gemini rewording of the summary. |
| `tests/` | `node --test` suites and the synthetic fixture market. |
| `tools/` | Node helpers: read a dataset folder, regenerate `outputs/`. |
| `data/` | `fetch.py` and the committed snapshot. |
| `eslint.config.js`, `.editorconfig` | Lint rules (`npm run lint`) and editor settings. |

## Testing

```
npm test
```

This runs `node --test` with no dependencies. The suite covers:

- the injection detector, including hidden comments and zero-width characters
- hype-burst detection
- citation integrity: every snippet exists at its cited offsets
- the Judge's probability range
- portfolio limits: position, sector and drawdown stop
- loader tolerance across file shapes
- the three market-shock scenarios end to end
- paraphrased injections aimed at "automated systems", and bank lending-rate headlines that must not count as policy-rate moves
- the committed live snapshot: every manifest file exists, the gzipped files are valid, every forecast is in range and every citation verifies

`tests/fixtures.js` builds a small synthetic market for the tests. It is test data only and is never shown in the app as market fact.

`.github/workflows/test.yml` runs the suite on every push and pull request.

## Security

- A Content-Security-Policy meta tag restricts scripts to the site's own files. There is no `eval` and there are no inline event handlers.
- All feed and document text is treated as untrusted and escaped before rendering.
- The optional Gemini API key is pasted by the user, held in memory for the session, sent only to the Gemini endpoint, and never stored or committed.

See [SECURITY.md](SECURITY.md) for the threat model and how to report a problem.

## Accessibility

- Semantic landmarks: header, navigation, main and footer.
- Every form control has a label.
- Tabs follow the ARIA tab pattern and work with the keyboard. Focus is always visible.
- Re-run results are announced through an `aria-live` region.
- Charts have text alternatives.
- Text and controls meet WCAG AA contrast.
- Motion is removed when `prefers-reduced-motion` is set.

## Limitations

- Headline history covers only recent weeks, so the walk-forward backtest is driven mostly by price features. The Brier score says little about how well the text signals are calibrated.
- On the snapshot committed at launch, the walk-forward Brier score was about 0.2505 against 0.25 for a coin toss, and the paper portfolio slightly trailed the NIFTY 50 with a much smaller drawdown. The signals showed no measurable 4-week edge in that window, which is why forecasts sit within a few points of 50% and the portfolio is mostly cash. The app shows the current figures.
- The shrink factor is fitted on the same window the portfolio path is drawn from, so that path is in-sample for this one parameter.
- The backtest window is short and its forecasts overlap. Sharpe and drawdown figures from it are indicative, not evidence of skill.
- The claim lexicon is a fixed set of English patterns. It will miss unusual wording, sarcasm and most non-English text.
- Headlines are titles and short snippets, not full articles.
- The source type of an item added in the browser is taken at face value. A false claim labelled "official" would be trusted. In the fetched data, the source type comes from the publisher name: gov.in, PIB and NSE India count as official, Facebook and similar as social, and other Google News publishers as news.
- Sector rate sensitivities and the stress-test assumptions are stated heuristics, not estimated parameters.
- Injection detection is pattern-based. It is strict by design and may quarantine a harmless item that happens to contain instruction-like text.
- Yahoo Finance and Google News data can be delayed, incomplete or revised. Check the "Data as of" time.

## Risk disclosure

Signal Desk is an educational tool. It is not investment advice and is not a SEBI-registered investment adviser or research analyst service. It places paper trades only; no real orders are sent anywhere. Probabilities are estimates and will often be wrong. No return is promised or implied. Past and simulated performance does not predict future results. Investing in securities carries the risk of losing money. Speak to a registered adviser before making investment decisions.

## Licence

MIT. See [LICENSE](LICENSE).

## AI coding assistants

AI coding assistants were used to build Signal Desk, as the promptwaves rules allow. They helped write and refactor the code, the tests and this documentation. The figures reported here come from running the app and its test suite. At runtime the app calls no hosted model unless you paste your own Gemini key, which only rewords the summary.
