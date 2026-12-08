# ResearchOS integration strategy

Decision prepared November 12, 2026 (America/New_York). Baseline audited: TradeScope v0.9 at `7dd781e1a69a99ed6c283dfa796a141d4d5bf5a2`; v0.10 discovery, corporate intelligence and event-archive work is in progress on `feature/tradescope-discovery-corporate-archive`. This document is an implementation decision and migration plan. Proposed milestones below are not claims that those integrations have shipped.

**Decision: share identities and evidence contracts now, move durable workflows into the ResearchOS API next, and consolidate the frontend after API and storage parity.** TradeScope should become the market-intelligence workspace of ResearchOS. Preserve its working local Node workflow throughout that migration. Rewriting every screen before the data boundary is stable would delay useful research and duplicate calculation logic.

## Current system: one repository, several applications

The monorepo already contains the pieces of ResearchOS, but they do not yet operate as one application.

```mermaid
flowchart LR
    Analyst[Analyst browser] --> TS[TradeScope Node app :8000]
    TS --> Providers[Alpaca / SEC / USGS / NASA / GDELT]
    TS --> Local[Private local JSON workflow stores]
    TS -. explicit authenticated metric sync .-> ResearchAPI[Java research API :8080]
    ResearchAPI --> V2[Postgres research instrument / metric tables]
    Web[ResearchOS Next app :3000] --> Legacy[Java legacy company / statement / metric API]
    Legacy --> V1[Postgres legacy research tables]
    Legacy -. document processing .-> ML[Optional Python prototype :8001]
```

| Component | Implemented and inspected | Integration gap |
|---|---|---|
| TradeScope, `apps/tradescope` | Local source adapters, market streaming, company metrics, screens, alerts, investigations, local monitoring, Atlas and an optional Java snapshot bridge | Most workflow state is local JSON. The browser calls the Node API. It is not a Next.js route or a multi-user service. |
| ResearchOS Java, `apps/api` | Spring Boot, JPA, Flyway, legacy company/statement/scenario services, plus versioned research snapshot endpoints | The new bridge is narrower than shared application state. It does not migrate cases, screens, alerts or monitoring jobs. Bridge-token authentication is not user authentication. |
| ResearchOS Next, `apps/web` | A landing shell and company page consuming legacy company, statement and metric endpoints | No TradeScope workspace is connected. The client contract lacks units, availability, source/version and fiscal provenance. |
| Python, `apps/ml` | Prototype endpoints for document processing, natural-language criteria and similarity | Embeddings are random, natural-language criteria are fixed, and similarity returns hardcoded examples. These paths cannot establish measured research or predictive accuracy. |
| PostgreSQL / pgvector | Legacy tables and separate source-aware metric snapshot tables | The two schemas have distinct semantics. Existing tables are not an immutable event-revision archive or a complete security master. |
| Redis | A local service is declared in Compose | A running Redis container does not establish a durable job queue, scheduler or notification worker. |

Code evidence: [Node server](../apps/tradescope/server.mjs), [research API](../apps/tradescope/lib/research-api.mjs), [Java bridge](../apps/api/src/main/java/com/researchos/api/research/ResearchController.java), [Flyway V1](../apps/api/src/main/resources/db/migration/V1__init_schema.sql), [Flyway V2](../apps/api/src/main/resources/db/migration/V2__research_observation_contract.sql), [Next API client](../apps/web/services/api.ts), [Next company page](../apps/web/app/company/[ticker]/page.tsx), [Python prototype](../apps/ml/main.py), [Compose](../docker-compose.yml).

## Integrate now: this v0.10 increment

The current increment should establish common meanings and demonstrable cross-service compatibility while retaining local operation.

