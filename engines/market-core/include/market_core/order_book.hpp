#pragma once

#include <cstddef>
#include <cstdint>
#include <list>
#include <map>
#include <string>
#include <unordered_map>
#include <vector>

namespace market_core {

inline constexpr std::size_t max_checkpoint_orders = 32768;

enum class Action { reset, add, replace, cancel, execute };
enum class Side { bid, ask };

struct Event {
    std::int64_t sequence;
    std::int64_t event_time_ns;
    Action action;
    std::string order_id;
    Side side;
    std::int64_t price_ticks;
    std::int64_t quantity;
};

struct Order {
    std::string id;
    std::int64_t quantity;
};

struct PriceLevel {
    std::int64_t price_ticks;
    std::int64_t quantity;
    std::vector<Order> orders;
};

struct Snapshot {
    std::int64_t sequence;
    std::int64_t event_time_ns;
    bool ready;
    std::vector<PriceLevel> bids;
    std::vector<PriceLevel> asks;
};

class OrderBook {
public:
    OrderBook() = default;
    OrderBook(const OrderBook&) = delete;
    OrderBook& operator=(const OrderBook&) = delete;

    void apply(const Event& event);
    Snapshot snapshot() const;
    void restore(const Snapshot& checkpoint);

private:
    struct Level {
        std::int64_t quantity = 0;
        std::list<Order> orders;
    };
    struct Location {
        Side side;
        std::int64_t price_ticks;
        std::list<Order>::iterator order;
    };

    using Levels = std::map<std::int64_t, Level>;
    using Locations = std::unordered_map<std::string, Location>;

    Levels& levels(Side side);
    void clear();
    void add(const Event& event);
    void reduce(const Locations::iterator& location, std::int64_t quantity);
    void apply_delta(const Event& event);

    std::int64_t sequence_ = 0;
    std::int64_t event_time_ns_ = 0;
    bool ready_ = false;
    Levels bids_;
    Levels asks_;
    Locations locations_;
};

}  // namespace market_core
