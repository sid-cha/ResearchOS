import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from market_archive import exchange_sessions
from market_inputs import MarketInputs, timestamp


class MarketResearchTests(TestCase):
    def test_calendar_includes_early_close_and_skips_holiday(self):
        calendar = exchange_sessions("XNYS", "2025-11-26", "2025-11-29")
        self.assertEqual([row["close"] for row in calendar["sessions"]], [
            "2025-11-26T21:00:00.000Z", "2025-11-28T18:00:00.000Z",
        ])

    def test_single_session_and_closed_day_ranges(self):
        single = exchange_sessions("XNYS", "2025-11-28", "2025-11-28")
        self.assertEqual(len(single["sessions"]), 1)
        closed = exchange_sessions("XNYS", "2025-11-27", "2025-11-27")
        self.assertEqual(closed["sessions"], [])

    def test_trade_uses_prior_available_quote_and_late_quote_cannot_change_decision(self):
        base = "2025-11-28T14:"
        with TemporaryDirectory() as directory:
            exports = {}
            for kind, rows in {
                "quotes": [
                    {"eventAt": base + "30:45Z", "knownAt": base + "30:46Z",
                     "bidPrice": 99, "askPrice": 101, "bidSize": 20, "askSize": 10},
                    {"eventAt": base + "30:55Z", "knownAt": base + "31:01Z",
                     "bidPrice": 50, "askPrice": 150, "bidSize": 20, "askSize": 10},
                ],
                "trades": [
                    {"eventAt": base + "30:50Z", "knownAt": base + "30:51Z",
                     "id": "first", "price": 101, "size": 10},
                ],
            }.items():
                path = Path(directory) / f"{kind}.json"
                path.write_text(json.dumps({
                    "schemaVersion": 1, "kind": kind, "symbol": "SPY", "source": "Fixture",
                    "feed": "SIP", "records": rows,
                }), encoding="utf-8")
                exports[kind] = path
            inputs = MarketInputs(exports, "SPY")
            start, cutoff = map(timestamp, [base + "30:00Z", base + "31:00Z"])
            result = inputs.at(start, cutoff, start)
            self.assertEqual(result["spreadBps"], 200)
            self.assertEqual(result["tradeImbalance"], 1)
            self.assertEqual(result["signedVolumeCoverage"], 1)
            self.assertEqual(inputs.at(cutoff, timestamp(base + "32:00Z"), start)["spreadBps"], None)
