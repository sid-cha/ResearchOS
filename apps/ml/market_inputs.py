"""Align entitled market exports by exchange and availability timestamps."""

import hashlib
import json
import math
from datetime import datetime, timedelta
from pathlib import Path

FIELDS = {
    "quotes": ("bidPrice", "askPrice", "bidSize", "askSize"),
    "trades": ("price", "size"),
    "options": ("impliedVolatility", "skew", "delta", "gamma", "openInterest"),
    "futures": ("spotPrice", "frontPrice", "nextPrice"),
}
MAX_EXPORT_BYTES = 64 * 1024 * 1024
QUOTE_MAX_AGE = timedelta(seconds=30)
DERIVATIVE_MAX_AGE = timedelta(days=1)


def timestamp(value):
    if not isinstance(value, str) or "T" not in value or not value.endswith("Z"):
        raise ValueError("Expected a UTC timestamp ending in Z")
    return datetime.fromisoformat(value)


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def read_market_export(path, kind, symbol):
    with Path(path).open("rb") as source:
        contents = source.read(MAX_EXPORT_BYTES + 1)
    if len(contents) > MAX_EXPORT_BYTES:
        raise ValueError("Market export exceeds 64 MiB")
    data = json.loads(contents)
    if not isinstance(data, dict) or (data.get("schemaVersion"), data.get("kind"), data.get("symbol")) != (1, kind, symbol):
        raise ValueError(f"Expected a version 1 {kind} export for {symbol}")
    source, feed = data.get("source"), data.get("feed")
    if not all(isinstance(value, str) and 0 < len(value.strip()) <= 120 for value in (source, feed)):
        raise ValueError("Market export requires source and feed labels")
    rows = data.get("records")
    if not isinstance(rows, list) or len(rows) > 500_000:
        raise ValueError("Market export requires at most 500,000 records")

    records, ids = [], set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Market export requires observation objects")
        event_at, known_at = timestamp(row["eventAt"]), timestamp(row["knownAt"])
        if known_at < event_at:
            raise ValueError(f"{kind}: availability precedes exchange time")
        values = {field: row.get(field) for field in FIELDS[kind]}
        if any(value is not None and not finite(value) for value in values.values()):
            raise ValueError(f"{kind}: invalid numeric observation")
        if kind == "quotes":
            bid, ask = values["bidPrice"], values["askPrice"]
            if bid is None or ask is None or not 0 < bid <= ask:
                raise ValueError("Quote requires positive uncrossed bid and ask prices")
            if any(values[field] is not None and values[field] < 0 for field in ("bidSize", "askSize")):
                raise ValueError("Quote sizes must be nonnegative")
        elif kind == "trades":
            trade_id = row.get("id")
            if (not isinstance(trade_id, str) or not trade_id or trade_id in ids
                    or any(value is None or value <= 0 for value in values.values())):
                raise ValueError("Trade requires a unique ID, positive price and positive size")
            ids.add(trade_id)
        elif kind == "options":
            if all(value is None for value in values.values()) or any(
                values[key] is not None and values[key] < 0 for key in ("impliedVolatility", "gamma", "openInterest")
            ) or (values["delta"] is not None and abs(values["delta"]) > 1):
                raise ValueError("Invalid options summary")
            values["expiryAt"] = timestamp(row["expiryAt"])
            if values["expiryAt"] <= event_at:
                raise ValueError("Options summary must precede expiry")
        else:
            if any(value is None or value <= 0 for value in values.values()):
                raise ValueError("Futures summary requires positive, comparable spot and contract prices")
            contracts = [row.get(key) for key in ("frontContract", "nextContract")]
            if not all(isinstance(value, str) and value.strip() for value in contracts) or contracts[0] == contracts[1]:
                raise ValueError("Futures summary requires distinct front and next contracts")
            values["frontExpiryAt"] = timestamp(row["frontExpiryAt"])
            values["nextExpiryAt"] = timestamp(row["nextExpiryAt"])
            if not event_at < values["frontExpiryAt"] < values["nextExpiryAt"]:
                raise ValueError("Futures contracts must have ordered, future expiries")
        records.append((known_at, event_at, values))
    records.sort(key=lambda record: (record[0], record[1]))
    return records, {"source": source.strip(), "feed": feed.strip(), "sha256": hashlib.sha256(contents).hexdigest()}


