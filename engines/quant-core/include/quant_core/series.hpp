#pragma once

#include <cstddef>
#include <optional>
#include <span>
#include <vector>

namespace quant_core {

struct WindowStatistics {
    double mean;
    std::optional<double> sample_variance;
    std::optional<double> sample_covariance;
    std::optional<double> correlation;
    std::optional<double> paired_sample_variance;
};

// Missing or non-finite values invalidate the window. A second series must
// align observation for observation. Sample moments use n - 1.
std::optional<WindowStatistics> summarize_window(
    std::span<const double> values, std::span<const double> paired = {});

// Full trailing windows only. The empty slots precede the first full window
// or correspond to a window containing a missing or non-finite observation.
std::vector<std::optional<WindowStatistics>> rolling_statistics(
    std::span<const double> values, std::size_t window);
std::vector<std::optional<WindowStatistics>> rolling_paired_statistics(
    std::span<const double> values, std::span<const double> paired, std::size_t window);

std::optional<double> linear_quantile(std::span<const double> values, double probability);
std::vector<std::optional<double>> ewma(std::span<const double> values, double alpha);
std::vector<std::optional<double>> simple_returns(std::span<const double> positive_prices);
std::optional<double> last_sample_zscore(std::span<const double> values);

}  // namespace quant_core