1. **One instrument-registration contract.** Search results are candidates until resolved against a permitted source. Registered instruments carry the source, verification time, exchange/type when actually supplied and a sourced issuer identifier such as SEC CIK when available. Store the provider's instrument identifier separately when supported. Broader research registration must work with company research, watchlists and the optional Java bridge, not just a new dropdown.
2. **One dated observation contract.** Keep the existing 65-definition metric contract, typed scalar/null values, units, source, method, input periods and availability times. The Java receiver and Node adapter must agree on registered non-pilot instruments before claiming broader synchronized coverage.
3. **One normalized event/evidence contract.** Corporate classifications and event revisions should carry source identifiers, original links, cited document sections/passages, classifier version and distinct occurrence, publication and observation times. A generic 8-K title does not establish an earnings event, guidance change or price cause.
4. **Archive observed revisions from this point forward.** The new archive preserves backend observation time and immutable normalized content versions. An old USGS event first retrieved today is a retrospective import. It cannot appear in a replay before this system captured it.
5. **Make local service addresses explicit.** Reserve Node `:8000`, optional Python `:8001`, Java `:8080`, Next `:3000`. This branch makes the legacy Java document origin configurable through `researchos.ml.origin` / `RESEARCHOS_ML_ORIGIN`, defaulting to `http://127.0.0.1:8001`. Starting both Node and Python on port 8000 was a concrete integration conflict.

The proposed local registry bound is 50 registered instruments, with watchlists up to 25 symbols. Per-request scans and monitor targets remain bounded to ten for source/concurrency budgets. Registration expansion does not automatically expand live streaming subscriptions, provider entitlement or market coverage. This is a controlled research universe, not a complete US security master.

### Identity rules that must survive migration

| Identity | Decision |
|---|---|
| `US_EQUITY:<symbol>` | Preserve as a compatibility key for current observations and saved cases. It is a local key, not proof of permanent security identity. |
| Internal instrument ID | Introduce a stable ResearchOS ID through an alias mapping when the security master is persisted centrally. Keep old keys resolvable; do not rewrite historic evidence blindly. |
| SEC CIK | Treat as a sourced issuer identity. One issuer may have multiple share classes; a CIK is not itself a security identifier. |
| Provider asset ID | Keep its namespace and provider. Verify alias/share-class mappings; punctuation replacement alone is not identity resolution. |
| Sector / industry | Preserve scheme and provenance. SEC SIC, informal pilot labels and a licensed sector taxonomy are different classifications. Missing classifications remain unknown. |
| Event / filing | Use namespaced source IDs, accession/provider identifiers and source-specific revision identity. Avoid merging two reports solely because their headlines or timestamps look similar. |

The v0.9 baseline's fixed-symbol coupling is visible in the catalog/source/bridge history. This branch expands [Node bridge validation](../apps/tradescope/lib/research-java.mjs) and [Java research validation](../apps/api/src/main/java/com/researchos/api/research/ResearchContract.java) to accept a dated SEC-directory identity attestation, and [Flyway V3](../apps/api/src/main/resources/db/migration/V3__research_instrument_identity.sql) adds identity provenance to stored instruments. The repository bounds the registry, retains newer verified metadata against legacy writes and rejects silent CIK reassignment.

The trust boundary remains explicit: the Java API validates the attestation contract supplied by the trusted server adapter; it does not independently consult SEC to establish that identity. An arbitrary syntactically valid ticker or browser-supplied CIK is not sufficient verification. Seed compatibility mappings and sourced directory registrations must retain their different provenance. These changes are a bounded bridge, not a full security master, corporate-action history or issuer-exposure graph.

**Completion gate for this increment:** one source-resolved non-pilot issuer can be added to a persisted watchlist, researched, screened, archived when an actual source event is fetched, and synchronized through the optional Java boundary without changing its identity or losing provenance. Unsupported metrics, classifications and source access still remain explicit. The existing ten-symbol monitoring/replay workflows continue to pass their checks.

## Integrate next: durable shared workflows

Begin the central workflow migration immediately after the v0.10 contracts and acceptance flow stabilize. Complete it before shared multi-user operation, unattended hosted monitoring or external notifications. JSON remains a valid single-process local adapter; adding a second writer process to the same files is not the next scaling step.

The Java API should own durable domain records and transactions. Node should keep source transport, ingestion and the existing calculation/rule implementations until contract parity justifies moving a computation. Both the local and central repositories must implement the same versioned domain behavior.

