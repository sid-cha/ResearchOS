#include "market_core/order_book.hpp"

#include <algorithm>
#include <charconv>
#include <chrono>
#include <iostream>
#include <stdexcept>
#include <string_view>
#if defined(__linux__) || defined(__APPLE__)
#include <sys/resource.h>
#endif

namespace {
using namespace market_core;
using Clock = std::chrono::steady_clock;

int argument(std::string_view token, int low, int high) {
    int value = 0;
    const auto end = token.data() + token.size();
    const auto result = std::from_chars(token.data(), end, value);
    if (result.ec != std::errc{} || result.ptr != end || value < low || value > high) {
        throw std::invalid_argument("Argument is out of range");
    }
    return value;
}

void peak_memory() {
#if defined(__linux__) || defined(__APPLE__)
    rusage usage{};
    if (getrusage(RUSAGE_SELF, &usage) == 0) {
#if defined(__APPLE__)
        std::cout << usage.ru_maxrss;
#else
        std::cout << static_cast<long long>(usage.ru_maxrss) * 1024;
#endif
        return;
    }
#endif
    std::cout << "null";
}

const char* platform() {
#if defined(__linux__)
    return "linux";
#elif defined(__APPLE__)
    return "macos";
#elif defined(_WIN32)
    return "windows";
#else
    return "other";
#endif
}
}

int main(int argc, char** argv) {
    try {
        if (argc > 3) throw std::invalid_argument("Usage: bench_market_core [EVENT_PAIRS] [RESTING_ORDERS]");
        const int pairs = argc > 1 ? argument(argv[1], 1, 1000000) : 100000;
        const int depth = argc > 2 ? argument(argv[2], 1, 100000) : 10000;
        OrderBook book;
        std::int64_t sequence = 1;
        book.apply({sequence, sequence, Action::reset, {}, Side::bid, 0, 0});
        for (int i = 0; i < depth; ++i) {
            ++sequence;
            const auto side = i % 2 ? Side::ask : Side::bid;
            const auto price = side == Side::ask ? 10100 + i % 100 : 10000 - i % 100;
            book.apply({sequence, sequence, Action::add, std::to_string(sequence), side, price, 10});
        }

        std::vector<std::int64_t> timings;
        timings.reserve(static_cast<std::size_t>(pairs) * 2);
        const auto process = [&](const Event& event) {
            const auto start = Clock::now();
            book.apply(event);
            timings.push_back(std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - start).count());
        };
        const auto start = Clock::now();
        for (int i = 0; i < pairs; ++i) {
            const auto id = std::to_string(++sequence);
            process({sequence, sequence, Action::add, id, Side::ask, 10100, 12});
            ++sequence;
            process({sequence, sequence, Action::execute, id, Side::ask, 0, 12});
        }
        const double elapsed = std::chrono::duration<double>(Clock::now() - start).count();
        std::sort(timings.begin(), timings.end());
        const auto percentile = [&](std::size_t percent) {
            return timings[(timings.size() * percent + 99) / 100 - 1];
        };
        const auto state = book.snapshot();
        std::size_t remaining = 0;
        for (const auto& level : state.bids) remaining += level.orders.size();
        for (const auto& level : state.asks) remaining += level.orders.size();
        if (remaining != static_cast<std::size_t>(depth)) throw std::runtime_error("Unexpected benchmark closing depth");
        std::cout << R"({"schemaVersion":1,"workload":"synthetic-add-execute-v1","engineVersion":")"
                  << MARKET_CORE_VERSION << R"(","compiler":")" << MARKET_CORE_COMPILER
                  << R"(","platform":")" << platform()
#ifdef NDEBUG
                  << R"(","assertions":false)"
#else
                  << R"(","assertions":true)"
#endif
                  << R"(,"events":)" << timings.size() << R"(,"restingOrders":)" << depth
                  << R"(,"elapsedSeconds":)" << elapsed
                  << R"(,"eventsPerSecond":)" << (elapsed > 0 ? timings.size() / elapsed : 0)
                  << R"(,"p50Nanoseconds":)" << percentile(50)
                  << R"(,"p95Nanoseconds":)" << percentile(95)
                  << R"(,"p99Nanoseconds":)" << percentile(99)
                  << R"(,"processPeakRssBytes":)";
        peak_memory();
        std::cout << "}\n";
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
