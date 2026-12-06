#include "market_core/order_book.hpp"

#include <array>
#include <charconv>
#include <iostream>
#include <stdexcept>
#include <string_view>

namespace {

using namespace market_core;

constexpr std::int64_t max_sequence = 1'000'000'000;
constexpr std::size_t max_events = 4096;
constexpr std::size_t max_event_bytes = 128;
constexpr std::string_view absent = "-";

std::int64_t integer(std::string_view field) {
    std::int64_t number = 0;
    const auto parsed = std::from_chars(field.data(), field.data() + field.size(), number);
    if (parsed.ec != std::errc{} || parsed.ptr != field.data() + field.size() || number <= 0) {
        throw std::invalid_argument("Invalid positive integer");
    }
    return number;
}

std::array<std::string_view, 7> fields(std::string_view line) {
    std::array<std::string_view, 7> result;
    for (std::size_t index = 0; index < result.size() - 1; ++index) {
        auto delimiter = line.find('\t');
        if (delimiter == std::string_view::npos) {
            throw std::invalid_argument("Expected seven tab-separated fields");
        }
        result[index] = line.substr(0, delimiter);
        line.remove_prefix(delimiter + 1);
    }
    if (line.find('\t') != std::string_view::npos || line.empty()) {
        throw std::invalid_argument("Expected seven tab-separated fields");
    }
    result.back() = line;
    return result;
}

Action action_for(std::string_view action) {
    if (action == "reset") return Action::reset;
    if (action == "add") return Action::add;
    if (action == "replace") return Action::replace;
    if (action == "cancel") return Action::cancel;
    if (action == "execute") return Action::execute;
    throw std::invalid_argument("Unknown market event action");
}

Side side_for(std::string_view side) {
    if (side == "bid") return Side::bid;
    if (side == "ask") return Side::ask;
    throw std::invalid_argument("Unknown order side");
}

Event parse_event(const std::array<std::string_view, 7>& row, std::int64_t sequence) {
    auto action = action_for(row[2]);
    auto event_time = integer(row[1]);
    if (action == Action::reset) {
        if (row[3] != absent || row[4] != absent || row[5] != absent || row[6] != absent) {
            throw std::invalid_argument("Reset contains unexpected order fields");
        }
        return {sequence, event_time, action, {}, Side::bid, 0, 0};
    }
    if (action == Action::cancel || action == Action::execute) {
        if (row[4] != absent || row[5] != absent) {
            throw std::invalid_argument("Order reduction contains a side or price");
        }
        return {sequence, event_time, action, std::string(row[3]), Side::bid, 0, integer(row[6])};
    }
    return {sequence, event_time, action, std::string(row[3]), side_for(row[4]),
        integer(row[5]), integer(row[6])};
}

void print_levels(const std::vector<PriceLevel>& levels) {
    std::cout << '[';
    for (std::size_t level_index = 0; level_index < levels.size(); ++level_index) {
        if (level_index != 0) std::cout << ',';
        const auto& level = levels[level_index];
        std::cout << "{\"priceTicks\":" << level.price_ticks << ",\"quantity\":"
                  << level.quantity << ",\"orders\":[";
        for (std::size_t order_index = 0; order_index < level.orders.size(); ++order_index) {
            if (order_index != 0) std::cout << ',';
            const auto& order = level.orders[order_index];
            std::cout << "{\"orderId\":\"" << order.id << "\",\"quantity\":"
                      << order.quantity << '}';
        }
        std::cout << "]}";
    }
    std::cout << ']';
}

void print_snapshot(const Snapshot& snapshot) {
    std::cout << "{\"sequence\":" << snapshot.sequence << ",\"eventTimeNs\":\""
              << snapshot.event_time_ns << "\",\"status\":\""
              << (snapshot.ready ? "ready" : "awaiting_reset") << "\",\"bids\":";
    print_levels(snapshot.bids);
    std::cout << ",\"asks\":";
    print_levels(snapshot.asks);
    std::cout << "}\n";
}

}  // namespace

int main(int argc, char** argv) {
    try {
        const bool batch = argc >= 2 && std::string_view(argv[1]) == "--frames";
        const int first = batch ? 2 : 1;
        if (argc <= first || (!batch && argc != 2) || argc - first > 128) {
            throw std::invalid_argument("Usage: market_core_cli CUTOFF or --frames CUTOFF...");
        }
        std::vector<std::int64_t> cutoffs;
        for (int i = first; i < argc; ++i) {
            auto cutoff = integer(argv[i]);
            if (cutoff > max_sequence || (!cutoffs.empty() && cutoff <= cutoffs.back())) {
                throw std::invalid_argument("Cutoffs must be increasing and within range");
            }
            cutoffs.push_back(cutoff);
        }
        std::size_t frame = 0;
        OrderBook book;
        std::array<char, max_event_bytes + 2> buffer;
        std::size_t event_count = 0;
        while (std::cin.getline(buffer.data(), buffer.size())) {
            auto bytes = static_cast<std::size_t>(std::cin.gcount());
            std::string_view line(buffer.data(), bytes - (std::cin.eof() ? 0 : 1));
            if (!line.empty() && line.back() == '\r') line.remove_suffix(1);
            if (++event_count > max_events || line.size() > max_event_bytes) {
                throw std::invalid_argument("Market dataset exceeds CLI limits");
            }
            auto row = fields(line);
            auto sequence = integer(row[0]);
            if (sequence > cutoffs[frame]) break;
            book.apply(parse_event(row, sequence));
            if (sequence == cutoffs[frame]) {
                print_snapshot(book.snapshot());
                if (++frame == cutoffs.size()) return 0;
            }
        }
        if (std::cin.bad() || (std::cin.fail() && !std::cin.eof())) {
            throw std::invalid_argument("Market event exceeds CLI input limit or stream failed");
        }
        throw std::invalid_argument("Cutoff sequence is absent from the dataset");
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
