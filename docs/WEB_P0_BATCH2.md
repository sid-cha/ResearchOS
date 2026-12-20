# Web P0 Batch 2 — continuation of PR #39

## Delivered in this increment
- Company Explorer: one native Next.js page and a bounded local `GET /api/v1/company/explorer?symbol=AAPL&range=1Y` aggregation of existing completed IEX daily series, SEC annual facts, SEC filings and Alpaca company news. Per-section readiness and provenance; missing values remain missing. Requires RESEARCHOS_TRADESCOPE_ORIGIN pointing to the running workstation; not a public production gateway.
- Universal Screener: retire the parallel Market Hub annual-screener UI in favor of the existing research rule engine and existing saved-screen CRUD with revisions; callers use versioned aliases. Existing direct API remains compatible. Broader universe/preset and private-account migration remains pending.
- Local live indicators: EMA12/26, trailing 14-change RSI, MACD/signal/histogram, standard-score latest return versus prior 20 returns and relative volume flags. Samples must be contiguous, completed and fresh. Descriptive signals, not trading recommendations. EMA seeded by SMA and based on bounded in-memory history.
- Updated bars: optionally set MARKET_UPDATED_BARS_ENABLED=1 on the workstation; confirms subscription, validates source payload and emits a separate revision event. Existing recent bars are replaced, repeated identical revisions ignored; unknown/stale revisions do not invent continuity. Corrections are not persisted/replayed and backfill is not implemented. Live entitlement remains untested here.
- Predictive baseline: existing expanding-window, embargoed chronological folds for horizons 1–5 remain; rejects duplicated/reversed timestamps before training. Fixture validation is not real-market out-of-sample efficacy.
- Allowlisted v1 aliases: research catalog/screens/screen/predictive, event list/status, climate catalog, commodity catalog/company exposure, Quant Lab catalog, portfolio risk. Existing endpoint semantics and access controls retained. Not full API-schema migration or cross-domain workflow consolidation.
- Next.js 16.5.3, React 19.3.1, async route/query/header APIs, flat ESLint config and corrected root links. Production dependency audit reported zero vulnerabilities at test time; no hosted security certification.

## Remaining release gates / Batch 2 carryover
1. Real provider configuration and entitled authorization/freshness probes, including GDELT diagnosis; production reconnect/backfill and persistent correction/replay parity, durable alerts and session-aware evaluation.
2. Company intraday/interactive charting, broader issuer search, complete workspace parity; universal screener saved-user migration and larger tested universe.
3. Independently held-out 1–5 candle model evaluation on properly licensed real datasets with transaction-cost and uncertainty analysis.
4. Unified actual Global Radar feed, classification and GDELT health; traceable climate observation-to-industry/issuer mapping with evidence validation.
5. AI Research Desk orchestration and adversarial evidence review; Quant Lab/MarketLab integrated backtesting and replay; portfolio holdings persistence, allocation/performance/risk; investigation/case/evidence unified workflow.
6. Remaining versioned API schema parity, authentication and hosting acceptance; device-specific responsiveness and browser smoke tests; native/DB integration gates.
7. iOS deferred.

## Test results
TradeScope: 853 tests, 821 passed, 32 environment-dependent skips, zero failures; static build passed. Next.js: 3 tests passed, lint passed, production build passed. No licensed live feed validated.
