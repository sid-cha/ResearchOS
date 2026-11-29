# QuantCore v0.1 Benchmark Report

**Date:** 2026-11-29  
**Engine:** `engines/quant-core` (C++ library + CLI)  
**Environment:** Windows (MinGW `g++.exe (MinGW.org GCC-6.3.0-1) 6.3.0`, `-std=c++14 -O2 -Wall -Wextra`)  
**Executable:** `engines/quant-core/build/bench_quant_core.exe`

## Workload & Methodology

- **Synthetic bar series:** `N = 1,000,000` contiguous 5-minute `OhlcvBar` structs in contiguous `std::vector<OhlcvBar>` memory.
- **Timing:** `std::chrono::steady_clock` around each kernel without I/O.
- **Kernels measured:**
  1. `compute_sma(bars, 20)` + `compute_sma(bars, 50)` (O(N) sliding window with NaN validation)
  2. `classify_candle_pattern(bars, i, 300000)` across all `1,000,000` bars (2-bar contiguous engulfing precedence + single-bar geometry)

## Measured Results

| Workload | Bars | Elapsed Time | Output Verification |
|---|---:|---:|---|
| `SMA20 + SMA50` | 1,000,000 | **13.742 ms** | `last sma50 = 102.525` |
| `Pattern classify` | 1,000,000 | **112.054 ms** | `up_count = 500000` |

## Cross-Language Parity

Verified via `apps/tradescope/tests/quant-core-parity.test.mjs` against `apps/tradescope/lib/predictive-baseline.mjs` on 240-bar intraday series with injected discontinuities (`2/2` tests passing, `0` skipped when `quant_core_cli.exe` is built; automatic `js-reference` fallback when binary is absent or disabled).

## TradeScope predictive API

Run the loopback benchmark from the repository root after building QuantCore.
Set `QUANT_CORE_CLI_PATH` if the CLI is outside the default build directory.

```sh
node apps/tradescope/scripts/benchmark-predictive.mjs 1000 20
```

Arguments set the number of synthetic five-minute bars and measured iterations
per mode. Both modes use the real predictive HTTP handler, normalization,
walk-forward evaluation and JSON encoding/decoding. Each cache miss is followed
by a cache hit. The native adapter currently computes the JS result as well as
invoking the C++ executable, so this measures the cost of that whole path. The
script reports p50, p95, serial throughput and runtime metadata. It uses an
in-memory source fixture and excludes vendor network latency.
