#include "quant_core/series.hpp"

#include <charconv>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string_view>

namespace {
template <typename T>
T number(std::string_view token) {
    T value{};
    const auto end = token.data() + token.size();
    const auto result = std::from_chars(token.data(), end, value);
    if (result.ec != std::errc{} || result.ptr != end) throw std::invalid_argument("Invalid numeric field");
    return value;
}

void field(std::optional<double> value) {
    if (value && std::isfinite(*value)) std::cout << *value;
    else std::cout << "null";
}

template <typename T, typename Printer>
void array(const std::vector<std::optional<T>>& values, Printer print) {
    std::cout << '[';
    for (std::size_t i = 0; i < values.size(); ++i) {
        if (i) std::cout << ',';
        print(values[i]);
    }
    std::cout << ']';
}
}

int main(int argc, char** argv) {
    constexpr std::size_t max_values = 100000;
    if (argc == 2 && std::string_view(argv[1]) == "--capabilities") {
        std::cout << R"({"schemaVersion":1,"engine":"quant-core-cpp","engineVersion":")" << QUANT_CORE_VERSION
        << R"(","maxValues":100000,"maxWindow":4096,"maxWindowWork":10000000,"operations":["rollingStatistics","ewma","simpleReturns","quantile","lastSampleZscore"]})" << '\n';
        return 0;
    }
    try {
        if (argc != 4) throw std::invalid_argument("Expected WINDOW ALPHA PROBABILITY");
        const auto window = number<std::size_t>(argv[1]);
        const auto alpha = number<double>(argv[2]);
        const auto probability = number<double>(argv[3]);
        if (!window || window > 4096) throw std::invalid_argument("Window outside supported range");

        std::vector<double> values;
        char token[64];
        while (std::cin >> std::setw(sizeof(token)) >> token) {
            if (values.size() >= max_values || std::char_traits<char>::length(token) >= sizeof(token) - 1) {
                throw std::invalid_argument("Series input exceeds supported limits");
            }
            const std::string_view value(token);
            const double parsed = value == "null" ? std::numeric_limits<double>::quiet_NaN() : number<double>(value);
            if (value != "null" && !std::isfinite(parsed)) throw std::invalid_argument("Non-finite numeric field");
            values.push_back(parsed);
        }
        if (!std::cin.eof() || values.size() > 10000000 / window) throw std::invalid_argument("Series work exceeds supported limits");
        const auto rolling = quant_core::rolling_statistics(values, window);
        const auto ewma = quant_core::ewma(values, alpha);
        const auto returns = quant_core::simple_returns(values);
        const auto quantile = quant_core::linear_quantile(values, probability);
        const auto zscore = quant_core::last_sample_zscore(values);
        std::cout << std::setprecision(std::numeric_limits<double>::max_digits10)
                  << R"({"schemaVersion":1,"engine":"quant-core-cpp","rollingStatistics":)";
        array(rolling, [](const auto& stats) {
            if (!stats) { std::cout << "null"; return; }
            std::cout << R"({"mean":)";
            field(stats->mean);
            std::cout << R"(,"sampleVariance":)";
            field(stats->sample_variance);
            std::cout << '}';
        });
        std::cout << R"(,"ewma":)"; array(ewma, field);
        std::cout << R"(,"simpleReturns":)"; array(returns, field);
        std::cout << R"(,"quantile":)"; field(quantile);
        std::cout << R"(,"lastSampleZscore":)"; field(zscore);
        std::cout << "}\n";
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
