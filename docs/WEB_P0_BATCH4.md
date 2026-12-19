# TradeScope web P0 Batch 4 — local evidence and accounting workflows
Continues PR #39, no iOS or production deployment.

## Delivered
- The existing six-stage Agent Desk (including independent evidence-only challenger) can now create an investigation from an integrity-checked saved run. The chosen registered issuer remains unverified; source links, unresolved claims, run digest and cutoff are saved together. Duplicate run/issuer requests reuse the case.
- Global Event Intelligence adds a common as-of radar for stored official events, corporate leads, mechanism observations and numerical climate captures. Per-source result limits, unavailable archives and out-of-cutoff records are explicit. Separate source identity is retained; no corroboration inferred.
- Exposure summary reads the existing seven-adapter dynamic exposure graph; validation summary reads the existing prospective review registry. No collection or model execution is triggered by either. The existing historical Atlas and quantitative experiment workflows are linked, not rewritten.
- Local portfolio journal supports deposit/withdrawal, whole-share buys/sells, fees, FIFO cost basis, realized P/L, cash and open positions. Atomic local-file commits, revision checks, idempotent transaction identifiers and digest chain; a local single-process workstation only. No broker connection. Existing allocation/risk calculator accepts ledger-derived positions. History requests raw IEX daily closes for up to 10 issuers/367 dated days; no forward filling. Missing marks withhold NAV. Economic P/L = NAV less net cash contributions; not time-weighted return.
- Quant Lab links strategy, MBO replay, existing adversarial scenario review and portfolio research. Existing hypothetical synthetic execution is not entitled tick-by-tick market replay.

## Local versioned contracts
- GET/POST /api/v1/local/portfolio/journal
- GET /api/v1/local/portfolio/history?start=YYYY-MM-DD&end=YYYY-MM-DD
- POST /api/v1/local/research/investigation
- GET /api/v1/local/intelligence/radar?asOf=UTC
- GET /api/v1/local/intelligence/exposure?asOf=UTC&themeId=ID
- GET /api/v1/local/intelligence/validation (current registry, not a historical view)
All restricted to loopback host/socket and same-origin. Writes require JSON and X-TradeScope-Local-Workflow: 1. Static builds do not provide mutable local services.

## Acceptance and gates
- Automated tests: journal restart, FIFO, oversell, funding, stale revision, idempotency, file tampering, missing raw marks; local network boundary; as-of source availability and future filtering; durable unverified case dedupe.
- Local HTTP smoke: empty journal, radar, graph and registry responded HTTP 200. Empty local archives are not proof of market coverage or validated outcomes.
- Actual provider checks: Alpaca authorization and predictive endpoint returned 503 (missing credentials). GDELT actual probe returned FAILED / UPSTREAM_HTTP_ERROR. Neither integration is accepted. No real-market candle metrics established.
- Configure only local ignored .env or deployment-managed secrets for APCA_API_KEY_ID, APCA_API_SECRET_KEY, SEC_USER_AGENT, FRED_API_KEY and any entitled EIA/USDA/EODHD keys required by research. Do not commit credentials. Start local workstation, open Source Control, run explicit probes, record freshness/entitlements. Test actual streaming during market hours, recovery and corrected completed bars. Run predictive chronological acceptance only with complete entitled data.
- Remaining production gates: authenticated durable database with per-user authorization, concurrency, backup and recovery; corporate actions/dividends, fractional positions and audited performance/risk; live validated exposure and independently labeled early-warning outcomes; real market predictive acceptance and licensed order book capture; complete unified hosted experience and CI/hosting review. This batch does not close these gates.
