# P0 web Batch 3 — PR #39 continuation

## Delivered
- Local raw IEX minute backfill: opt-in MARKET_BACKFILL_ENABLED=1, at most 239 preceding minutes per attempt, four concurrent recovery jobs, one-minute symbol cooldown. The first completed live bar after startup/reconnect/gap triggers recovery. Only a contiguous suffix is used, live/revised observations take precedence, stale generation responses are discarded. No filled synthetic gaps or historical signal delivery; descriptive evaluation is suppressed while recovering.
- Signal/revision history: bounded (500 records) local history; optional atomic file persistence requires MARKET_SIGNAL_HISTORY_ENABLED=1, loopback and MARKET_CAPTURE_RIGHTS_CONFIRMED=true. History records signal transitions and recent provider bar revisions independently of capture. It does not restore trading state, replay revised market data or deliver external notifications. Operations UI shows recovery and history.
- Provider diagnostics: distinguish authorization/access failures, rate limits, timeout, invalid JSON, unsupported content type, network and upstream HTTP failures. Fix commodity GDELT date normalization (ISO instant previously supplied instead of calendar date). Global Radar displays explicitly requested classified current commodity media separately from point-in-time captured events. Media is not verified causal evidence.
- Predictive acceptance report: existing chronological expanding-window 1–5 candle folds now include provenance, observed/scored coverage, ordering check and comparable Brier loss/relative skill against unconditional model. Deliberately NOT_PRODUCTION_QUALIFIED; no new independently held-out real-market sample was obtained.
- Company Explorer search (registered issuer + directory results when available) and optional completed intraday IEX chart for the existing pilot symbols. Unregistered results link to explicit workstation registration; no automatic registration.
- Universal Screener supports registered non-pilot issuers, up to ten per run, with the same rule engine and saved-screen store. Existing definitions reopen unchanged, no destructive migration. Existing scheduled monitors still use pilot universe; no private-account screen synchronization.
- Holdings calculator: manually supplied shares and current unit cost basis, latest completed IEX daily close, market value, allocation, unrealized P/L and direct allocation handoff to the existing portfolio risk model. Missing or mismatched sessions withhold aggregate valuations. No stored user holdings, cash flows, realized P/L, tax lots, dividends or time-weighted performance; no broker integration.
- Explicit 38-path local v1 contract inventory, including company search/intraday, probes, alerts/history, events, commodity/climate/crisis evidence, agent/validation catalogs, quant/backtest/replay and portfolio valuations/risk. Existing endpoint behavior and guards remain; not a public multi-tenant gateway or full schema parity. Private research/evidence routes not exposed through broad aliases.

## Verification
- Local HTTP smoke: contracts 38 routes, alerts memory-only empty (200), issuer search local results (200); Alpaca authorization, AAPL intraday/predictive and holdings pricing returned 503 missing credentials. GDELT explicit probe failed UPSTREAM_HTTP_ERROR (7637 ms); fixed valid-response adapter tested with fixtures. No entitled live market sample, no live data recovery acceptance or statistical efficacy established.
- Final TradeScope regression expected 862 tests (830 pass, 32 environment-dependent skips, zero failures); static build passed. Next.js lint, 3 tests, production build passed; npm production dependency audit zero known vulnerabilities. No native/DB acceptance claim.
- No iOS, no deployment or merge. Keep PR draft.

## Remaining approved work / production gates
1. Configure provider credentials in hosting/workstation secrets; verify feed authorization and real-time recovery under real market conditions, GDELT connectivity from deployment; SEC official directory. Persistent bar archive/replay parity and durable push/email delivery, session-aware recovery and multi-process persistence still missing.
2. Independent licensed real-market holdout across regimes and symbols, uncertainty and cost-adjusted research; model remains exploratory.
3. Broader intraday issuer coverage, full-screen account migration, batch screening larger universes, monitor support.
4. Actual AI Research Desk/Anti-Agent orchestration and review; Investigation & Evidence Center private workflow consolidation; no new private access paths.
5. Climate/commodity industry/issuer exposure traceability and causal evidence; historical atlas prospective/early-warning validation; cross-source canonical event record and media archive.
6. Quant Lab/MarketLab integrated execution studies with reproducible order-book research and entitled replay; catalog aliases only in this batch.
7. Persistent positions, transaction ledger, time-weighted performance and account-based portfolio permissions.
8. Full API parity/versioned schemas, authentication, hosting, mobile browser acceptance, CI and database/native integration.
