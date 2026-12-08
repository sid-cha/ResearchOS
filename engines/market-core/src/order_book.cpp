#include "market_core/order_book.hpp"

#include <algorithm>
#include <iterator>
#include <stdexcept>

namespace market_core {
namespace {

constexpr std::int64_t max_field_value = 1'000'000'000;

bool valid_order_id(const std::string& id) {
    return !id.empty() && id.size() <= 19 && id.front() != '0' &&
           std::all_of(id.begin(), id.end(), [](char digit) {
               return digit >= '0' && digit <= '9';
           });
}

void validate(const Event& event) {
    if (event.sequence <= 0 || event.sequence > max_field_value || event.event_time_ns <= 0) {
        throw std::invalid_argument("Invalid sequence or event time");
    }
    switch (event.action) {
    case Action::reset:
        if (!event.order_id.empty() || event.price_ticks != 0 || event.quantity != 0) {
            throw std::invalid_argument("Reset cannot contain order fields");
        }
        return;
    case Action::add:
    case Action::replace:
        if (event.price_ticks <= 0 || event.price_ticks > max_field_value) {
            throw std::invalid_argument("Invalid limit price");
        }
        if (event.side != Side::bid && event.side != Side::ask) {
            throw std::invalid_argument("Invalid order side");
        }
        break;
    case Action::cancel:
    case Action::execute:
        if (event.price_ticks != 0) {
            throw std::invalid_argument("Order reduction cannot contain a limit price");
        }
        break;
    default:
        throw std::invalid_argument("Invalid market event action");
    }
    if (!valid_order_id(event.order_id) || event.quantity <= 0 ||
        event.quantity > max_field_value) {
        throw std::invalid_argument("Invalid order ID or quantity");
    }
}

}  // namespace

OrderBook::Levels& OrderBook::levels(Side side) {
    return side == Side::bid ? bids_ : asks_;
}

void OrderBook::clear() {
    locations_.clear();
    bids_.clear();
    asks_.clear();
    ready_ = false;
}

void OrderBook::add(const Event& event) {
    auto& level = levels(event.side)[event.price_ticks];
    level.orders.push_back({event.order_id, event.quantity});
    level.quantity += event.quantity;
    locations_.emplace(event.order_id, Location{
        event.side, event.price_ticks, std::prev(level.orders.end())
    });
}

void OrderBook::reduce(const Locations::iterator& entry, std::int64_t quantity) {
    const auto& location = entry->second;
    auto& side = levels(location.side);
    auto level = side.find(location.price_ticks);
    auto& order = *location.order;
    if (quantity > order.quantity) {
        throw std::invalid_argument("Order reduction exceeds resting quantity");
    }

    order.quantity -= quantity;
    level->second.quantity -= quantity;
    if (order.quantity == 0) {
        level->second.orders.erase(location.order);
        locations_.erase(entry);
        if (level->second.orders.empty()) {
            side.erase(level);
        }
    }
}

void OrderBook::apply_delta(const Event& event) {
    auto entry = locations_.find(event.order_id);
    if (event.action == Action::add) {
        if (entry != locations_.end()) {
            throw std::invalid_argument("Duplicate open order ID");
        }
        add(event);
        return;
    }
    if (entry == locations_.end()) {
        throw std::invalid_argument("Order event references an unknown open order");
    }

    const auto& location = entry->second;
    const auto resting_quantity = location.order->quantity;
    if (event.action != Action::replace) {
        reduce(entry, event.quantity);
        return;
    }
    if (event.side == location.side && event.price_ticks == location.price_ticks &&
        event.quantity <= resting_quantity) {
        reduce(entry, resting_quantity - event.quantity);
        return;
    }

    // Repriced, moved or enlarged orders join the back of the new price level.
    reduce(entry, resting_quantity);
    add(event);
}

void OrderBook::apply(const Event& event) {
    validate(event);
    if (event.sequence <= sequence_ || event.event_time_ns < event_time_ns_) {
        throw std::invalid_argument("Market event order regressed");
    }

    if (event.action == Action::reset) {
        clear();
        ready_ = true;
    } else if (sequence_ != 0 && event.sequence != sequence_ + 1) {
        clear();
    } else if (ready_) {
        apply_delta(event);
    }

    sequence_ = event.sequence;
    event_time_ns_ = event.event_time_ns;
}

void OrderBook::restore(const Snapshot& checkpoint) {
    if (checkpoint.sequence <= 0 || checkpoint.sequence > max_field_value || checkpoint.event_time_ns <= 0 ||
        (!checkpoint.ready && (!checkpoint.bids.empty() || !checkpoint.asks.empty()))) {
        throw std::invalid_argument("Invalid checkpoint clock or readiness");
    }
    OrderBook restored;
    std::size_t order_count = 0;
    const auto restore_side = [&](const std::vector<PriceLevel>& levels, Side side) {
        std::int64_t previous = 0;
        for (const auto& level : levels) {
            if (level.orders.empty() || (previous &&
                (side == Side::bid ? level.price_ticks >= previous : level.price_ticks <= previous))) {
                throw std::invalid_argument("Invalid checkpoint price level order");
            }
            previous = level.price_ticks;
            std::int64_t quantity = 0;
            for (const auto& order : level.orders) {
                Event event{checkpoint.sequence, checkpoint.event_time_ns, Action::add,
                    order.id, side, level.price_ticks, order.quantity};
                validate(event);
                if (++order_count > max_checkpoint_orders || restored.locations_.contains(order.id)) {
                    throw std::invalid_argument("Duplicate or excessive checkpoint orders");
                }
                restored.add(event);
                quantity += order.quantity;
            }
            if (quantity != level.quantity) throw std::invalid_argument("Invalid checkpoint level quantity");
        }
    };
    restore_side(checkpoint.bids, Side::bid);
    restore_side(checkpoint.asks, Side::ask);
    // The locations retain iterators into the list nodes as the maps are swapped.
    bids_.swap(restored.bids_);
    asks_.swap(restored.asks_);
    locations_.swap(restored.locations_);
    sequence_ = checkpoint.sequence;
    event_time_ns_ = checkpoint.event_time_ns;
    ready_ = checkpoint.ready;
}

Snapshot OrderBook::snapshot() const {
    Snapshot result{sequence_, event_time_ns_, ready_, {}, {}};
    result.bids.reserve(bids_.size());
    result.asks.reserve(asks_.size());
    for (auto level = bids_.rbegin(); level != bids_.rend(); ++level) {
        result.bids.push_back({level->first, level->second.quantity,
            {level->second.orders.begin(), level->second.orders.end()}});
    }
    for (const auto& [price, level] : asks_) {
        result.asks.push_back({price, level.quantity, {level.orders.begin(), level.orders.end()}});
    }
    return result;
}

}  // namespace market_core
