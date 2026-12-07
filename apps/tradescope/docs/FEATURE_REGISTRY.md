# TradeScope feature registry

Source inventory for ResearchOS blueprint Sprint 9 at main commit
`238ee1dd3441798199adfccb40d9141ae6d3fd1a`, which includes the responsive
workspaces in PR #23, with the Order Book Replay addition from PR #25.
[Responsive workspaces](https://github.com/sid-cha/ResearchOS/pull/23) ·
[Quantitative infrastructure](https://github.com/sid-cha/ResearchOS/pull/25)

The top-level workspaces are **Markets**, **Companies**, and **Events & Climate**.
Use **Settings & tools** to find the full tool directory, including research agents
and operations. Paths below are same-origin bookmarks. The registry covers all 81
tool entries in the [navigation model](../hierarchy-navigation.js).

Current owners are the relevant server modules under `apps/tradescope/lib/`
unless a repository path is shown. Shared owners are proposed boundaries for
migration. QuantCore is already implemented for OHLCV computations and some
predictive counts through a CLI with a JavaScript fallback. See the
[integration strategy](../../../docs/RESEARCHOS_INTEGRATION_STRATEGY.md) and
[native engine](../../../engines/quant-core).

## Markets and companies

| Feature | Browser routes | Current owners | Shared owners and acceptance |
|---|---|---|---|
| Dashboard, ETF themes, breadth and movers | `/market-hub.html#overview`, `/market-hub.html#themes` | `market-hub.mjs`, `sources.mjs` | DataCore and QuantCore. Check session alignment, dated inputs and eligible coverage. |
| Stock Dashboard, Compare and Atlas | `/market-hub.html#dashboard`, `/market-hub.html#compare`, `/#research/atlas` | `market-hub.mjs`, `research-atlas.mjs`, `discovery-api.mjs` | InstrumentMaster and QuantCore. Check symbol resolution, common dates and benchmark metadata. |
| Company metrics, financials and issuer discovery | `/#research/company`, `/market-hub.html#financials`, `/#research/discovery` | `research-technical.mjs`, `research-fundamentals.mjs`, `market-hub.mjs`, `research-universe.mjs`, `sec-registrant.mjs` | DataCore, InstrumentMaster and QuantCore. Verify the 33 technical and 32 financial definitions, units, fiscal periods and unsupported states. |
| Filing Reader and corporate precursors | `/#research/filings`, `/corporate-precursor.html`, `/corporate-precursor.html#precursor-chronology` | `filing-intelligence.mjs`, `regulatory-api.mjs`, `corporate-precursor.mjs` | KnowledgeCore. Check SEC passage citations, news first-seen times and original publication times. |
| Company signals and screeners | `/#research/signals`, `/#research/screener`, `/market-hub.html#screener` | `research-api.mjs`, `research-rules.mjs`, `research-store.mjs`, `market-hub.mjs` | SignalCore and WorkflowCore. Check saved ALL/ANY rules, unavailable inputs and alert acknowledgement. Market Hub also has a separate pilot screener. |
| Watchlists, local monitoring and portfolio risk | `/market-hub.html#watchlists`, `/#research/monitoring` | `research-universe.mjs`, `research-monitor.mjs`, `research-java.mjs`, `portfolio-risk-api.mjs` | WorkflowCore and RiskCore. Check copied screen revisions, local scheduling and dated common-price coverage for VaR and ES. |
| Monitor, Blotter, Feed Integrity and Replay Lab | `/#monitor`, `/#blotter`, `/#feed-health`, `/#replay` | `server.mjs` in the app root, `alpaca-stream.mjs`, `market-sse.mjs`, `alpaca-snapshots.mjs`, `monitor-chart-api.mjs`, `intraday-chart.mjs`, `predictive-baseline.mjs`, `quant-core-adapter.mjs` | DataCore, QuantCore and ReplayCore. Test synthetic mode offline, authenticated IEX/SIP separately, and candle-based historical frequencies with sample abstention. Historical trade samples are capped at the newest 1,000 records. |
| Capture & Replay | `/market-capture.html` | `market-capture.mjs`, `intraday-replay.mjs` | DataCore and ReplayCore. Capture requires local opt-in and retention-rights acknowledgement. Check checksums and interruption markers. |
| Order Book Replay | `/quant-lab.html#mbo-replay` | `mbo-dataset.mjs`, `mbo-api.mjs`, `mbo-simulation.mjs`, [MarketCore](../../../engines/market-core) | Replay a synthetic market-by-order dataset at an event cutoff. Inspect depth, simulate a displayed-liquidity sweep, and export an experiment report. [Build and workflow](../../../docs/RESEARCHOS_SPRINT_9_QUANT_INFRASTRUCTURE.md) |
| Strategy replay, volatility and pairs | `/quant-lab.html#strategy`, `/quant-lab.html#volatility`, `/quant-lab.html#pairs` | `quant-lab.mjs`, `quant-runs.mjs` | QuantCore, ReplayCore and WorkflowCore. Check chronological splits, costs, baselines and local saved-run provenance. |
| Stress, factor exposure and allocation | `/quant-lab.html#stress`, `/quant-lab.html#factors`, `/quant-lab.html#allocation` | `quant-lab.mjs`, `quant-runs.mjs`, `market-hub.mjs` | RiskCore and QuantCore. Check eligible dates, weighting, common data coverage and report inputs. |
| Rates and manual derivatives pricing | `/market-hub.html#macro`, `/quant-lab.html#rates`, `/quant-lab.html#options` | `market-hub.mjs`, `quant-lab.mjs`, `research-provider.mjs` | DataCore and PricingCore. Check observed curve date, assumptions and BSM/CRR, IV and bond conventions. |
| Provider coverage and CPI releases | `/research-data.html#coverage`, `/research-data.html#releases` | `research-data.mjs`, `long-history-market.mjs`, `macro-releases.mjs`, `macro-vintage.mjs` | DataCore and KnowledgeCore. Verify independent source coverage and pre-release consensus timestamps when available. |
| Options chain and futures statistics | `/research-data.html#options`, `/research-data.html#futures` | `research-data.mjs`, `research-provider.mjs` | DataCore and PricingCore. Local opt-in adapters exist for partial Alpaca OPRA chain snapshots and Databento CME E-mini S&P statistics. Provider authentication, entitlements and coverage need separate acceptance. Surface construction and broad futures coverage remain open. |

## Events, exposure and research operations

| Feature | Browser routes | Current owners | Shared owners and acceptance |
|---|---|---|---|
| Event Stream, Event Universe, Global Feed, Precursor Radar and FAA case | `/#intel`, `/event-portal.html`, `/event-portal.html#global-feed`, `/event-portal.html#precursor-radar`, `/event-portal.html#case-study` | `api.mjs`, `sources.mjs`, `event-intelligence.mjs`, `global-event-collector.mjs`, `precursor-intelligence.mjs` | KnowledgeCore and DataCore. Check captured revisions, original sources and independent source failures. |
| Event Analogues, Case Library and event study | `/#research/analogues`, `/#research/crisis`, `/quant-lab.html#event-study` | `research-api.mjs`, `event-analogues.mjs`, `thematic-analogues.mjs`, `crisis-atlas.mjs`, `hurricane-ian.mjs`, `potash-case.mjs`, `quant-lab.mjs` | KnowledgeCore and QuantCore. Check historical cutoffs, comparator selection and source coverage. Case evidence and market outcome acceptance require separate runs. |
| Macro vintages, numerical ENSO and mechanism radar | `/fred-research.html`, `/mechanism-radar.html`, `/mechanism-radar.html#mechanism-replay`, `/climate-numeric.html`, `/climate-numeric.html#numeric-asof` | `fred-explorer.mjs`, `macro-vintage.mjs`, `mechanism-radar.mjs`, `climate-numeric.mjs` | DataCore and KnowledgeCore. Check original publication and revision cutoffs and preserve uncertain mechanism edges. |
| Transmission and commodity research | `/transmission-lab.html`, `/commodity.html` | `transmission-graph.mjs`, `transmission-dossier.mjs`, `commodity-platform.mjs`, `commodity-fundamentals.mjs` | KnowledgeCore and ExposureCore. Check dated inputs and separate observed facts from scenario assumptions. |
| Dynamic exposure and proof gaps | `/dynamic-exposure.html`, `/dynamic-exposure.html#exposure-network`, `/dynamic-exposure.html#exposure-adversarial`, `/exposure-review.html` | `dynamic-exposure.mjs`, `exposure-proof.mjs` | ExposureCore and KnowledgeCore. Check dated source support, unknown links and deterministic replay. |
| Geography, hazard polygons and ShakeMap | `/geo-exposure.html`, `/hazard-footprints.html`, `/hazard-footprints.html#hazard-history`, `/usgs-shakemap.html`, `/usgs-shakemap.html#shakemap-history` | `geo-exposure.mjs`, `hazard-footprints.mjs`, `usgs-shakemap.mjs` | ExposureCore. Verify source versions, containment and the difference between site intensity and observed damage. |
| Facility crosswalk and relationship review | `/facility-exposure.html`, `/facility-exposure.html#event-matches`, `/relationship-verification.html`, `/relationship-verification.html#relationship-timeline` | `facility-exposure.mjs`, `relationship-verification.mjs`, `epa-frs.mjs` | ExposureCore and InstrumentMaster. Keep proximity, issuer claims and evidence of legal ownership distinct. |
| Entity graph and source corroboration | `/entity-graph.html`, `/entity-graph.html#provider-contracts`, `/corroboration-case.html`, `/corroboration-case.html#case-challenges` | `entity-graph.mjs`, `corroboration-case.mjs` | KnowledgeCore and ExposureCore. Check independent records, identifier mappings and effective-date scope. |
| Investigations, assistant and evidence ledger | `/#cases`, `/#assist`, `/evidence-ledger.html` | `case-api.mjs`, `cases.mjs`, `assistant-api.mjs`, `evidence-ledger.mjs` | WorkflowCore and KnowledgeCore. Check local persistence, source citations, revisions and export. |
| Agent Desk, Anti-Agent and saved runs | `/agent-desk.html`, `/agent-desk.html#anti-agent`, `/agent-desk.html#saved-runs` | `research-agent-desk.mjs`, `local-llm-adapter.mjs` | KnowledgeCore and WorkflowCore. Check evidence links, cutoff and deterministic regeneration. Model output requires independent review. |
| Evidence validation, prospective review, official archive and export | `/agent-validation.html`, `/agent-validation.html#prospective-protocol`, `/agent-validation.html#official-source-evidence`, `/agent-validation.html#dataset-export` | `research-validation.mjs`, `outcome-evidence.mjs` | KnowledgeCore and WorkflowCore. Check durable review history, independent labels and eligibility for outcome scoring. |
| Source Control and source monitoring | `/source-control.html`, `/source-monitor.html`, `/source-monitor.html#monitor-alerts`, `/source-monitor.html#monitor-audit` | `provider-control.mjs`, `source-monitor.mjs` | DataCore and WorkflowCore. Check opt-in, review state, audit trail and source-specific failure. |

## Deployment and verification

- The Node server serves `/` and `/index.html` as the same file. Current
  navigation uses browser hashes. The Node page allowlist and static build include
  the same 26 HTML files. The Vercel build adds a separate `/api/live` snapshot
  function. Continuous streaming, schedules, research APIs and local stores
  depend on the running Node workstation. [Node server](../server.mjs) ·
  [Static build](../scripts/build-static.mjs) · [Vercel config](../vercel.json)
- Case Library bookmarks accept `crisisCase=hurricane-ian` or
  `crisisCase=belarus-potash` and an optional `evidenceAsOf` query parameter before
  `#research/crisis`. These are entry points for checking historical evidence
  and running a sourced market reaction with an independently configured
  provider. [Case Library client](../crisis-workspace.js) ·
  [PR #21 acceptance plan](PR21_FEATURES_AND_TEST_PLAN.md)
- Deployment acceptance still requires browser coverage, provider authorization
  and data rights. Order Book Replay uses the bundled synthetic dataset.
  Queue-based execution simulation and broker connectivity remain future work.
  The offline archive and model CLI is a separate entry point.
  [TradeScope setup and research commands](../README.md) ·
  [Python CLI](../../../apps/ml/market_research.py)
