#include "market_core/order_book.hpp"

#include <iostream>
#include <stdexcept>
#include <string_view>

namespace {

using namespace market_core;

void require(bool condition, std::string_view message) {
    if (!condition) throw std::runtime_error(std::string(message));
}

void require_rejected(OrderBook& book, const Event& event) {
    try {
        book.apply(event);
    } catch (const std::invalid_argument&) {
        return;
    }
    throw std::runtime_error("Invalid event was accepted");
}

void reconstruct() {
    OrderBook book;
    book.apply({1, 10, Action::reset, {}, Side::bid, 0, 0});
    book.apply({2, 10, Action::add, "1", Side::bid, 100, 20});
    book.apply({3, 10, Action::add, "2", Side::bid, 100, 30});
    book.apply({4, 11, Action::add, "3", Side::bid, 99, 7});
    book.apply({5, 11, Action::add, "4", Side::ask, 102, 9});
    book.apply({6, 12, Action::add, "5", Side::ask, 101, 12});
    auto book_at_six = book.snapshot();
    require(book_at_six.ready && book_at_six.sequence == 6, "Initial book should be ready");
    require(book_at_six.bids[0].price_ticks == 100 && book_at_six.bids[1].price_ticks == 99,
            "Best bid should come first");
    require(book_at_six.asks[0].price_ticks == 101 && book_at_six.asks[1].price_ticks == 102,
            "Best ask should come first");
    require(book_at_six.bids[0].quantity == 50 && book_at_six.bids[0].orders[0].id == "1",
            "Same-price orders should aggregate in arrival order");

    require_rejected(book, {6, 12, Action::cancel, "5", Side::bid, 0, 1});
    require_rejected(book, {7, 11, Action::cancel, "5", Side::bid, 0, 1});
    require_rejected(book, {7, 12, Action::add, "1", Side::bid, 100, 1});
    require_rejected(book, {7, 12, Action::cancel, "9", Side::bid, 0, 1});
    require_rejected(book, {7, 12, Action::execute, "5", Side::bid, 0, 13});
    require(book.snapshot().sequence == 6 && book.snapshot().asks[0].quantity == 12,
            "Invalid events cannot advance or mutate reconstructed state");

    book.apply({7, 12, Action::replace, "1", Side::bid, 100, 15});
    require(book.snapshot().bids[0].orders[0].id == "1", "Size reduction should preserve priority");
    book.apply({8, 12, Action::replace, "1", Side::bid, 100, 25});
    require(book.snapshot().bids[0].orders[0].id == "2", "Size increase should lose priority");
    book.apply({9, 13, Action::cancel, "2", Side::bid, 0, 10});
    book.apply({10, 14, Action::execute, "5", Side::bid, 0, 12});
    const auto snapshot = book.snapshot();
    require(snapshot.bids[0].quantity == 45, "Partial cancellation should reduce aggregated size");
    require(snapshot.asks.size() == 1 && snapshot.asks[0].price_ticks == 102,
            "A fill should remove an empty price level");
}

void restore_checkpoint() {
    OrderBook source;
    source.apply({1, 10, Action::reset, {}, Side::bid, 0, 0});
    source.apply({2, 11, Action::add, "1", Side::bid, 100, 3});
    source.apply({3, 12, Action::add, "2", Side::bid, 100, 5});
    OrderBook resumed;
    resumed.restore(source.snapshot());
    auto corrupt = source.snapshot();
    corrupt.bids[0].quantity = 9;
    bool rejected = false;
    try {
        resumed.restore(corrupt);
    } catch (const std::invalid_argument&) {
        rejected = true;
    }
    require(rejected && resumed.snapshot().bids[0].quantity == 8,
            "Malformed restore must leave the prior book intact");
    resumed.apply({4, 13, Action::execute, "1", Side::bid, 0, 3});
    require(resumed.snapshot().bids[0].orders[0].id == "2", "Restored order iterators should support reductions");
    resumed.apply({6, 14, Action::add, "3", Side::ask, 102, 1});
    require(!resumed.snapshot().ready, "Resumed replay must still detect gaps");
}

void recover_after_gap() {
    OrderBook book;
    book.apply({8, 11, Action::add, "1", Side::bid, 100, 20});
    require(!book.snapshot().ready && book.snapshot().bids.empty(),
            "A stream without a reset cannot reconstruct a book");

    book.apply({9, 11, Action::reset, {}, Side::bid, 0, 0});
    book.apply({10, 12, Action::add, "1", Side::bid, 100, 20});
    book.apply({12, 12, Action::add, "2", Side::ask, 101, 1});
    require(!book.snapshot().ready && book.snapshot().bids.empty(),
            "A gap must discard stale book state");
    book.apply({13, 13, Action::cancel, "2", Side::bid, 0, 1});
    require(!book.snapshot().ready, "Post-gap deltas cannot restore availability");
    book.apply({17, 13, Action::reset, {}, Side::bid, 0, 0});
    book.apply({18, 14, Action::add, "1", Side::ask, 99, 8});
    const auto snapshot = book.snapshot();
    require(snapshot.ready && snapshot.asks[0].quantity == 8,
            "An explicit reset should start a new reconstruction");
}

}  // namespace

int main() {
    try {
        reconstruct();
        restore_checkpoint();
        recover_after_gap();
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
