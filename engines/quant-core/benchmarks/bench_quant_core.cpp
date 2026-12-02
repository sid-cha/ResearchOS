#include "quant_core/ohlcv.hpp"

#include <chrono>
#include <iostream>
#include <vector>

int main() {
  const std::size_t N = 1000000;
  const int64_t STEP_5M = 300000;
  const int64_t BASE_TS = 1794321000000LL;

  std::vector<quant_core::OhlcvBar> bars;
  bars.reserve(N);
  for (std::size_t i = 0; i < N; ++i) {
    const double o = 100.0 + static_cast<double>(i % 50) * 0.1;
    const double c = (i % 2 == 0) ? (o + 0.3) : (o - 0.15);
    bars.push_back(quant_core::OhlcvBar{
        BASE_TS + static_cast<int64_t>(i) * STEP_5M,
        o,
        std::max(o, c) + 0.1,
        std::min(o, c) - 0.1,
        c,
        1000.0 + static_cast<double>(i % 100)});
  }

  auto t0 = std::chrono::steady_clock::now();
  auto sma20 = quant_core::compute_sma(bars, 20);
  auto sma50 = quant_core::compute_sma(bars, 50);
  auto t1 = std::chrono::steady_clock::now();

  std::size_t up_count = 0;
  auto t2 = std::chrono::steady_clock::now();
  for (std::size_t i = 0; i < N; ++i) {
    if (quant_core::classify_candle_pattern(bars, i, STEP_5M) == "Up candle") {
      ++up_count;
    }
  }
  auto t3 = std::chrono::steady_clock::now();

  const double sma_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
  const double cls_ms = std::chrono::duration<double, std::milli>(t3 - t2).count();

  std::cout << "QuantCore Benchmark (N=" << N << " bars)\n"
            << "  SMA20 + SMA50: " << sma_ms << " ms (last sma50=" << sma50.back() << ")\n"
            << "  Pattern classify: " << cls_ms << " ms (up_count=" << up_count << ")\n";
  return (sma20.size() == N) ? 0 : 1;
}
