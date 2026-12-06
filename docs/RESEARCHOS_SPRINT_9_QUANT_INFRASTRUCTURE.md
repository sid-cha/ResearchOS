# ResearchOS Sprint 9 quantitative infrastructure

[Draft PR #25](https://github.com/sid-cha/ResearchOS/pull/25) is the cumulative development PR. It starts from [main at `238ee1dd`](https://github.com/sid-cha/ResearchOS/commit/238ee1dd3441798199adfccb40d9141ae6d3fd1a), which includes the responsive workspaces from PR #23 and the head of the closed PR #22. The baseline and route registry are available separately from the infrastructure development work. [Baseline audit](../apps/tradescope/docs/SPRINT_9_BASELINE.md) · [Feature registry](../apps/tradescope/docs/FEATURE_REGISTRY.md)

## Order book replay and execution experiment

Build the C++ engine from the repository root with a C++20 toolchain and CMake.

```sh
cmake -S engines/market-core -B engines/market-core/build -DCMAKE_BUILD_TYPE=Debug
cmake --build engines/market-core/build --config Debug
ctest --test-dir engines/market-core/build -C Debug --output-on-failure
```

Run `npm start` from `apps/tradescope`. Open **Markets → Intraday → Order Book Replay**, or open `/quant-lab.html?sequence=11#mbo-replay` on the running server. With a multi-configuration CMake build, point `MARKET_CORE_CLI_PATH` to the binary in `engines/market-core/build/Debug`. The static preview serves the page and assets. Replay requires the running Node backend and native engine.

1. Select or step through an event in the bundled synthetic dataset. The report records the session, instrument, selected sequence and nanosecond timestamp. The manifest checksum covers the canonical event list, and the manifest records the instrument and provenance separately.
2. Inspect the top of book, aggregated price levels and individual orders. Sequence 11 has a two-sided book. Sequence 12 is absent, so the book is unavailable from sequence 13 until the reset at 15. New orders after the reset reconstruct a fresh book.
3. Run a hypothetical buy or sell against the displayed opposite side. Choose a market or limit sweep and a fee in basis points. Set a maximum spread to run the same immediate-or-cancel experiment only when the selected quote satisfies the threshold.
4. Export the JSON report with input provenance, cutoff, book, metrics, strategy decision and hypothetical fills. The scenario uses one snapshot. Passive queue estimation, hidden liquidity, latency, market impact and live routing are outside this model.

The fixture and API represent one synthetic instrument and venue. Nanoseconds and order IDs are decimal strings. Trade quantities and prices in native ticks are bounded integers. The native book processes add, replace, cancel, execute and reset records with strict chronology. A gap clears the state until a new reset. Explicit native errors prevent the browser from displaying reconstructed liquidity when the engine is unavailable. [Dataset contract](../contracts/market-data/mbo-dataset.schema.json) · [Event contract](../contracts/market-data/mbo-event.schema.json) · [Synthetic fixture](../apps/tradescope/data/synthetic-mbo-v1.json)

## Cumulative development backlog

| Epic | Current increment | Next tickets |
| --- | --- | --- |
| Architecture consolidation | Feature registry, proposed architecture decisions, versioned replay data | Shared provider and engine capability contracts. Shared experiment IDs and storage interface. |
| DataCore | Validated synthetic dataset, event contract, event checksum and session metadata | Licensed venue adapter and rights metadata. Instrument aliases, session calendars, append-only manifests, Parquet persistence and local analytical queries. |
| MarketCore | Native reconstruction at an exact cutoff, price-time queues, depth, and gap/reset handling | Venue-specific event semantics. Snapshot restore and journals. Multi-instrument orchestration and measured benchmarks. |
| SimulationCore | Market or limit immediate-or-cancel sweep of displayed depth, fee calculation and unfilled quantity | Historical event clock with simulated order lifecycle. Latency, passive queue assumptions, cash and position ledger. |
| QuantCore expansion | Existing OHLCV engine and parity checks, with separate spread and imbalance in the replay report | Reusable microstructure windows, execution-cost and risk calculations, independent reference comparison. |
| StrategyCore | Maximum-spread execution rule at a chosen cutoff | Replay strategy across an event stream. Benchmarks, cost sensitivity, holdout periods and negative controls. |
| TradeScope workspaces | Order Book Replay with event stepping, depth, execution form and report export | Dataset and saved-experiment selection, comparing runs, and linked results in existing research workspaces. |
| Research agents | Existing TradeScope evidence tools | Dataset-scoped experiment execution, reproducibility report and adversarial checks. |

The next integrated increment is to import one authorized venue dataset and run the same replay against it with a reproducible manifest. Then extend simulation across events with cash and position accounting. Comprehensive provider, load, browser, scientific and release validation remain separate from build and critical invariants.
