#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace quant_core {

struct OhlcvBar {
  int64_t timestamp_ms = 0;
  double open = 0.0;
  double high = 0.0;
  double low = 0.0;
  double close = 0.0;
  double volume = 0.0;
};

struct WilsonInterval {
  bool valid = false;
  double low = 0.0;
  double high = 0.0;
};

struct PredictiveHorizonSummary {
  int horizon = 0;
  int n = 0;
  int up = 0;
  int down = 0;
  int neutral = 0;
  bool abstained = true;
  double up_rate = 0.0;
  double down_rate = 0.0;
  double neutral_rate = 0.0;
  WilsonInterval up_ci95{};
  WilsonInterval down_ci95{};
  int unconditional_n = 0;
  double unconditional_up_rate = 0.0;
};

bool is_valid_bar(const OhlcvBar& bar);
bool is_contiguous_bar(const OhlcvBar& prev, const OhlcvBar& curr, int64_t step_ms);

/**
 * Uniform candle pattern classifier matching TradeScope JS precedence:
 * 1) Contiguous 2-bar engulfing (Bullish / Bearish engulfing)
 * 2) Single-bar geometry (Doji, Hammer-shaped, Shooting-star-shaped, Up/Down candle)
 */
std::string classify_candle_pattern(const std::vector<OhlcvBar>& bars, std::size_t index, int64_t step_ms);

/**
 * Simple Moving Average over bar closes.
 * Returns NaN for indices where i + 1 < period or any bar in the window is invalid.
 */
std::vector<double> compute_sma(const std::vector<OhlcvBar>& bars, std::size_t period);

/**
 * Wilson 95% (z=1.96) confidence interval for a binomial proportion.
 */
WilsonInterval wilson_interval(int successes, int total, double z = 1.96);

/**
 * Evaluate conditional non-overlapping forward-close outcomes for horizon h (1..5),
 * excluding the current observation (last bar).
 */
PredictiveHorizonSummary evaluate_predictive_horizon(
    const std::vector<OhlcvBar>& bars,
    int64_t step_ms,
    int horizon,
    const std::string& target_pattern,
    double neutral_band_bps = 5.0,
    int min_samples = 20);

}  // namespace quant_core
