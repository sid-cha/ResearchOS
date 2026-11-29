#include "quant_core/ohlcv.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace quant_core {

namespace {

double round4(double v) {
  return std::round(v * 10000.0) / 10000.0;
}

}  // namespace

bool is_valid_bar(const OhlcvBar& bar) {
  if (!std::isfinite(bar.open) || !std::isfinite(bar.high) ||
      !std::isfinite(bar.low) || !std::isfinite(bar.close) ||
      !std::isfinite(bar.volume)) {
    return false;
  }
  const double min_oc = std::min(bar.open, bar.close);
  const double max_oc = std::max(bar.open, bar.close);
  if (bar.open <= 0.0 || bar.high <= 0.0 || bar.low <= 0.0 || bar.close <= 0.0) {
    return false;
  }
  if (bar.low > min_oc || bar.high < max_oc || bar.high < bar.low || bar.volume < 0.0) {
    return false;
  }
  return true;
}

bool is_contiguous_bar(const OhlcvBar& prev, const OhlcvBar& curr, int64_t step_ms) {
  if (step_ms <= 0) return false;
  return (curr.timestamp_ms - prev.timestamp_ms) == step_ms;
}

std::string classify_candle_pattern(const std::vector<OhlcvBar>& bars, std::size_t index, int64_t step_ms) {
  if (index >= bars.size() || !is_valid_bar(bars[index])) {
    return "";
  }
  const OhlcvBar& curr = bars[index];
  if (index > 0 && is_valid_bar(bars[index - 1]) && is_contiguous_bar(bars[index - 1], curr, step_ms)) {
    const OhlcvBar& prev = bars[index - 1];
    if (prev.close < prev.open && curr.close > curr.open &&
        curr.open <= prev.close && curr.close >= prev.open) {
      return "Bullish engulfing";
    }
    if (prev.close > prev.open && curr.close < curr.open &&
        curr.open >= prev.close && curr.close <= prev.open) {
      return "Bearish engulfing";
    }
  }
  const double range = curr.high - curr.low;
  const double body = std::abs(curr.close - curr.open);
  if (range == 0.0 || body <= range * 0.1) {
    return "Doji";
  }
  const double min_oc = std::min(curr.open, curr.close);
  const double max_oc = std::max(curr.open, curr.close);
  if ((min_oc - curr.low) >= 2.0 * body && (curr.high - max_oc) <= body) {
    return "Hammer-shaped";
  }
  if ((curr.high - max_oc) >= 2.0 * body && (min_oc - curr.low) <= body) {
    return "Shooting-star-shaped";
  }
  return (curr.close > curr.open) ? "Up candle" : "Down candle";
}

std::vector<double> compute_sma(const std::vector<OhlcvBar>& bars, std::size_t period) {
  const double nan_val = std::numeric_limits<double>::quiet_NaN();
  std::vector<double> out(bars.size(), nan_val);
  if (period == 0 || bars.size() < period) {
    return out;
  }
  double running_sum = 0.0;
  std::size_t invalid_in_window = 0;
  for (std::size_t i = 0; i < bars.size(); ++i) {
    if (std::isfinite(bars[i].close)) {
      running_sum += bars[i].close;
    } else {
      invalid_in_window++;
    }
    if (i >= period) {
      if (std::isfinite(bars[i - period].close)) {
        running_sum -= bars[i - period].close;
      } else {
        invalid_in_window--;
      }
    }
    if (i + 1 >= period && invalid_in_window == 0) {
      out[i] = running_sum / static_cast<double>(period);
    }
  }
  return out;
}

WilsonInterval wilson_interval(int successes, int total, double z) {
  WilsonInterval result{};
  if (total <= 0 || successes < 0 || successes > total) {
    return result;
  }
  const double n = static_cast<double>(total);
  const double p = static_cast<double>(successes) / n;
  const double z2 = z * z;
  const double denom = 1.0 + z2 / n;
  const double center = (p + z2 / (2.0 * n)) / denom;
  const double half = (z * std::sqrt((p * (1.0 - p) + z2 / (4.0 * n)) / n)) / denom;
  result.valid = true;
  result.low = std::max(0.0, round4(center - half));
  result.high = std::min(1.0, round4(center + half));
  return result;
}

PredictiveHorizonSummary evaluate_predictive_horizon(
    const std::vector<OhlcvBar>& bars,
    int64_t step_ms,
    int horizon,
    const std::string& target_pattern,
    double neutral_band_bps,
    int min_samples) {
  PredictiveHorizonSummary summary{};
  summary.horizon = horizon;
  if (horizon <= 0 || bars.size() < 3 || step_ms <= 0) {
    summary.abstained = true;
    return summary;
  }
  const double band_ratio = neutral_band_bps / 10000.0;
  const std::size_t end_limit = bars.size() - 1;  // exclude current observation
  const std::size_t h = static_cast<std::size_t>(horizon);

  for (std::size_t i = 1; i + h < end_limit;) {
    if (!is_contiguous_bar(bars[i - 1], bars[i], step_ms)) {
      ++i;
      continue;
    }
    bool all_contiguous = true;
    for (std::size_t j = 0; j < h; ++j) {
      if (!is_contiguous_bar(bars[i + j], bars[i + j + 1], step_ms)) {
        all_contiguous = false;
        break;
      }
    }
    if (!all_contiguous) {
      ++i;
      continue;
    }
    if (classify_candle_pattern(bars, i, step_ms) == target_pattern) {
      const double ret = (bars[i + h].close / bars[i].close) - 1.0;
      summary.n++;
      if (ret > band_ratio) {
        summary.up++;
      } else if (ret < -band_ratio) {
        summary.down++;
      } else {
        summary.neutral++;
      }
      i += h + 2;
    } else {
      ++i;
    }
  }

  int uncond_up = 0;
  for (std::size_t i = 1; i + h < end_limit;) {
    if (!is_contiguous_bar(bars[i - 1], bars[i], step_ms)) {
      ++i;
      continue;
    }
    bool all_contiguous = true;
    for (std::size_t j = 0; j < h; ++j) {
      if (!is_contiguous_bar(bars[i + j], bars[i + j + 1], step_ms)) {
        all_contiguous = false;
        break;
      }
    }
    if (!all_contiguous) {
      ++i;
      continue;
    }
    const double ret = (bars[i + h].close / bars[i].close) - 1.0;
    summary.unconditional_n++;
    if (ret > band_ratio) {
      uncond_up++;
    }
    i += h + 1;
  }

  summary.abstained = (summary.n < min_samples);
  if (summary.n > 0) {
    const double nf = static_cast<double>(summary.n);
    summary.up_rate = round4(static_cast<double>(summary.up) / nf);
    summary.down_rate = round4(static_cast<double>(summary.down) / nf);
    summary.neutral_rate = round4(static_cast<double>(summary.neutral) / nf);
    summary.up_ci95 = wilson_interval(summary.up, summary.n);
    summary.down_ci95 = wilson_interval(summary.down, summary.n);
  }
  if (summary.unconditional_n > 0) {
    summary.unconditional_up_rate = round4(
        static_cast<double>(uncond_up) / static_cast<double>(summary.unconditional_n));
  }
  return summary;
}

}  // namespace quant_core