| Domain | Authoritative owner in integrated mode | Important transaction / invariant |
|---|---|---|
| Instruments and aliases | ResearchOS Java API + PostgreSQL | Verified identity registration, alias/effective-date history, source ownership; no arbitrary client CIK or source URL. |
| Event revisions and evidence | ResearchOS Java API + append-only PostgreSQL records | Immutable revision content and actual known-at time; append correction/retraction rather than overwrite evidence. |
| Metric observations | Existing versioned research API + PostgreSQL | Source/method/as-of identity and unavailable semantics. Metric upserts are not a substitute for an event revision archive. |
| Watchlists and screens | ResearchOS Java API + PostgreSQL | Owner/workspace scope, optimistic revisions and versioned condition definitions. |
| Rule evaluations and alerts | ResearchOS Java API + PostgreSQL | Evidence identity, active/recovered/acknowledged lifecycle, cooldown and idempotency in a transaction. |
| Investigations and audit | ResearchOS Java API + PostgreSQL | Case update plus audit event in one transaction; preserve evidence/version references and analyst revisions. |
| Schedules and executions | Database-backed job state + one logical worker lease | Leases, attempt identity, bounded retries and checkpointed progress; duplicate execution must not duplicate alerts. |
| Notification requests | Transactional outbox + configured delivery worker | Commit the alert and delivery intent together; retry delivery idempotently and track outcome. No default external delivery. |

A shared service token continues to authenticate a server adapter. Multi-user mode also needs real user/workspace identities, authorization at each repository operation and audit attribution. Local and hosted modes should report their storage mode clearly. New domain writes must not silently fall back to a separate local file when a configured central write fails.

### Migration sequence and done criteria

| Milestone | Build | Gate before moving on |
|---|---|---|
| M1 — common identities and evidence | This increment's bounded registry/watchlists, corporate event contract, archive schema and Java compatibility | Non-pilot end-to-end flow; duplicate and revised events; no backdated knowledge; legacy behavior preserved. |
| M2 — central evidence and identity repositories | PostgreSQL instrument aliases and immutable event/evidence revisions, plus import/export adapters | Import/restart/cutoff queries preserve IDs, hashes, order and observed timestamps; failed transactions cannot create partial revisions. |
| M3 — shared analyst workflows | Watchlists, screens, alerts, cases and audit behind versioned repositories; user/workspace scope | Local-vs-central contract tests agree; conflicting edits receive revision errors; access checks isolate two users/workspaces. |
| M4 — reliable background execution | Persistent schedules, worker leases, attempts and outbox | Restart/duplicate-worker tests produce one logical alert/delivery; failures retain retry state; monitored work no longer depends on an open local Node process. |
| M5 — unified ResearchOS frontend | Next routes consume the stable same-origin research APIs | Full browser parity for source/readiness, investigations, history/cutoff, themes, alerts and streaming lifecycle; no secret reaches the client. |
| M6 — exposure and evaluated scenarios | Verified effective-dated exposure edges, supported cross-asset outcomes and chronological evaluation datasets | Cohort reproducibility, explicit abstention, held-out tests and baseline comparisons; only supported targets may receive forecast probabilities. |

These are dependency gates, not promised calendar dates or already delivered version numbers. M2/M3 can proceed domain by domain while the existing workstation remains usable. Macro calendars, company event coverage and broader classifications can expand alongside them when their adapters preserve the same identity and timing semantics.

### Safe import and cutover

Saved Quant Lab strategy and stress studies have a versioned, checksum-bound local transfer. Use the TradeScope CLI with operator-only directories outside the repository. Preserve the bundle privately. Stop any other writer on the destination journal before importing because the local JSON repository serializes writes within one process.

```sh
umask 077
node apps/tradescope/scripts/quant-study-transfer.mjs export /private/quant-runs.json > /private/study-transfer.json
node apps/tradescope/scripts/quant-study-transfer.mjs import /staging/quant-runs.json /private/study-transfer.json
```

