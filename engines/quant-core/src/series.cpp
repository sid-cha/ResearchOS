#include "quant_core/series.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace quant_core {

std::optional<WindowStatistics> summarize_window(
    std::span<const double> values, std::span<const double> paired) {
    if (!paired.empty() && paired.size() != values.size()) {
        throw std::invalid_argument("Paired series must be aligned");
    }
    if (values.empty()) return std::nullopt;
    long double mean = 0, paired_mean = 0, variance = 0, paired_variance = 0, cross = 0;
    for (std::size_t i = 0; i < values.size(); ++i) {
        if (!std::isfinite(values[i]) || (!paired.empty() && !std::isfinite(paired[i]))) {
            return std::nullopt;
        }
        const auto delta = values[i] - mean;
        mean += delta / (i + 1);
        variance += delta * (values[i] - mean);
        if (!paired.empty()) {
            const auto paired_delta = paired[i] - paired_mean;
            paired_mean += paired_delta / (i + 1);
            paired_variance += paired_delta * (paired[i] - paired_mean);
            cross += delta * (paired[i] - paired_mean);
        }
    }
    WindowStatistics result{static_cast<double>(mean), {}, {}, {}, {}};
    if (!std::isfinite(result.mean)) return std::nullopt;
    if (values.size() == 1) return result;
    const auto divisor = values.size() - 1;
    const auto sample_variance = static_cast<double>(variance / divisor);
    if (std::isfinite(sample_variance) && sample_variance >= 0) result.sample_variance = sample_variance;
    if (!paired.empty()) {
        const auto sample_covariance = static_cast<double>(cross / divisor);
        const auto paired_sample_variance = static_cast<double>(paired_variance / divisor);
        if (std::isfinite(sample_covariance)) result.sample_covariance = sample_covariance;
        if (std::isfinite(paired_sample_variance) && paired_sample_variance >= 0) {
            result.paired_sample_variance = paired_sample_variance;
        }
        if (variance > 0 && paired_variance > 0 && std::isfinite(variance) &&
            std::isfinite(paired_variance) && std::isfinite(cross)) {
            result.correlation = static_cast<double>(
                std::clamp(cross / std::sqrt(variance) / std::sqrt(paired_variance), -1.0L, 1.0L));
        }
    }
    return result;
}

namespace {
std::vector<std::optional<WindowStatistics>> rolling(
    std::span<const double> values, std::span<const double> paired, std::size_t window) {
    if (!window) throw std::invalid_argument("Window must be positive");
    std::vector<std::optional<WindowStatistics>> result(values.size());
    for (std::size_t i = window; i <= values.size(); ++i) {
        result[i - 1] = summarize_window(values.subspan(i - window, window),
            paired.empty() ? paired : paired.subspan(i - window, window));
    }
    return result;
}
}

std::vector<std::optional<WindowStatistics>> rolling_statistics(
    std::span<const double> values, std::size_t window) {
    return rolling(values, {}, window);
}

std::vector<std::optional<WindowStatistics>> rolling_paired_statistics(
    std::span<const double> values, std::span<const double> paired, std::size_t window) {
    if (values.size() != paired.size()) throw std::invalid_argument("Paired series must be aligned");
    return rolling(values, paired, window);
}

std::optional<double> linear_quantile(std::span<const double> values, double probability) {
    if (!std::isfinite(probability) || probability < 0 || probability > 1) {
        throw std::invalid_argument("Probability must be between zero and one");
    }
    if (values.empty() || !std::ranges::all_of(values, [](double value) { return std::isfinite(value); })) {
        return std::nullopt;
    }
    std::vector<double> ordered(values.begin(), values.end());
    std::ranges::sort(ordered);
    const auto position = probability * (ordered.size() - 1);
    const auto lower = static_cast<std::size_t>(position);
    const auto upper = std::min(lower + 1, ordered.size() - 1);
    return std::lerp(ordered[lower], ordered[upper], position - lower);
}

std::vector<std::optional<double>> ewma(std::span<const double> values, double alpha) {
    if (!std::isfinite(alpha) || alpha <= 0 || alpha > 1) throw std::invalid_argument("Invalid EWMA alpha");
    std::vector<std::optional<double>> result(values.size());
    std::optional<double> prior;
    for (std::size_t i = 0; i < values.size(); ++i) {
        if (!std::isfinite(values[i])) prior.reset();
        else prior = prior ? std::lerp(*prior, values[i], alpha) : values[i];
        result[i] = prior;
    }
    return result;
}

std::vector<std::optional<double>> simple_returns(std::span<const double> prices) {
    std::vector<std::optional<double>> result(prices.size());
    for (std::size_t i = 1; i < prices.size(); ++i) {
        if (std::isfinite(prices[i - 1]) && std::isfinite(prices[i]) && prices[i - 1] > 0 && prices[i] > 0) {
            const auto change = prices[i] / prices[i - 1] - 1;
            if (std::isfinite(change)) result[i] = change;
        }
    }
    return result;
}

std::optional<double> last_sample_zscore(std::span<const double> values) {
    const auto result = summarize_window(values);
    if (!result || !result->sample_variance || *result->sample_variance <= 0 ||
        !std::isfinite(*result->sample_variance)) return std::nullopt;
    const auto score = (values.back() - result->mean) / std::sqrt(*result->sample_variance);
    return std::isfinite(score) ? std::optional{score} : std::nullopt;
}

}  // namespace quant_core
