# TradeScope feature inventory and acceptance plan

This inventory covers the capabilities in the PR #21 branch and the ResearchOS
pilots it builds on. A passing automated fixture establishes code behavior.
Authenticated data, data rights, and scientific claims each require their own acceptance.

## Features available in the branch

| Area | Built | Where to find it |
|---|---|---|
| Market dashboard | ETF pulse and sector cards, session-aligned breadth and mover lists, symbol search, stock dashboards, relative comparisons, SEC financials, watchlists, screener, thematic returns and FRED charts | Markets → Market Data |
| Market Monitor | Synthetic replay, traded-event blotter, authenticated IEX streaming with snapshot fallback, historical IEX/SIP trade samples, feed health and local capture/replay | Markets → Surveillance |
| Historical charts | Split-adjusted daily candles and completed intraday IEX candles, volume, SMA20/SMA50 and gap/coverage treatment | Market Monitor → Historical Trades or Live IEX → Candle interval |
| Predictive research | T+1–T+5 candle-pattern frequencies with Wilson intervals, sample abstention, matched walk-forward benchmarks, market context, volatility regimes, probability reliability and experimental volatility-scaled bands | Market Monitor → 1-minute or 5-minute candles |
| QuantCore | C++ CLI and indicators, Node adapter with JS fallback, parity CI and loopback performance benchmark | `engines/quant-core` and `benchmarks/quant-core-v0.1.md` |
| Historical archive | Raw IEX/SIP export, checksummed JSON/Parquet, exchange sessions, Alpaca action ingestion or timestamped CSV, cost-aware local replay | Research CLI commands in the [TradeScope README](../README.md) |
| Offline models | Chronological logistic models and temperature calibration, held-out scores, quote/imbalance and trade-flow features, spread-aware labels, imported options and futures summaries | `apps/ml/market_research.py train` |
| Portfolio risk | Historical VaR and expected shortfall with seeded joint-day bootstrap, dated IEX closes aligned to XNYS sessions and downloadable report | Markets → Market Data → Watchlists → Portfolio risk, or `apps/ml/market_research.py risk`. See the [quant finance PRD](../../../docs/TRADESCOPE_QUANT_FINANCE_PRD.md). |
| Company research | Dated technical and SEC metrics, filings, issuer discovery, signal evaluation, saved screens and local monitoring | Company Research, Markets → Signals & Screens |
| Events and macro | Global event discovery, historical analogues, crisis and climate pilots, FRED/ALFRED, commodity and economic transmission research | Global Events and Research Operations |
| Exposure and evidence | Geographic exposure, facility and relationship review, entity graph, hazard footprints, evidence ledger, investigations and exports | Company Research, Global Events, Research Operations |
| Research agents | Research Agent Desk, saved runs, evidence validation, prospective review, challenges and dataset exports | Research Agents |
| Provider operations | Source control, opt-in monitoring, review inbox and audit routes | Research Operations |

Direct options/futures provider connectors, production-hosted multi-user
operation and demonstrated live forecast performance remain open.

## Setup and historical-data checks

From the checkout root on Windows:

```powershell
cd .\apps\tradescope
npm start
```

Open Dashboard at `http://127.0.0.1:8000/market-hub.html#overview` and Monitor
at `http://127.0.0.1:8000/#monitor`. With no Alpaca credentials, Demo Replay
works and sourced historical views show an unavailable state. To enable provider
data, set `APCA_API_KEY_ID` and `APCA_API_SECRET_KEY` in the app's `.env` and
restart. A hosted instance needs the same variables in the environment of its
running backend. A static-only deployment serves the frontend and needs a data
backend for these routes.

`/api/health` should return `ready: true`. `configured: true` indicates that both
values are set. It does not establish provider authentication or SIP access.
Use **IEX** and a known trading weekday first. History selects a **U.S. Eastern
calendar date**, including eligible trades outside regular hours if the feed
returns them. The previous-weekday default skips weekends. Check exchange
holidays separately. A successful empty response means no usable trades were
returned for that symbol, date and feed.

## Manual acceptance matrix