Repeated import preserves IDs, timestamps, report fingerprints and results. Conflicting records abort the transfer before publication. The PostgreSQL staging adapter uses the same run contract with a journal per workspace and owner. From a private shell with `RESEARCHOS_STUDY_STAGING_DATABASE_URL` configured for a staging database, run:

```sh
node apps/tradescope/scripts/quant-study-transfer.mjs stage /private/quant-runs.json WORKSPACE OWNER
node apps/tradescope/scripts/quant-study-transfer.mjs verify /private/quant-runs.json WORKSPACE OWNER
```

Staging creates the journal table if necessary and assigns the supplied workspace and owner. Verification is read-only and compares the complete ordered snapshot hash. Repeated staging is idempotent. A conflicting ID aborts the transaction. A journal with extra records fails verification. The TradeScope runtime uses its local journal. Hosted identity, production schema provisioning and cutover rehearsal are subsequent gates.

For a rollback rehearsal, pause writes to the staged workspace, then inspect the staged snapshot and restore the approved checksum to a new private journal:

```sh
node apps/tradescope/scripts/quant-study-transfer.mjs inspect-stage WORKSPACE OWNER
node apps/tradescope/scripts/quant-study-transfer.mjs restore /private/rollback/quant-runs.json WORKSPACE OWNER SNAPSHOT_SHA256
```

The restore verifies the snapshot and publishes a new owner-only journal. An existing destination or a changed PostgreSQL snapshot aborts the operation. Reopen and compare the restored journal before switching any runtime configuration.

1. Export the selected local domain with schema version, record IDs, revisions, evidence hashes, source provenance and a capture boundary. Preserve an untouched backup of `.local-data` and the local-only `.env` separately.
2. Import through a versioned, idempotent server importer into a staging namespace/transaction. Validate counts and hashes, references and owner assignment. A second import must not duplicate records or move timestamps.
3. Compare local and central reads against the same fixtures and imported cases. Preserve normalized input evidence; do not recompute old cases using today's facts.
4. Switch one domain's configured repository after parity passes. The old local export becomes read-only backup. Avoid two independent writable authorities for the same alert/case or monitor.
5. Record the cutover boundary and any subsequent central writes. Rollback must export/reconcile those writes first; merely reopening the old file would discard newer work.

The event archive requires a retention policy that is explicit when capacity is reached. A bounded local archive may refuse further ingestion with a visible capacity error; it must not silently evict history while offering reproducible cutoff replay. PostgreSQL migration should preserve that guarantee and make any archival/retention boundary queryable.

## Integrate the frontend after the data contract stabilizes

**Recommendation: use the existing Next application as the eventual ResearchOS shell, and migrate one tested workflow at a time.** Keep the standalone Node entry point for local use until parity passes. A link from the Next shell to the working local workstation is a useful early navigation connection; it is not complete UI or authentication integration.

| Option | Assessment |
|---|---|
| Link to TradeScope during the transition | Small, honest first step. Preserves existing screens and allows backend work to finish without a UI rewrite. |
| Reverse-proxy the existing app under a Next route | Feasible bridge after route/asset/SSE tests. Current root `/api/...` calls and relative assets need deliberate namespace mapping to avoid conflicts with legacy Spring routes. |
| Embed the app in an iframe | Poor default for the shared application. The current Node CSP uses `frame-ancestors 'none'`; changing that alone does not solve routing, focus, identity or session state. |
| Port each workspace to React immediately | High churn before the data boundary is stable. Defer until contract/storage parity, then migrate bounded routes and reuse the calculation contracts. |

The eventual same-origin frontend gateway should expose stable ResearchOS routes and keep provider/service tokens server-side. The [current Next client](../apps/web/services/api.ts) hardcodes `http://localhost:8080/api`; combined/hosted operation needs server configuration and explicit routing. Preserve SSE disconnect, buffering and provider-health behavior when moving the Monitor route behind that gateway.

The proposed shared shell contains Markets, Company Research, Events, Signals/Screens, Investigations and Data Status. Navigation should carry a canonical instrument or investigation identity, not copy unrelated page state. UI migration is done only when users can follow an event into its source revision, a company observation, a rule result and the saved investigation without losing provenance.

