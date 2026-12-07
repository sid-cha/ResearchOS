"""Adapt dated TradeScope market closes to the offline portfolio risk model."""

import hashlib
import json
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

from market_archive import exchange_sessions
from portfolio_risk import evaluate_portfolio_risk


def evaluate_market_portfolio(request):
    weights, history = request["weights"], request["history"]
    first, cutoff = history["requestedFrom"], request["asOf"]
    calendar = exchange_sessions("XNYS", first, cutoff)
    eastern = ZoneInfo("America/New_York")
    dates = [datetime.fromisoformat(row["open"]).astimezone(eastern).date().isoformat()
             for row in calendar["sessions"]]
    symbols = sorted(weights)
    prices = {
        symbol: {bar["date"]: bar["close"] for bar in history["values"][symbol]["bars"]}
        for symbol in symbols
    }
    missing = {symbol: sum(day not in prices[symbol] for day in dates) for symbol in symbols}
    # Use the latest available contiguous common run. Never turn a missing session into a
    # multi-day return or join separate runs into a synthetic multi-session horizon.
    first_index = len(dates)
    last_index = len(dates)
    for index in range(len(dates) - 1, -1, -1):
        if any(dates[index] not in prices[symbol] for symbol in symbols):
            if first_index < last_index:
                break
            last_index = index
        else:
            first_index = index
    common = dates[first_index:last_index]
    observations = [
        {"session": after, "returns": {symbol: prices[symbol][after] / prices[symbol][before] - 1
                                       for symbol in symbols}}
        for before, after in zip(common, common[1:])
    ]
    dataset = {
        "schemaVersion": 1, "source": history["source"], "returnBasis": "price-return",
        "weights": weights, "observations": observations,
    }
    details = {
        "symbolCoverage": missing, "requestedFrom": first, "requestedThrough": cutoff,
        "latestScheduledSession": dates[-1] if dates else None,
        "commonCloseSessions": len(common), "firstCloseSession": common[0] if common else None,
        "lastCloseSession": common[-1] if common else None,
        "calendar": calendar["source"], "fetchedAt": history["fetchedAt"], "feed": history["feed"],
        "priceAdjustment": history["adjustment"], "currency": "USD",
    }
    options = {"as_of": cutoff, "horizon": request["horizon"], "confidence": request["confidence"]}
    benchmark = request.get("benchmarkSymbol")
    if benchmark is not None:
        options.update(benchmark_symbol=benchmark, rolling_window=request.get("rollingWindow", 20))
    if len(observations) < request["horizon"]:
        report = {
            "schemaVersion": 1, "status": "insufficient-common-sessions",
            "sampleSessions": len(observations), "historical": None, "simulated": None,
        }
    else:
        report = evaluate_portfolio_risk(dataset, seed=42, block_length=request.get("blockLength", 1), **options)
    encoded = json.dumps(dataset, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
    return {**report, "inputSha256": hashlib.sha256(encoded).hexdigest(), "coverage": details}


if __name__ == "__main__":
    try:
        print(json.dumps(evaluate_market_portfolio(json.load(sys.stdin)), allow_nan=False))
    except (ValueError, KeyError, TypeError):
        sys.exit(2)
