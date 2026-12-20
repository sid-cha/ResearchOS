# Web unified live foundation — P0 development batch 1

Base: main at 0f2950e5b81445adccc8e95501bdf358960da6f0. Tracking: KAN-186, KAN-95, KAN-98, KAN-101, KAN-124, KAN-163, KAN-172.

## Delivered

- Five workspace categories in the existing browser shell and Next.js entry page: Markets, Company Explorer, Intelligence, Research, Operations. Existing bookmarked routes, ticker/event context and the full tool directory remain available. Related tools appear under their consolidated entry; the underlying implementations remain distinct where they have different contracts.
- Next.js workspace cards provide native links or configured TradeScope workstation links. No fake data or unconfigured external redirects. The system font removes a build-time external font fetch.
- Data Operations Center exposes provider response latency, observed-date age, and explicitly started process-local IEX completed-bar evaluation.
- The evaluator consumes normalized live IEX minute bars only. It maintains a bounded contiguous window per subscribed symbol, resets after transport gaps, rejects duplicates, late/future/uncompleted observations, and withholds stale figures. SMA20, volume ratio against the preceding 20 observed bars and candle geometry are descriptive, not trading predictions. No data retention or additional market-data entitlement is implied.
- Versioned local read-only endpoints: GET /api/v1/market/feed, GET /api/v1/market/evaluations, GET /api/v1/data/providers. No arbitrary upstream paths, query parameters, write methods or keys exposed. These are a first application contract, not an authenticated hosted gateway.

## Acceptance evidence

- Existing no-key server started and all three versioned endpoints returned HTTP 200. Ten default symbols showed WAITING, not synthetic live values.
- Local explicit upstream probes: Federal Register SUCCESS (2791 ms), UN Comtrade SUCCESS (3611 ms), GDELT FAILED (UPSTREAM_OR_SCHEMA_ERROR, 6388 ms). These observations are one environment's bounded checks, not licenses, SLAs or trading readiness.
- Alpaca, SEC, FRED, EIA, USDA were NOT_CONFIGURED in the execution environment. Other unimplemented diagnostics remain labeled as such; provider adapters may exist separately.
- Duplicate KAN-4–41 already carried superseded-by labels matching KAN-89–126. Closed administrative duplicates only; canonical engineering statuses remain intact.
- Full TradeScope regression and Next.js build/test results recorded in pull request. Native engine and PostgreSQL-dependent skips are not passed validation.

## Remaining approved scope

The navigation grouping is not a complete migration or merger of business implementations. Next increments:
1. Canonical company data contract and combined company dashboard; equivalent screener condition semantics and saved-screen migration.
2. Entitled live IEX/SIP authorization, gap policy, completed-bar corrections/backfill, durable evaluation and alert delivery. GDELT diagnostics and remaining source probes.
3. Cross-source intelligence, historical case benchmark and climate-to-issuer evidence validation; unify agent/evidence views with source provenance and actual workflow parity.
4. Historical separately held-out next-1–5-candle scientific acceptance; no claim of prediction accuracy from live fixture tests.
5. MarketLab/Quant Lab and portfolio analytics data/UX consolidation, portfolio persistence; authenticated production deployment and permissions.

No iOS changes. Existing Next.js package version is reported vulnerable by npm; a separately tested dependency update is needed before hosted release.
