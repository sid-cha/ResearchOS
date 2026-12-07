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

## Current coverage

The [implementation register](RESEARCHOS_IMPLEMENTATION_REGISTER.md) records completed increments, source files, checks and remaining Jira scope across the eight epics. Engineering checks run throughout development. Authorized provider, large-scale, scientific, browser acceptance and release qualification follow in the consolidated validation phase.

## Stateful offline experiments

With MarketCore built, run the scenario CLI from `apps/tradescope`. It accepts an
explicit submission schedule and uses the first observed event at or after each
hypothetical arrival. The optional spread rule only sees the book at submission.

```sh
node scripts/mbo-scenario.mjs <<'JSON'
{"initialCashTicks":"10000000","orders":[{"sequence":11,"side":"buy","quantity":10,"maxSpreadTicks":2,"feeBps":5},{"sequence":16,"side":"sell","quantity":10,"latencyNs":"1"}]}
JSON
```

Cash and P&L use decimal strings in tick × quantity units. The journal records
execution, skipped and expired orders, fees, cash and positions. Each order
sweeps displayed liquidity once. Simulated consumption is reserved until reset
without modifying historical depth. The model uses long-only positions and the
final eligible best bid as a mark. A synthetic scenario can also include a single passive order. Open positions remain hypothetical at the cutoff.

Pass `PRIVATE_ROOT DATASET_ID` to replay a verified local operator import. Use
`--save EXPERIMENT_ROOT` before those arguments to save an immutable report in
an operator-only directory outside the checkout. For synthetic data, omit the
dataset arguments. Use `--list EXPERIMENT_ROOT` and `--show EXPERIMENT_ROOT EXPERIMENT_ID` to retrieve verified runs. Use `--reproduce EXPERIMENT_ROOT EXPERIMENT_ID [PRIVATE_DATASET_ROOT]` to rerun with the same dataset and engine version, then compare the complete report digest. Older reports with insufficient configuration or a different native version return an explicit status. Use `--compare EXPERIMENT_ROOT BASE_ID CANDIDATE_ID` to
compare runs sharing dataset, cutoff, starting cash and assumptions. Private
reports can contain rights metadata and event-derived results. Keep them in the
same private trust boundary as the dataset.

See the [implementation register](RESEARCHOS_IMPLEMENTATION_REGISTER.md) for
canonical tickets, evidence and acceptance gaps.

The Order Book Replay page also accepts queued synthetic orders through the
selected event and exports the stateful report. Agent Desk adds a local
synthetic review with higher fees, added latency and an after-cutoff negative control.
Use **Open scenario in Agent Desk** to transfer an eligible synthetic scenario in the same tab. Agent Desk checks the rebuilt input fingerprint before it runs challenges. Local operators can reopen saved evidence and record an explicit research decision.
Private market data and private market experiment reports use the CLI.

The native QuantCore series API uses complete trailing windows, sample
variance and covariance with denominator n − 1, linear quantiles, and
price-to-price simple returns. Non-finite observations invalidate their
windows and reset EWMA. Constant series have no correlation or z-score.
Rolling statistics rescan each window, so performance work needs measured
workloads. The existing OHLCV API stays compatible.

### Fixed-time execution and saved browser runs

A scenario can specify a `schedule` in place of explicit `orders`, for example
`{"startSequence":11,"side":"buy","quantity":10,"slices":3,"intervalNs":"2000000000"}`.
Both forms use the same simulator. Each slice releases at the first observed
event at or after its due time. A gap can prevent a simulated fill, and the
report separately identifies quantity still unscheduled at the cutoff. The
synthetic workspace offers the same schedule through the order controls.

Save up to eight reports in the current browser tab. Reload the tab to reopen
them, or select a baseline and candidate to compare cash, position, P&L,
net fees, filled shares and checkpoint drawdown. The shortfall difference
requires the same submission benchmark, side, planned shares and filled shares.
The equity view marks observed execution checkpoints and the final event. It withholds
drawdown if an open position has an unavailable mark.
A comparison requires the same dataset, cutoff, starting cash and execution
assumptions. Use JSON download for durable exports. The private experiment
store remains CLI-only.

### Native series bridge

After building QuantCore, inspect capabilities with
`python apps/ml/native_quant_series.py` or time a local synthetic batch with
`python apps/ml/native_quant_series.py --benchmark 10000`. Set
`QUANT_SERIES_CLI_PATH` when the binary is outside the standard build directory.
The benchmark covers Python encoding, native computation and JSON decoding.
`analyze_series` accepts finite samples and explicit missing values. The
versioned result uses null for unavailable metrics. The trades and risk reports
also publish a separate versioned metric-conventions object with return basis,
sample count, horizon and methodology.


### Daily strategy benchmarks

Quant Lab compares its training-selected moving average rule with a fixed SMA,
configurable momentum, a prior-window z-score mean-reversion rule, buy and hold,
and no trade. Fixed rules start flat and use the same holdout dates and assumed
one-way costs. Signals at one close execute at the next close. The analysis
uses the price-return basis identified in the report.

