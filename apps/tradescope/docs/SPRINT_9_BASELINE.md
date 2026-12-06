# TradeScope Sprint 9 baseline

Audit date **December 6, 2026**. The fresh-clone baseline is [ResearchOS main at `238ee1dd3441798199adfccb40d9141ae6d3fd1a`](https://github.com/sid-cha/ResearchOS/commit/238ee1dd3441798199adfccb40d9141ae6d3fd1a), which includes the responsive workspaces from [PR #23](https://github.com/sid-cha/ResearchOS/pull/23). The attached master plan matches [blueprint PR #24](https://github.com/sid-cha/ResearchOS/pull/24). The functional acceptance plan comes from predictive intelligence [PR #21](https://github.com/sid-cha/ResearchOS/pull/21).

| Roadmap | Sprint 9 scope | Status |
| --- | --- | --- |
| ResearchOS master blueprint | Verified baseline, feature registry and architecture decisions | In progress. The checks below, [route and feature inventory](FEATURE_REGISTRY.md) and [proposed architecture decisions](../../../docs/decisions/WORKBENCH_FOUNDATION.md) establish the first pass. Complete provider and workflow acceptance before closing it. |
| TradeScope P0 execution register | Two independently evidenced event–commodity–issuer studies | Open. Hurricane Ian and Belarus potash are functional pilots. Independent issuer materiality, mechanism validation and sourced market outcomes remain open. [P0 register](P0_EXECUTION_REGISTER.md) |
| Quantitative infrastructure development | Integrated DataCore, MarketCore, simulation, strategy and TradeScope workflows | In development in PR #25, beginning with a synthetic replay experiment. [Development scope](../../../docs/RESEARCHOS_SPRINT_9_QUANT_INFRASTRUCTURE.md) |

## Executed checks

Commands run in a fresh Debian 13 cloud checkout. Unless marked otherwise, commands start at the repository root.

| Area | Command or probe | Observed result |
| --- | --- | --- |
| TradeScope main baseline | `npm ci`, `npm test`, `npm run build:static` in `apps/tradescope` with Node 24.22.3 | Install and build passed. 791 tests passed, one native-only test skipped without a binary. Static build packaged 98 public files. |
| TradeScope branch with native engine | Same commands with Node 22.23.5, `REQUIRE_QUANT_CORE=1` and `QUANT_CORE_CLI_PATH` set to the compiled CLI | 792 passed. Static build packaged 98 public files. |
| QuantCore | `cmake -S engines/quant-core -B <build-dir> -DCMAKE_BUILD_TYPE=Debug`, `cmake --build <build-dir> --parallel 2`, `ctest --test-dir <build-dir> --output-on-failure` | CMake 3.31.10 and GNU C++ 14.2.0. Configure/build passed and CTest passed 1 of 1. |
| Native parity and fallback | `node --test apps/tradescope/tests/quant-core-parity.test.mjs` with the built CLI and `REQUIRE_QUANT_CORE=1`, then with an explicitly absent CLI | Node 22.23.5. Both required parity tests passed. The fallback run passed its JavaScript check with the native-only test skipped. |
| Predictive endpoint | Request `GET /api/research/predictive` with the same offline 239-bar fixture using the native binary and its JavaScript fallback | Both returned HTTP 200, identified the active engine and agreed on counts for all five horizons. |
| Python research | Install both existing requirements files in a fresh Python 3.12.14 venv, run `python -m pip check` and `python -B -m unittest discover -s apps/ml -p 'test*.py' -v` | Dependency check passed and 14 tests passed. Statsmodels emitted pandas deprecation warnings. The research manifest uses version ranges and the API manifest leaves versions unpinned. |
| Python service | Local Uvicorn smoke with fixed data against `/health`, `/nltodsl`, `/process_document`, `/retrieve` and `/similarity` | Health, deterministic text features, supported screening and abstention, retrieval, and caller-supplied statistical similarity passed. |
| Archive and research CLI | Synthetic minute bars across six XNYS sessions, including an early close. Run `market_research.py prepare`, `pack`, `unpack` and `train` and the Node replay CLI. | JSON and Parquet round-tripped with matching hashes. Replay honored both cutoffs and the split reset. Costs lowered eligible net results. T+1 to T+5 runs reported held-out scores and withheld estimates on sparse data. |
| Java snapshot bridge | `gradle test` in `apps/api` with Java 21.0.13.1, Gradle 8.5, and `RESEARCH_TEST_JDBC_URL` targeting a disposable PostgreSQL 16.2 database with pgvector 0.6.2 | All 16 passed, including seven database integration tests. |
| Feature registry | Match navigation, Node and static allowlists. Run `node --test apps/tradescope/tests/hierarchy-navigation.test.mjs`. | 80 tool routes across 26 HTML pages were accounted for. Navigation suite passed 9 of 9. |
| Browser and no-key health | Headless Chromium 156, 1440 × 900 and 390 × 844, local server without provider keys | Workspace navigation, deep-link refresh, mobile keyboard focus, missing market data labels and both case links passed. The case cutoffs kept later disclosures and price vintages hidden. |
| Browser source modes | Replay, pause, switch to AAPL/IEX History for December 4, 2026 ET, then Live IEX and back to Demo | History and Live cleared synthetic rows and prices. Missing-key requests returned 503 with actionable details in History and Feed Health. Future-date history returned 400. Returning to Demo restored the synthetic rows. |
| Potash cutoff regression | `node --test tests/research-additions.test.mjs tests/hurricane-ian.test.mjs` from `apps/tradescope` and a desktop and mobile Case Library smoke | 8 passed. Both USGS source links appear with the production data from `2023-02-01T05:00:00Z`. |

The [PR #21 acceptance matrix](PR21_FEATURES_AND_TEST_PLAN.md) still needs an entitled operator to confirm real IEX and SIP data, sourced candles and market reactions, provider-specific limits, holdouts and cross-source rights. OPRA and Databento ES statistics have opt-in adapters. A representative licensed sample is still required for acceptance. The fixture archive, replay and model checks exercise their data contracts and assumptions in isolation.

The initial PR run passed the Node, QuantCore and Python jobs. [GitHub Actions run](https://github.com/sid-cha/ResearchOS/actions/runs/47709935284)

## TradeScope case studies

- **Hurricane Ian.** Existing NHC advisory chronology and the Progressive and Allstate SEC disclosures have separate source clocks. The dated case links to a KIE/SPY market reaction and issuer stress studies. Pending independent checks include insured-loss comparability, issuer materiality and entitled outcome prices.
- **Belarus potash.** The existing case links Treasury's designation, a World Bank price vintage and Intrepid Potash realized prices. This branch adds the 2023 USGS vintage estimates of Belarus mine production. The dated release has no published time, so the new evidence starts at the next midnight in U.S. Eastern time. Mine output measures a different quantity from shipments or exports. The remaining work is independent shipment and supply evidence, issuer materiality, entitled IPI/XLB outcomes and confounder analysis. [USGS publication record](https://www.usgs.gov/publications/mineral-commodity-summaries-2023) · [Potash source table](https://pubs.usgs.gov/periodicals/mcs2023/mcs2023.pdf#page=141)

## Integration and next delivery gates

| Integration gate | Evidence on main | Open |
| --- | --- | --- |
| M1 identities and evidence | Local instrument registry, compatibility keys, normalized events and revision-aware archives | Demonstrate common IDs and historical provenance across the full non-pilot workflow. |
| M2 central storage | Optional Java/PostgreSQL instrument and dated-metric snapshots, local evidence journals | Versioned central evidence revisions, point-in-time import and repeatable migration. |
| M3 analyst workflows | Local watchlists, cases, screens, alerts and reviews | Shared transactional repositories, optimistic revisions, authorization and workspace isolation. |
| M4 background work | Local source and screen scheduling | Durable leases, retries and outbox with restart and duplicate-worker coverage. |
| M5 unified frontend | TradeScope Node workstation and separate Next shell | Same-origin gateway and browser, storage and streaming parity. |
| M6 exposure and scenarios | Hazard and exposure pilots, case dossiers and quantitative study tools | Independently verified exposure links, reliable negative controls and evaluated outcome datasets. |

See the [integration strategy](../../../docs/RESEARCHOS_INTEGRATION_STRATEGY.md) for the milestone criteria. The master blueprint sequences instrument, market-by-order and experiment contracts plus a rights-aware sample manifest in Sprint 10. Versioned Workbench experiments follow in Sprint 11, venue-book reconstruction in Sprint 12, and deterministic replay in Sprint 13. The first evaluation in Sprint 14 is a historical research and simulation workflow.
