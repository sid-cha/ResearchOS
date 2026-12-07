#include "quant_core/ohlcv.hpp"

#include <cstdlib>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

// Lightweight CLI reading space-separated OHLCV bars from stdin:
// First line: <step_ms> <neutral_band_bps> <min_samples>
// Subsequent lines: <timestamp_ms> <open> <high> <low> <close> <volume>
// Emits JSON summary for latestPattern and horizons T+1..T+5.
int main(int argc, char** argv) {
  if (argc == 2 && std::string(argv[1]) == "--capabilities") {
    std::cout << R"({"schemaVersion":1,"engine":"quant-core-cpp","engineVersion":")"
              << QUANT_CORE_VERSION << R"(","protocolVersion":1,"feature":"ohlcv-predictive-baseline"})" << '\n';
    return 0;
  }
  if (argc != 1) return 1;
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);

  std::string header;
  if (!std::getline(std::cin, header)) {
    std::cerr << "Missing header line\n";
    return 1;
  }
  std::istringstream hs(header);
  int64_t step_ms = 300000;
  double neutral_band_bps = 5.0;
  int min_samples = 20;
  if (!(hs >> step_ms >> neutral_band_bps >> min_samples)) {
    std::cerr << "Invalid header line\n";
    return 1;
  }

  std::vector<quant_core::OhlcvBar> bars;
  std::string line;
  while (std::getline(std::cin, line)) {
    if (line.empty()) continue;
    std::istringstream ls(line);
    quant_core::OhlcvBar bar{};
    if (ls >> bar.timestamp_ms >> bar.open >> bar.high >> bar.low >> bar.close >> bar.volume) {
      bars.push_back(bar);
    }
  }

  if (bars.size() < 2) {
    std::cout << "{\"abstained\":true,\"latestPattern\":null,\"horizons\":[]}\n";
    return 0;
  }

  const std::string pattern = quant_core::classify_candle_pattern(bars, bars.size() - 1, step_ms);
  std::cout << "{\"latestPattern\":\"" << pattern << "\",\"horizons\":[";
  for (int h = 1; h <= 5; ++h) {
    const auto res = quant_core::evaluate_predictive_horizon(
        bars, step_ms, h, pattern, neutral_band_bps, min_samples);
    if (h > 1) std::cout << ",";
    std::cout << "{\"horizon\":" << res.horizon
              << ",\"n\":" << res.n
              << ",\"up\":" << res.up
              << ",\"down\":" << res.down
              << ",\"neutral\":" << res.neutral
              << ",\"abstained\":" << (res.abstained ? "true" : "false")
              << ",\"upRate\":" << res.up_rate
              << ",\"downRate\":" << res.down_rate
              << ",\"neutralRate\":" << res.neutral_rate
              << ",\"unconditionalN\":" << res.unconditional_n
              << ",\"unconditionalUpRate\":" << res.unconditional_up_rate
              << "}";
  }
  std::cout << "]}\n";
  return 0;
}