### Legacy metric compatibility is a real gate

The [legacy Java calculator](../apps/api/src/main/java/com/researchos/api/service/MetricEngineService.java) stores `GROSS_MARGIN` as a fraction, while the TradeScope catalog defines `financial.grossMarginPct` as a percent. The [Next metric grid](../apps/web/components/MetricsGrid.tsx) currently appends `%` without scaling that legacy value. Reusing the old DTO for the new observations would silently change meaning.

Use an explicit, versioned mapping only where issuer, dates, accounting scope and formula agree. Test the fraction-to-percent conversion and reject missing/ambiguous provenance. Retain legacy tables/DTOs until reads and consumers migrate; deprecate them with parity evidence rather than combining them because their names look similar.

## The larger research product

```mermaid
flowchart TD
    Sources[Permitted market / corporate / macro / hazard sources] --> IDs[Verified instrument and issuer identities]
    Sources --> Archive[Observed event revisions and cited evidence]
    IDs --> Measures[Dated metrics and consistent market outcomes]
    Archive --> Events[Corporate events / macro releases / hazard context]
    Measures --> Rules[Screening and monitored research conditions]
    Events --> Exposure[Verified facilities / suppliers / sector / region exposures]
    Exposure --> Cohorts[Reproducible historical cohorts and outcomes]
    Cohorts --> Scenarios[Analyst scenarios and evaluated forecasts]
    Rules --> Cases[Investigations and analyst audit]
    Events --> Cases
    Scenarios --> Cases
```

The product becomes a repeatable evidence path: **what was observed, what was known then, which entities were actually linked, what changed afterward, and what uncertainty remains**.

- Corporate intelligence begins with cited results/agreement/leadership/filing events. Earnings guidance, consensus surprises and options-implied moves require separate supported inputs; a results classification is not a beat/miss determination.
- Macro intelligence needs official release schedules, actual/prior/revised values and vintage timestamps. Consensus is a distinct sourced field. A current revised series cannot be used as if it were known at an old forecast cutoff.
- Disaster research needs official event revisions and footprints plus verified effective-dated facilities, suppliers, ports and issuers. A nearby location or earthquake tsunami flag does not establish damage, business loss or affected securities.
- Ownership and positioning need dedicated Form 4/13F/other parsers with filing delays and amendments. Reported holdings are not live trading activity.
- Forecasting follows reproducible exposure/outcome datasets and evaluation. Define a target and horizon, use chronological holdouts, compare simple baselines and measure calibration/error/abstention. Political/social scenarios require their own evidence and targets.

The [Python prototype](../apps/ml/main.py) and [legacy scenario service](../apps/api/src/main/java/com/researchos/api/service/ScenarioService.java) must stay labeled as prototype/simulation behavior until replaced and evaluated. The scenario service's industry-name coefficient matching is an analyst assumption mechanism, not a measured causal impact model. The [legacy document pipeline](../apps/api/src/main/java/com/researchos/api/service/DocumentService.java) also differs from TradeScope's fixed-source SEC passage reader; unifying their repositories does not make their extraction quality equivalent.

## Quantitative finance extension

The [TradeScope quantitative finance PRD](TRADESCOPE_QUANT_FINANCE_PRD.md)
maps portfolio risk, factor attribution, options valuation and relative-value
research to the existing workspaces. It defines a versioned offline evaluation
path before adding portfolio data providers and UI reports.

## Decision summary for the current build

Proceed with identity, event revision and corporate evidence compatibility now. Verify the optional Java boundary for newly registered instruments in this release. Then prioritize central identity/archive repositories and analyst workflow migration before hosted monitoring or multiple users. Keep the local app operational, migrate the Next shell after workflow parity, and bring Python into trusted research only after real deterministic implementations and evaluation replace its stubs.

