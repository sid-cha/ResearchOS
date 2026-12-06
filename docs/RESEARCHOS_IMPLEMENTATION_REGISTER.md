# ResearchOS implementation register

Development continues in [PR #25](https://github.com/sid-cha/ResearchOS/pull/25) under [KAN-186](https://g-team-zna5426g.atlassian.net/browse/KAN-186). This register uses the canonical Sprint 9 issues. Commit references identify the implementation. Acceptance remains open wherever an entry lists remaining scope.

| Epic and canonical tickets | Implemented and source files | Commit | Build and integrity | Remaining |
| --- | --- | --- | --- | --- |
| Architecture KAN-89, KAN-97–99 | Route ownership registry and proposed Workbench decisions in `apps/tradescope/docs/FEATURE_REGISTRY.md` and `docs/decisions/WORKBENCH_FOUNDATION.md` | `e1bae39`, `82b030f` | Baseline builds and navigation smoke passed | Shared workspace identity, capability registry and cross-service contracts |
| DataCore KAN-90, KAN-100–102, KAN-104 | Synthetic and private input contracts in `contracts/market-data`, operator-only verified import and catalog in `private-mbo-store.mjs` | `82b030f`, `6ed471a`, `1dcd3d2`, `8b809fe` | Import invariants passed with local fixtures | Venue adapter needs a specified source format and entitled representative sample. Cross-asset and effective-dated reference identities, source reconciliation and authenticated catalog remain open. |
| DataCore KAN-103 | Verified Arrow/Parquet publication and bounded DuckDB queries in `private-mbo-archive.mjs`, `private_mbo_archive.py` and `private-mbo.mjs` | `e08ccc5` | Idempotent publication, round trip, cutoff and corruption rejection passed | Partitioned large-scale catalog and query, real-provider coverage and rights acceptance |
| MarketCore KAN-91, KAN-105–109 | Native library and single-pass multi-cutoff adapter in `engines/market-core` and `market-core.mjs` | `82b030f`, `70c41a9` | Debug build, CTest and native bridge smoke passed | Venue-specific semantics, reusable recovery snapshots, additional metrics and measured capacity |
| SimulationCore KAN-92, KAN-110–114 | Event-clock IOC journal, latency, fees, reserved depth, cash, positions and marked P&L in `mbo-scenario.mjs` and `mbo-simulation.mjs` | `70c41a9`, `bdd63b3` | Native fixture smoke passed for latencies, gaps, partial fills, fees and marked P&L | Passive queue and matching, larger event archives, richer ledger and scientific validation |
| QuantCore KAN-93, KAN-115–117 | Existing native OHLCV engine in `engines/quant-core` | `238ee1dd` baseline | Baseline native parity passed | Expanded primitives, performance/risk contracts and Python interoperability |
| StrategyCore KAN-94, KAN-118–121 | Submission-time spread rule and offline immutable experiment comparison in `mbo-strategy.mjs`, `mbo-experiments.mjs` and the scenario CLI | `bdd63b3` | Strategy skip, repeatable report and cutoff-matched comparison passed | Additional baseline strategies, execution schedules, benchmark and holdout evaluation |
| TradeScope KAN-95, KAN-122–124 | Existing synthetic Order Book Replay in `mbo-workbench.js` and `quant-lab.html` | `82b030f` | Initial desktop and mobile smoke passed | Stateful experiment configuration and comparison in workspace; private authorization boundary |
| Research Agent Desk KAN-96, KAN-125–126 | Existing general Agent Desk on baseline | `238ee1dd` baseline | Quantitative workflow acceptance pending | Bounded experiment execution, adversarial checking and evidence-backed research reports |

Fixture evidence establishes engineering behavior in a bounded environment.
Licensed provider, large-scale, scientific, browser acceptance and release
qualification remain phase gates.