def mid(quote):
    return quote["bidPrice"] / 2 + quote["askPrice"] / 2


class MarketInputs:
    """One chronological pass per feed. All observations must precede the decision cutoff."""

    def __init__(self, paths, symbol):
        self.records = {}
        self.provenance = {}
        for kind, path in paths.items():
            if path is not None:
                self.records[kind], self.provenance[kind] = read_market_export(path, kind, symbol)
        if "quotes" in self.records and "trades" in self.records:
            for key in ("source", "feed"):
                if self.provenance["quotes"][key] != self.provenance["trades"][key]:
                    raise ValueError("Use the same source and feed for quote-based trade signing")
        self.ticks = iter(sorted(
            [(known, event, kind, values) for kind in ("quotes", "trades")
             for known, event, values in self.records.get(kind, ())],
            key=lambda row: (row[0], row[1], row[2]),
        ))
        self.pending_tick = next(self.ticks, None)
        self.latest_quote = None
        self.derivatives = {kind: iter(self.records[kind]) for kind in ("options", "futures") if kind in self.records}
        self.pending_derivative = {kind: next(rows, None) for kind, rows in self.derivatives.items()}
        self.latest_derivative = {}

    def at(self, start, cutoff, session_open):
        volume, signed_volume, signed_size = 0, 0, 0
        while self.pending_tick and self.pending_tick[0] < cutoff:
            known, event, kind, values = self.pending_tick
            self.pending_tick = next(self.ticks, None)
            if kind == "quotes":
                if self.latest_quote is None or event >= self.latest_quote[1]:
                    self.latest_quote = (known, event, values)
            elif start <= event < cutoff:
                size = values["size"]
                volume += size
                if self.latest_quote is None:
                    continue
                quote_known, quote_event, quote = self.latest_quote
                if quote_known < known and session_open <= quote_event < event and event - quote_event <= QUOTE_MAX_AGE:
                    midpoint = mid(quote)
                    direction = (values["price"] > midpoint) - (values["price"] < midpoint)
                    if direction:
                        signed_volume += direction * size
                        signed_size += size

        result = {field: None for field in ("spreadBps", "quoteImbalance", "tradeImbalance", "signedVolumeCoverage")}
        if self.latest_quote:
            _, event, quote = self.latest_quote
            if session_open <= event and cutoff - event <= QUOTE_MAX_AGE:
                result["spreadBps"] = 10_000 * ((quote["askPrice"] - quote["bidPrice"]) / mid(quote))
                bid_size, ask_size = quote["bidSize"], quote["askSize"]
                if bid_size is not None and ask_size is not None and bid_size + ask_size > 0:
                    result["quoteImbalance"] = (bid_size - ask_size) / (bid_size + ask_size)
        if volume:
            result["signedVolumeCoverage"] = signed_size / volume
        if signed_size:
            result["tradeImbalance"] = signed_volume / signed_size

        for kind, feed in self.derivatives.items():
            pending = self.pending_derivative[kind]
            while pending and pending[0] < cutoff:
                previous = self.latest_derivative.get(kind)
                if previous is None or pending[1] >= previous[1]:
                    self.latest_derivative[kind] = pending
                pending = next(feed, None)
            self.pending_derivative[kind] = pending
            latest = self.latest_derivative.get(kind)
            if latest is None or cutoff - latest[1] > DERIVATIVE_MAX_AGE:
                continue
            values = latest[2]
            if kind == "options" and cutoff < values["expiryAt"]:
                result.update({f"option_{field}": values[field] for field in FIELDS["options"]})
            elif kind == "futures" and cutoff < values["frontExpiryAt"]:
                result.update(
                    futuresBasis=values["frontPrice"] / values["spotPrice"] - 1,
                    futuresCurve=values["nextPrice"] / values["frontPrice"] - 1,
                )
        return result