The integrating release's feature status and verification remain authoritative for what actually shipped: [TradeScope feature inventory](../apps/tradescope/docs/FEATURE_STATUS.md), [current requirements](../apps/tradescope/docs/NEXT_RESEARCH_INTELLIGENCE.md), [v0.9 verification](../apps/tradescope/docs/V09_VERIFICATION.md). The referenced consolidated roadmap DOCX was not supplied and is not represented as reviewed here.


### Saved studies in the Next.js shell

The private `/saved-studies` route shows strategy and stress journals, opens the saved report, and compares two studies of the same type side by side with their method and input fingerprints. The route expects an existing sign-in gateway to supply an RS256-signed JWT in `X-ResearchOS-Identity`. Configure the gateway to strip incoming copies of that header and send a short-lived assertion with a dedicated ResearchOS audience. Configure the Next server with:

- `STUDY_IDENTITY_ISSUER`, `STUDY_IDENTITY_AUDIENCE` and `STUDY_IDENTITY_JWKS_URL` for the assertion.
- `STUDY_SUBJECT_CREDENTIALS` as a private JSON mapping from verified subject to the corresponding owner-scoped TradeScope bearer token.
- `STUDY_API_ORIGIN` as the TradeScope origin over HTTPS or numeric loopback HTTP.

The page verifies issuer, audience, signature and expiry on every request. Requests to TradeScope carry the mapped service credential. The browser receives neither the credential mapping nor the service credential. Rehearse against the actual gateway and a private staging journal before hosted rollout.

### Shared investigation repository

This package adds twelve capabilities to the existing investigation workflow:

1. PostgreSQL journals keyed by workspace and owner, reusing the case model.
2. Transactional revision checks for concurrent case edits.
3. Versioned, checksum-bearing exports of existing local investigations.
4. Idempotent staging that rejects conflicting investigation IDs before publishing.
5. Local-to-staging parity checks using the entire ordered journal.
6. Export of the staged journal.
7. Checksum-approved restoration to a new, operator-only local file.
8. A revision ledger preserving the case, evidence, notes and audit trail at each committed revision.
9. Revision comparison showing changed fields and added evidence IDs.
10. Private investigation listing with status and search filters.
11. Private detail, revision-history and historical-revision reads.
12. Hash-linked auditing of successful scoped reads when an audit journal is configured.

Run the migration CLI with `RESEARCHOS_INVESTIGATION_STAGING_DATABASE_URL`. Use operator-only input and output directories outside the checkout.

```sh
umask 077
node apps/tradescope/scripts/investigation-transfer.mjs export-local /private/cases.json > /private/case-transfer.json
node apps/tradescope/scripts/investigation-transfer.mjs stage WORKSPACE OWNER /private/case-transfer.json
node apps/tradescope/scripts/investigation-transfer.mjs verify WORKSPACE OWNER /private/cases.json
node apps/tradescope/scripts/investigation-transfer.mjs export-stage WORKSPACE OWNER > /private/staged-cases.json
node apps/tradescope/scripts/investigation-transfer.mjs restore WORKSPACE OWNER /private/restored-cases.json SHA256
```

The CLI also supports `history WORKSPACE OWNER CASE`, `revision WORKSPACE OWNER CASE REV`, and `compare WORKSPACE OWNER CASE FROM TO`. Imported cases retain the recorded revision and its audit trail. The revision ledger starts at the imported revision because the local file contains only the current document. History returns the latest 100 revision identifiers and fingerprints.

Configure `RESEARCHOS_INVESTIGATION_READ_DATABASE_URL` with a SELECT-only role on the two investigation tables and grant the credential the `investigations` scope with `investigationOwnerId`. `GET /api/private-research/investigations` accepts optional `status` and `search`. Use `?id=CASE_ID`, `?id=CASE_ID&history=1`, or `?id=CASE_ID&revision=N` for a single case. The bearer credential supplies the workspace and owner. TradeScope continues writing investigations to its existing local journal while hosted edit authorization and cutover remain pending.