| Test | Action | Expected result |
|---|---|---|
| Navigation | Open Dashboard, switch through Stock Dashboard, Compare, Financials, Watchlists, Screener and ETF Themes. Open Market Monitor and a Research Agents or Global Events tool from the sidebar. Refresh a deep link. | Same frame, consistent selected states and keyboard focus, correct panel after refresh. At phone width, navigation scrolls independently of the page. |
| Dashboard offline | Start without Alpaca keys and refresh market proxies. | Pulse and sector tiles show dashes. Breadth and movers show no available sample. Provider configuration message is visible. |
| Dashboard sourced | Configure Alpaca IEX, refresh, open a stock and compare it with SPY. | Completed-session prices carry dates. Breadth and movers use only proxies from the same observed session. Missing prices stay blank. |
| Demo and mode isolation | Run and pause Demo Replay, then switch to History or Live. | Demo is labeled synthetic. Source modes clear old rows and synthetic trades never appear as historical trades. |
| Historical trade success | In Monitor select AAPL, IEX, and a known completed weekday, then **Load Real Trades**. | Trade rows show the selected ticker and date, an IEX source label and a count. A capped result says only the newest 1,000 are shown. |
| Historical negative cases | Try a weekend, a future date, missing keys, and SIP with an account that lacks SIP. | Empty history has a distinct message. Future dates are rejected. Missing credentials and SIP entitlement failures show actionable errors with no price data presented as successful. |
| Candles and predictive panel | Select 1 minute or 5 minutes in Monitor. Also try 15 minutes and 1 day. | Completed candles show OHLCV and source. The predictive panel appears for 1m/5m, reports sample counts, and withholds sparse estimates. Other supported intervals show candles with no predictive panel. |
| Portfolio risk | Open Watchlists → Portfolio risk with a supported weighted allocation and prior cutoff. Repeat with invalid weights or an instrument with thin common history. | Historical and bootstrap VaR/ES, used dates, coverage and report download. Wrong weights fail validation and insufficient history withholds estimates. |
| Native fallback | Run QuantCore parity once with a compiled CLI and once without. Query the same predictive sample. | Native and JS agree on tested counts. The API reports the active engine and keeps working without the binary. |
| Archive and corporate actions | Prepare a known early-close session with a split fixture. Pack, unpack and replay with two time cutoffs and with costs. | Matching checksums, session boundaries respected, reset at effective action, outputs exclude bars completed after cutoff, and fixed assumed costs reduce eligible strategy returns. |
| Offline model | Train on a sufficient archive, then repeat with timestamped quote/trade and derivatives summaries. Try insufficient data. | Held-out results list Brier/log loss by model and horizon, provenance and coverage. Late records do not enter decisions. Sparse folds abstain. |
| Evidence and persistence | Open a company filing, build a case, add a source link, reload, and export. Load independent event and FRED sources. | Dated evidence and original/source links remain inspectable after reload. Unavailable providers fail independently. |
| Scheduling and agents | Create a disabled monitor, enable it with one source, inspect the run/inbox. Run a supported agent workflow and open its evidence review. | Run status and provenance are visible. Disabled monitors stay idle, and agent evidence gaps remain visible in the review. |

## Hurricane Ian case acceptance

Open **Events & Climate → Case Library → Hurricane Ian**. The case reads the
NHC advisory archive by default and identifies the saved source index when
NOAA cannot be reached. Advisory issuance timestamps are UTC and the display
labels the later archive retrieval time separately. The full saved index
contains 97 public advisories and cyclone updates.

1. Apply `2022-09-28T19:10:00Z`. The landfall bulletin should appear.
   Progressive and Allstate loss figures and the retrospective NHC report
   should be unavailable at this cutoff.
2. Apply `2022-10-13T12:54:46Z`. Progressive's September catastrophe-loss
   disclosure should appear. Use **Show all evidence** to review both SEC
   exhibits and the separate EDGAR acceptance records. The issuer figures
   have different accounting bases.
3. Open **Market reaction** from the landfall bulletin. It should select KIE
   versus SPY at the bulletin timestamp. Each issuer filing has its own
   anchor with KIE as the sector benchmark. Use a configured Alpaca provider
   for sourced prices.
4. Use **Stress-test this event on a watchlist**. Select a saved allocation and
   confirm the selected event and first eligible session are consistent with
   the market study. Missing required closes should produce an unavailable
   outcome for that window.

## Case Library, saved studies and provider coverage

| Where to test | Action | Expected result |
|---|---|---|
| Events & Climate → Case Library | Search for `potash`. Open the Belarus case and apply `2023-03-07T18:03:41Z`. | The issuer disclosure appears. The later World Bank price vintage stays hidden until its release is eligible. |
| Market → Quant Lab → Event Study | Open the potash market reaction and run it with configured historical prices. | The event uses IPI and XLB. With sufficient earlier history, the result shows a separate held-out control count and empirical rank per horizon. |
| Quant Lab → Strategy replay or Stress | Name and run a study on the local backend. Reload, expand **Saved runs**, reopen the result and compare it to a second run. | The persisted result includes its inputs, method and input hash. Comparison shows the two returns and their basis. |
| Quant Lab → Stress | Run a historical event in EUR or GBP with corporate-action-adjusted returns and configured Alpaca and FRED keys. | The result reports the adjustment and FX series. A missing reference-date or final-date FX observation withholds the result. |
| Historical data coverage | Query SPY for `2008-10-10`, then for a recent completed session. | Each provider reports its own coverage. With EODHD configured, the older probe can return SPY observations even if IEX and FRED do not cover the requested date. |
| Official release archive | Load the CPI release dated `2024-11-13`. Open **Study market reaction**. | The archive shows 0.2% month over month and `2024-11-13T13:30:00Z`. Consensus is shown only if captured before publication. The study opens at that release timestamp. |
| Options and futures | Enable the licensed adapters in `.env`. Use an active OPRA expiry and an active CME ES contract for a recent completed date. | Each table identifies its provider. Options label a partial chain and show skew only when quotes meet the criteria. Futures show settlement and open interest by reference date and cash basis where FRED has a same-date close. |

## Repeatable checks

- From `apps/tradescope`, run `npm test` and `npm run build:static`.
- From the repository root, install `apps/ml/requirements-market-research.txt`
  in a Python virtual environment and run
  `python -m unittest discover -s apps/ml -p test_market_research.py`.
- Record the commit, browser width, provider and feed, selected Eastern date,
  and actual result for each manual acceptance run. Keep credentials out of logs.
