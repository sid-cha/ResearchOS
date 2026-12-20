# TradeScope web P0 Batch 5 — release boundary and acceptance
PR #39, web only. No production deployment or iOS changes.

## Implemented
- Both navigation shells now present seven primary workspaces: Markets (including Company Explorer), Intelligence, AI Research, Investigations, Quant Lab, Portfolio and Data Operations. Existing URLs remain available. Portfolio opens its journal/valuation workspace.
- Explicit opt-in local market capture now records normalized updated-bar messages as hash-linked `bar_revision` records, separate from original observation replay. GET `/api/market-capture/corrections?id=...&offset=0&limit=100` returns a bounded audit. Capture limits apply across observations, corrections and interruptions. No provider retention rights are inferred.
- GDELT commodity requests use a bounded one-week window, coalesce simultaneous requests and retry once on explicit transient upstream 5xx (not rate-limit or auth errors). Federal Register is an independent official regulatory source, never mislabeled as news or corroboration.
- Provider diagnostics reject obvious example credential strings. `scripts/live-acceptance.mjs` explicitly checks Alpaca, GDELT, Federal Register, AAPL/SPY 1Min/5Min chronological validation summaries and current connector status against a loopback server. It outputs no keys and exits nonzero on unavailable sources/data. It cannot certify predictive skill.
- Auth hardening: reject bearer tokens mapped to multiple identity subjects across the existing signed-identity resource mappings. Externally bound Node backend serves only existing authenticated /api/private-research/* and minimal health. Legacy local APIs require loopback socket, host and same-origin; never proxy the workstation's local APIs publicly. A hosted Next app must use separately configured permitted APIs; this change intentionally does not make all local routes remotely available.
- Existing scoped PostgreSQL stores remain the persistence foundation for saved studies and investigations. Added operator backup script (libpq environment, private mode-700 directory outside checkout, custom-format archive, pg_restore inventory and SHA-256 checksum). This is not scheduling, encryption, disaster recovery or a new managed database.
- Added Playwright browser smoke script and GitHub Actions browser job for desktop/tablet/mobile navigation, local ledger access and unauthenticated hosted investigation behavior.

## Verified in this environment (2026-12-19)
- TradeScope: 870 tests, 838 passed, 32 skipped, zero failed; static build passed.
- Next web: 3 test suites/tests passed; TypeScript, lint, production build passed.
- Production npm audit: zero reported vulnerabilities for both apps. This is not a complete security audit.
- External-bind HTTP smoke: health 200, legacy cases/journal/stream 403, private investigations 404 with policy not configured. No user data was exposed.
- Real probe: Federal Register SUCCESS, 15 records; GDELT FAILED/TIMEOUT; Alpaca HTTP 503 (credentials absent). All four AAPL/SPY 1Min/5Min requests HTTP 503. Feed endpoint 200, connector idle. No trade/quote freshness, live reconnect, corrected-bar feed or model acceptance established.
- Local browser execution blocked: Chromium launcher present but browser binary missing. CI browser job added, results pending. No visual or responsive acceptance claim.
- Vercel project searches for ResearchOS and TradeScope returned no accessible matching projects. No staging deployment created. No database credentials / pg_dump available, so real backup/restore not executed.

## Operator acceptance checklist (prior to hosted beta)
1. Configure server-only Alpaca credentials, SEC contact, optional FRED/other provider credentials in ignored local .env or managed secrets. Confirm provider entitlements, outbound networking and retention rights. Do not commit keys.
2. Run local backend; `TRADESCOPE_ACCEPTANCE_ORIGIN=http://127.0.0.1:8000 node scripts/live-acceptance.mjs`. Check source timestamps and actual trading-session quotes, subscriptions, reconnect and bounded backfill. With rights confirmed, explicitly enable capture/updated bars and verify correction audit. Independently validate model holdout, costs, sample coverage and drift.
3. Configure a dedicated HTTPS identity provider, JWKS, issuer/audience, subject-specific resource tokens and backend policy, SELECT-only read roles and authorized write roles. Verify two real accounts cannot read each other's records; rotate tokens and check revocation, login/logout/session UX. No blanket access to local routes.
4. Provision dedicated PostgreSQL with encrypted backup retention and restricted credentials; run existing schema/transfer workflows. With libpq environment and pg_dump/pg_restore installed, `bash scripts/backup-postgres.sh /absolute/private/backups`. Verify checksum and restore into isolated disposable DB, compare counts/digests and record RPO/RTO. No real hosted ledger migration yet.
5. Confirm access to intended Vercel project, enable protected preview, configure Next app + authenticated backend and licensed public data gateway. Run full browser CI and authenticated two-account tests; review security, hosting and data licenses. No public production release until passed.
