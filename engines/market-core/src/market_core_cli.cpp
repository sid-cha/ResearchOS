#include "market_core/order_book.hpp"

#include <algorithm>
#include <array>
#include <charconv>
#include <iostream>
#include <stdexcept>
#include <string_view>
#include <unordered_set>

namespace {

using namespace market_core;

constexpr std::int64_t max_sequence = 1'000'000'000;
constexpr std::size_t max_events = 4096;
constexpr std::size_t max_event_bytes = 128;
constexpr std::size_t max_partitions = 8;
constexpr std::string_view absent = "-";

std::int64_t integer(std::string_view field) {
    std::int64_t number = 0;
    const auto parsed = std::from_chars(field.data(), field.data() + field.size(), number);
    if (parsed.ec != std::errc{} || parsed.ptr != field.data() + field.size() || number <= 0) {
        throw std::invalid_argument("Invalid positive integer");
    }
    return number;
}

template<std::size_t Count>
std::array<std::string_view, Count> fields(std::string_view line) {
    std::array<std::string_view, Count> result;
    for (std::size_t index = 0; index < result.size() - 1; ++index) {
        auto delimiter = line.find('\t');
        if (delimiter == std::string_view::npos) {
            throw std::invalid_argument("Unexpected number of tab-separated fields");
        }
        result[index] = line.substr(0, delimiter);
        line.remove_prefix(delimiter + 1);
    }
    if (line.find('\t') != std::string_view::npos || line.empty()) {
        throw std::invalid_argument("Unexpected number of tab-separated fields");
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
              << (snapshot.ready ? "ready" : "awaiting_reset")
              << "\",\"engineVersion\":\"" << MARKET_CORE_VERSION << "\",\"bids\":";
    print_levels(snapshot.bids);
    std::cout << ",\"asks\":";
    print_levels(snapshot.asks);
    std::cout << "}\n";
}

using Line = std::array<char, max_event_bytes + 2>;

std::string_view read_line(Line& buffer) {
    if (!std::cin.getline(buffer.data(), buffer.size())) {
        if (std::cin.bad() || (std::cin.fail() && !std::cin.eof())) {
            throw std::invalid_argument("Market input exceeds line limit or stream failed");
        }
        return {};
    }
    const auto bytes = static_cast<std::size_t>(std::cin.gcount());
    std::string_view line(buffer.data(), bytes - (std::cin.eof() ? 0 : 1));
    if (!line.empty() && line.back() == '\r') line.remove_suffix(1);
    if (line.empty() || line.size() > max_event_bytes) throw std::invalid_argument("Invalid market input line");
    return line;
}

Snapshot read_checkpoint(Line& buffer) {
    const auto header = fields<5>(read_line(buffer));
    if (header[0] != "MBO-CHECKPOINT-1" || (header[3] != "ready" && header[3] != "awaiting_reset")) {
        throw std::invalid_argument("Unknown checkpoint format");
    }
    const auto count = header[4] == "0" ? 0 : integer(header[4]);
    if (count > static_cast<std::int64_t>(max_checkpoint_orders)) throw std::invalid_argument("Checkpoint order limit exceeded");
    Snapshot snapshot{integer(header[1]),integer(header[2]),header[3] == "ready",{},{}};
    for (std::int64_t i = 0; i < count; ++i) {
        const auto row = fields<4>(read_line(buffer));
        auto& levels = side_for(row[0]) == Side::bid ? snapshot.bids : snapshot.asks;
        const auto price = integer(row[1]);
        const auto quantity = integer(row[3]);
        if (quantity > max_sequence) throw std::invalid_argument("Checkpoint quantity out of range");
        if (levels.empty() || levels.back().price_ticks != price) levels.push_back({price,0,{}});
        levels.back().orders.push_back({std::string(row[2]),quantity});
        levels.back().quantity += quantity;
    }
    return snapshot;
}

std::string_view quote_state(const Snapshot& snapshot) {
    if (!snapshot.ready) return "awaiting-reset";
    if (snapshot.bids.empty() && snapshot.asks.empty()) return "empty";
    if (snapshot.bids.empty() || snapshot.asks.empty()) return "one-sided";
    const auto bid = snapshot.bids.front().price_ticks;
    const auto ask = snapshot.asks.front().price_ticks;
    if (bid > ask) return "crossed";
    if (bid == ask) return "locked";
    return "two-sided";
}

void replay_checkpoint_chain() {
    Line buffer;
    if (read_line(buffer) != "MBO-CHECKPOINT-CHAIN-1") {
        throw std::invalid_argument("Invalid checkpoint chain header");
    }
    OrderBook book;
    std::size_t partitions = 0;
    for (auto line = read_line(buffer); !line.empty(); line = read_line(buffer)) {
        const auto size = integer(line);
        if (size > static_cast<std::int64_t>(max_events) || ++partitions > 8192) {
            throw std::invalid_argument("Checkpoint chain partition limit");
        }
        for (std::int64_t i = 0; i < size; ++i) {
            const auto row = fields<7>(read_line(buffer));
            book.apply(parse_event(row, integer(row[0])));
        }
        print_snapshot(book.snapshot());
        std::cout.flush();
    }
    if (partitions == 0 || std::cin.bad() || (std::cin.fail() && !std::cin.eof())) {
        throw std::invalid_argument("Invalid checkpoint chain input");
    }
}

void audit_partitions() {
    Line buffer;
    const auto header = fields<2>(read_line(buffer));
    const auto count = integer(header[1]);
    if (header[0] != "MBO-PARTITION-AUDIT-1" || count > max_partitions) {
        throw std::invalid_argument("Invalid market partition audit header");
    }
    std::unordered_set<std::string> seen;
    for (std::int64_t partition = 0; partition < count; ++partition) {
        const auto row = fields<2>(read_line(buffer));
        std::string id(row[0]);
        const auto length = integer(row[1]);
        const auto lower = [](char value) { return (value >= 'a' && value <= 'z') || (value >= '0' && value <= '9'); };
        if (id.empty() || id.size() > 64 || !lower(id.front()) ||
            !std::all_of(id.begin(), id.end(), [lower](char value) { return lower(value) || value == '-'; }) ||
            !seen.insert(id).second || length > max_events) {
            throw std::invalid_argument("Invalid or duplicate market partition");
        }
        OrderBook book;
        std::int64_t failed_at = 0;
        for (std::int64_t event_index = 1; event_index <= length; ++event_index) {
            const auto event_line = read_line(buffer);
            if (event_line.empty()) throw std::invalid_argument("Missing market partition events");
            if (failed_at) continue;
            try {
                const auto event = fields<7>(event_line);
                book.apply(parse_event(event, integer(event[0])));
            } catch (const std::invalid_argument&) {
                failed_at = event_index;
            }
        }
        const auto final = book.snapshot();
        std::cout << "{\"datasetId\":\"" << id << "\",\"engineVersion\":\"" << MARKET_CORE_VERSION << "\"";
        if (failed_at) {
            std::cout << ",\"status\":\"model-check-failed\",\"failedEventIndex\":" << failed_at - 1;
        } else {
            std::cout << ",\"status\":\"model-checked\",\"sequence\":" << final.sequence
                      << ",\"eventTimeNs\":\"" << final.event_time_ns << "\""
                      << ",\"finalQuoteStatus\":\"" << quote_state(final) << "\"";
        }
        std::cout << "}\n";
    }
    if (!read_line(buffer).empty()) throw std::invalid_argument("Unexpected events after final market partition");
}

}  // namespace

int main(int argc, char** argv) {
    try {
        const auto mode = argc >= 2 ? std::string_view(argv[1]) : std::string_view{};
        if (mode == "--capabilities" && argc == 2) {
            std::cout << R"({"schemaVersion":1,"engine":"market-core-cpp","engineVersion":")"
                      << MARKET_CORE_VERSION
                      << R"(","protocolVersion":1,"checkpointVersion":1,"partitionAuditVersion":1,"maxAuditPartitions":8,"maxEvents":4096,"maxFrames":128,"checkpointChainVersion":1,"maxCheckpointOrders":)"
                      << max_checkpoint_orders << '}'
                      << '\n';
            return 0;
        }
        if (mode == "--checkpoint-chain" && argc == 2) {
            replay_checkpoint_chain();
            return 0;
        }
        if (mode == "--audit-partitions" && argc == 2) {
            audit_partitions();
            return 0;
        }
        const bool resume = mode == "--resume";
        const bool batch = mode == "--frames" || resume;
        const int first = batch ? 2 : 1;
        if (argc <= first || (!batch && argc != 2) || argc - first > 128) {
            throw std::invalid_argument("Usage: market_core_cli CUTOFF or --frames/--resume CUTOFF...");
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
        Line buffer;
        if (resume) {
            auto state = read_checkpoint(buffer);
            book.restore(state);
            if (cutoffs.front() < state.sequence) throw std::invalid_argument("Cutoff precedes checkpoint");
            if (cutoffs.front() == state.sequence) {
                print_snapshot(state);
                if (++frame == cutoffs.size()) return 0;
            }
        }
        std::size_t event_count = 0;
        for (auto line = read_line(buffer); !line.empty(); line = read_line(buffer)) {
            if (++event_count > max_events) throw std::invalid_argument("Market dataset exceeds CLI limits");
            auto row = fields<7>(line);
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