The Next.js `/investigations` page adds filtered browsing, source and evidence links, analyst notes, and historical revision inspection. It uses the same signed gateway assertion as saved studies and its own `INVESTIGATION_SUBJECT_CREDENTIALS` mapping to owner-scoped investigation tokens. Set the existing `STUDY_IDENTITY_*` and `STUDY_API_ORIGIN` values for the shared verification and backend. Rendered investigation data is served dynamically with no-store caching.


### Hosted investigation edits

The current revision supports saving status, priority and assessment, adding attributed notes, and attaching evidence links. Configure `RESEARCHOS_INVESTIGATION_WRITE_DATABASE_URL` with a separate writer role on the staged investigation tables. Grant a dedicated service token the `investigation-edit` scope with `investigationOwnerId`, and bind verified gateway subjects to those tokens via `INVESTIGATION_EDIT_SUBJECT_CREDENTIALS` on Next.js. The browser submits through Next.js server actions and receives no database credentials or service tokens.

The write endpoint takes a case ID and expected revision. It records the edit and revision snapshot in one PostgreSQL transaction. Stale revisions receive HTTP 409. The repository supplies note attribution from the credential policy. Existing TradeScope local writes remain active until an operator rehearses and switches authority for a workspace.

To rehearse cutover, restart every standalone writer of the journal with
`RESEARCHOS_LOCAL_INVESTIGATIONS_READ_ONLY=true`. Confirm the local workspace can read
the current journal and rejects edits. Copy the frozen journal to the private
migration directory if needed, then stage and verify it. Prepare the investigation
schema with the staging role before enabling hosted writes.

```sh
node apps/tradescope/scripts/investigation-transfer.mjs authority WORKSPACE OWNER
node apps/tradescope/scripts/investigation-transfer.mjs activate WORKSPACE OWNER APPROVED_SHA256
```

Hosted mutations require activation. Activation and edits serialize on the same
database row, and the approved checksum must match the journal at activation.
Use the same `authority` command to obtain the latest checksum for rollback.
Run `pause WORKSPACE OWNER LATEST_SHA256` before restoring a new local file.
If edits changed the journal after approval, obtain and review a fresh checksum.
Restore holds the workspace lock and requires hosted writes to be paused.
Verify and install the restored journal before enabling standalone writes again.

### Shared investigation evidence archive

New investigation revisions index their attached source links, citations and observations in the same PostgreSQL transaction. This index preserves the case revision, evidence ordinal, source, event, instrument symbol, and a SHA-256 fingerprint. It indexes evidence already attached to a case and leaves raw provider responses in their existing repositories.

Use `investigation-transfer.mjs backfill-evidence WORKSPACE OWNER` after upgrading an existing store. It verifies each retained case revision before indexing and can be rerun safely. Use `search-evidence WORKSPACE OWNER AS_OF` to inspect the index from the operator CLI.

The private `GET /api/private-research/investigation-evidence` endpoint uses existing investigation read credentials. Pass `asOf` and optional `symbol`, `source`, `eventId`, or `limit` to search. Pass `id`, `revision`, and `ordinal` to fetch one immutable reference. Search uses the latest eligible revision for each attachment and conservatively waits for the case revision, attachment and any archive observation dates. Grant the existing investigation roles SELECT access to the new table and INSERT to the writer. Backfill preserves only revisions already retained in PostgreSQL.

The Next.js `/evidence` screen uses the investigation credential to expose cutoff search and links to the exact case revision. The `/research-records` screen browses staged watchlists, screens, and alerts. Configure `RESEARCH_RECORDS_SUBJECT_CREDENTIALS` with a separate bearer mapping whose policy scope is `research-records` and whose `investigationOwnerId` matches the staged journal.

Use `shared-research.mjs stage WORKSPACE OWNER universe FILE` for the local universe/watchlist journal and `stage WORKSPACE OWNER research FILE` for screens and alerts. Staging preserves IDs and revisions and rejects overwriting a different journal. The operator can acknowledge an alert with its expected revision and open an investigation from its stored trigger evidence. Reopening the same alert returns the existing case. Hosted watchlist and screener editing and an existing TradeScope screen cutover remain separate.