Choose **Replay with cost and bootstrap checks** to reprice the realized strategy path at several cost assumptions and compute a paired moving-block interval for annualized arithmetic excess return versus buy and hold. Both return paths use the same holdout dates. The same sampled blocks preserve overlap between the strategy and benchmark. The report records the seed, block length, sample count, generator and 95% interval. Thin samples withhold the interval. The interval describes the observed holdout and is conditional on its fitted strategy path.

### Passive orders and fill-or-kill

The stateful workbench can queue up to eight synthetic passive orders in one scenario, with optional sweeps. Each active order reserves its share of cash or inventory. The first eligible order at a side and price has exclusive use of that level until it finishes or cancels. This avoids allocating the same displayed execution evidence to multiple hypothetical orders. Results preserve each order’s lifecycle and a shared closing portfolio.

In **Order Book Replay**, open **Study a synthetic passive order**. Choose an
observed submission event, use the replay selector as the cutoff, and enter a
limit at a displayed level. Latency is applied before admission. A marketable
limit is rejected. The queue study starts behind all displayed orders at that
price. Quantity reductions and unchanged-priority replacements adjust the
shares ahead. Only executions against later orders at the same price can
produce a hypothetical fill once the shares ahead reach zero. A gap, reset or
explicit cancellation stops the remainder, and the JSON export records event
sequences, timestamps, fees and assumptions. This is an isolated study of the
bundled synthetic feed. Supply starting cash and any opening shares and basis to record its portfolio ledger.

For immediate sweeps and stateful scenarios, select **Fill or kill** to require
the entire quantity from available displayed depth at arrival. An incomplete
fill carries no fee, cash change or reserved depth. IOC remains the default.
The simulation uses observed prices and an explicit estimated fee. Venue-specific
queue and fee calibration remain pending.

### Checkpoints, costs and evidence

MarketCore supports versioned checkpoint restore with a caller-controlled dataset
boundary. The synthetic replay API only resumes from frames
already reconstructed from the same bundled fixture. Restore preserves
price-time priority and invalidates state at subsequent gaps. Use
`bench_market_core 10000 1000` to measure a synthetic workload with 20,000
add/execute events and 1,000 resting orders. The JSON records engine version,
compiler, phase timing, percentile latency and process peak RSS where available.
Timing includes instrumentation and is scoped to this run.

Snapshot orders can apply commission, an explicit rebate and an adverse
simulated price offset in ticks. The offset must still respect the order's
limit and never changes historical liquidity. Passive studies optionally
reserve the full order against starting cash or shares and use the shared FIFO
ledger for partial fills. Commission rounds up and rebates round down once on
aggregate notional.

Synthetic scenario and passive reports include a versioned experiment identity.
The input hash covers the manifest fingerprint, selected cutoff, normalized
inputs, method version and reported native engine version. From the repository
root, pipe an export to `python apps/ml/verify_mbo_experiment.py` to verify those
inputs independently of Node. Keep private reports and fingerprints local.

### Liquidity windows

Microprice is the bid plus the spread times the fraction of displayed best-quote
quantity on the bid. Depth imbalance uses the configured number of price levels
per side. Order flow imbalance uses changes in best displayed bid and ask price
and size, summed across an unbroken window of eligible two-sided quotes.
Execution rates use observed contiguous transitions and elapsed event time.

Retrospective markouts are separate from strategy inputs. A markout uses the
midpoint a fixed number of events after a recorded execution, subject to the
selected cutoff and uninterrupted book state. Positive values favor the
historical resting side. Missing marks, gaps and resets leave samples
ineligible. Browser replay uses bundled synthetic fixtures. **Download quote and depth** exports observations derived from the selected frame without individual orders or queue metadata.


### Volume schedules and inventory-target quoting

The schedule can weight slices using a declared volume curve whose known sequence is at or before submission. A participation cap uses execution volume actually observed through each release and resets its available capacity at a gap or explicit reset. Outputs disclose held-back and unfilled shares separately and measure signed shortfall against the submission midpoint for filled shares plus net fees.

The inventory-target study uses an eligible two-sided submission quote to post up to one buy or sell toward a specified share target. The quantity cap, latency and available funds or shares constrain admission. The study abstains when inventory already meets the target or the quote fails its eligibility rule. Fills follow the bounded synthetic passive model.

### Benchmark-relative risk

In **Market Hub → Watchlists → Portfolio risk**, choose an optional benchmark from the holdings and a 5–252 session window. The report includes the latest rolling beta, correlation, annualized volatility and annualized tracking error. Downloads contain up to 64 complete trailing windows. Both return series use the same eligible sessions and the declared price/total return basis. The report labels the C++ engine or NumPy reference fallback. A constant benchmark leaves beta and correlation unavailable.

### Private source and partition audits

The [private import decision](decisions/PRIVATE_MBO_IMPORT.md) covers source-byte verification, versioned receive clocks, Parquet queries and per-partition MarketCore audit. Private files and output remain operator-only. Receive-clock diagnostics preserve timestamps and identify coverage gaps without assuming the exchange and receiver clocks are synchronized.
