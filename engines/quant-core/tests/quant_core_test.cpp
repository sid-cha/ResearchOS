#include "quant_core/ohlcv.hpp"

#include <cassert>
#include <cmath>
#include <iostream>
#include <vector>

namespace {

const int64_t STEP_5M = 300000;
const int64_t BASE_TS = 1794321000000LL;

quant_core::OhlcvBar make_bar(int idx, double o, double h, double l, double c, double v = 1000.0) {
  return quant_core::OhlcvBar{BASE_TS + static_cast<int64_t>(idx) * STEP_5M, o, h, l, c, v};
}

void test_pattern_precedence() {
  std::vector<quant_core::OhlcvBar> bars = {
      make_bar(0, 105.0, 106.0, 99.0, 100.0),
      make_bar(1, 99.5, 106.0, 99.0, 105.5),
  };
  assert(quant_core::classify_candle_pattern(bars, 1, STEP_5M) == "Bullish engulfing");

  std::vector<quant_core::OhlcvBar> gapped = {
      make_bar(0, 105.0, 106.0, 99.0, 100.0),
      make_bar(2, 99.5, 106.0, 99.0, 105.5),  // gap!
  };
  assert(quant_core::classify_candle_pattern(gapped, 1, STEP_5M) == "Up candle");

  std::vector<quant_core::OhlcvBar> shapes = {
      make_bar(0, 100.0, 105.0, 95.0, 100.5),   // Doji
      make_bar(1, 104.0, 105.0, 95.0, 102.5),   // Hammer-shaped
  };
  assert(quant_core::classify_candle_pattern(shapes, 0, STEP_5M) == "Doji");
  assert(quant_core::classify_candle_pattern(shapes, 1, STEP_5M) == "Hammer-shaped");
}

void test_sma_and_missing_data() {
  std::vector<quant_core::OhlcvBar> bars = {
      make_bar(0, 10, 11, 9, 10),
      make_bar(1, 10, 12, 9, 20),
      make_bar(2, 10, 13, 9, 30),
      make_bar(3, 10, 14, 9, 40),
  };
  auto sma2 = quant_core::compute_sma(bars, 2);
  assert(sma2.size() == 4);
  assert(std::isnan(sma2[0]));
  assert(std::abs(sma2[1] - 15.0) < 1e-9);
  assert(std::abs(sma2[2] - 25.0) < 1e-9);
  assert(std::abs(sma2[3] - 35.0) < 1e-9);
}

void test_predictive_horizon_and_abstention() {
  std::vector<quant_core::OhlcvBar> bars;
  for (int i = 0; i < 120; ++i) {
    bool up = (i % 2 == 0);
    double o = 100.0 + (i % 5) * 0.1;
    double c = up ? o + 0.5 : o - 0.2;
    bars.push_back(make_bar(i, o, std::max(o, c) + 0.1, std::min(o, c) - 0.1, c));
  }
  auto res = quant_core::evaluate_predictive_horizon(bars, STEP_5M, 1, "Up candle", 5.0, 20);
  assert(res.n >= 20);
  assert(!res.abstained);
  assert(res.up + res.down + res.neutral == res.n);
  assert(res.up_ci95.valid && res.up_ci95.low <= res.up_rate && res.up_rate <= res.up_ci95.high);

  auto small = quant_core::evaluate_predictive_horizon(
      std::vector<quant_core::OhlcvBar>(bars.begin(), bars.begin() + 10),
      STEP_5M, 1, "Up candle", 5.0, 20);
  assert(small.abstained);
}

}  // namespace

int main() {
  test_pattern_precedence();
  test_sma_and_missing_data();
  test_predictive_horizon_and_abstention();
  std::cout << "All quant_core_test checks passed.\n";
  return 0;
}