The durable job queue currently executes evidence backfill. Use `investigation-transfer.mjs enqueue-backfill WORKSPACE OWNER KEY`, followed by `run-job WORKSPACE OWNER` on a worker. Reusing a key preserves the existing job. Use `list-jobs` or `cancel-job WORKSPACE OWNER ID` for inspection and cancellation. Workers use expiring leases, token-checked completion, bounded retries and idempotent indexing. Cancellation prevents a stale worker from publishing job completion. Any evidence already indexed remains valid. Scheduled screen and source checks are a separate package.

For a durable saved-screen monitor, run `investigation-transfer.mjs schedule-screen WORKSPACE OWNER SCREEN MINUTES`. The schedule pins the staged screen revision and symbol scope. Run `tick-jobs WORKSPACE OWNER` from a recurring worker to dispatch a due screen and execute one job. The worker uses the existing screen evaluator and writes deduplicated alerts to the staged research journal. Alerts appear in Next.js Research Records. `pause-screen` disables future dispatches. Provider-backed checks still require authorized sources. This monitor package covers saved screens and in-app alerts. External notification delivery and additional source-check handlers are still open.

### Registered research runs and review

Use `research-run-registry.mjs register WORKSPACE OWNER PRIVATE_JSON` to register a supported replay, strategy, stress, event study, or partition study report. Supply `name`, an ISO UTC `asOf` cutoff with milliseconds, the original `report`, and optional `evidence` references with case ID, case revision, ordinal, and fingerprint. The registry retains a versioned metadata record and report hash in the private workspace. Use `list`, `get`, and `review` to inspect the run and its evidence checks. `decide` records a human disposition and note against the exact review fingerprint. This review checks reference integrity and cutoff eligibility. The Next.js Research Runs screen shows registered runs, linked case revisions, cutoff checks, and saved decisions under the shared research credential. Automated Agent Desk reruns remain open.

Quant Lab allocation comparisons now support a chronological holdout with one modeled rebalance cost. The optimizer fits only the training returns and reports gross and net held-out results separately.

Use `private-venue-comparison.mjs NASDAQ_SAMPLES IEX_OBSERVATIONS CONFIG` for an offline top-of-book cost comparison. Use checksum-verified Nasdaq liquidity samples and the existing private Alpaca IEX capture format. Supply `quantity`, decimal `maxAgeNs`, operator-declared `iexSharesPerSizeUnit`, and optional `feeBps`. The comparison pairs IEX quotes only when their recorded exchange, receive and ingestion clocks are within the retrospective cutoff and the quote is fresh. It withholds modeled costs when displayed depth is insufficient. The comparison does not establish clock synchronization or venue execution quality. Representative licensed data and broader venue coverage remain open.

### Responsive workspaces, alert triage, and monitoring

The shared navigation groups investigation, market research, and monitoring tools. A case links to its evidence and registered runs, and those views link back to the selected revision. Alerts show the stored trigger evidence and can be acknowledged, resolved, or opened as an investigation. The investigation links back to its source alert.

The hosted Monitoring workspace lists schedules and job outcomes for the signed-in owner. It can schedule or pause a pinned saved screen, resume dispatch, and cancel queued or running jobs. Continue running `tick-jobs WORKSPACE OWNER` from a recurring worker. The UI controls existing schedules and jobs through the private API.

Reads use the `research-records` credential. Mutations require a separate account mapping in `RESEARCH_OPERATIONS_SUBJECT_CREDENTIALS`, a private workspace grant with `research-operations` scope, and the existing investigation writer database URL. Opening a case also requires active hosted investigation authority. Roll out the updated private API and policy before enabling the hosted write controls for an account.

MarketLab uses the bundled synthetic fixture for interactive book replay and hypothetical sweeps. It links to TradeScope’s local research tools and the hosted saved-study and research-run workspaces. Set `RESEARCHOS_TRADESCOPE_ORIGIN` to the trusted TradeScope service for replay and workstation links. Hosted service origins use HTTPS. Numeric loopback and localhost HTTP origins support workstation development. Qualification on representative licensed data remains separate.
