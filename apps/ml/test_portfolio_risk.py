from datetime import date, timedelta
import os
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from portfolio_risk import evaluate_portfolio_risk, loss_summary


def dataset(count):
    first = date(2024, 1, 1)
    return {
        "schemaVersion": 1, "source": "Synthetic test returns", "returnBasis": "synthetic",
        "weights": {"A": 0.5, "B": 0.5},
        "observations": [
            {"session": (first + timedelta(days=i)).isoformat(),
             "returns": {"A": change, "B": -change}}
            for i, change in enumerate(0.01 * (1 - 2 * (j % 2)) for j in range(count))
        ],
    }


class PortfolioRiskTests(TestCase):
    def test_empirical_quantile_and_fractional_expected_shortfall(self):
        report = loss_summary(np.arange(201, dtype=float), 0.95)
        self.assertEqual(report["var"], 190)
        self.assertAlmostEqual(report["expectedShortfall"], (sum(range(191, 201)) + 0.05 * 190) / 10.05)

    def test_simulation_preserves_same_day_co_movement_and_cutoff(self):
        data = dataset(300)
        data["observations"][-1]["returns"] = {"A": -1, "B": -1}
        cutoff = data["observations"][-2]["session"]
        options = {"as_of": cutoff, "paths": 1000, "horizon": 5, "seed": 17}
        report = evaluate_portfolio_risk(data, **options)
        self.assertEqual(report, evaluate_portfolio_risk(data, **options))
        self.assertEqual(report["sampleSessions"], 299)
        self.assertEqual(report["historical"]["scenarios"], 295)
        self.assertEqual(report["simulated"]["expectedShortfall"], 0)
        self.assertEqual(report["historical"]["var"], 0)

    def test_thin_sample_is_not_hidden_by_simulated_path_count(self):
        data = dataset(200)
        report = evaluate_portfolio_risk(data, as_of="2025-01-01", confidence=0.99)
        self.assertEqual(report["status"], "insufficient-historical-tail")
        self.assertIsNone(report["historical"]["expectedShortfall"])
        self.assertIsNone(report["simulated"])

    def test_benchmark_risk_uses_cutoff_and_unrounded_aligned_samples(self):
        data = dataset(90)
        for row in data["observations"]:
            row["returns"]["B"] = 0.5 * row["returns"]["A"]
        cutoff = data["observations"][-2]["session"]
        data["observations"][-1]["returns"] = {"A": -1, "B": -1}
        options = {"as_of": cutoff, "benchmark_symbol": "A", "rolling_window": 12}
        actual = evaluate_portfolio_risk(data, **options)["relativeRisk"]
        with patch("portfolio_risk.analyze_series", side_effect=RuntimeError("unavailable")):
            fallback = evaluate_portfolio_risk(data, **options)["relativeRisk"]
            self.assertEqual(fallback["engine"]["id"], "numpy-reference")
            self.assertEqual(len(fallback["points"]), 64)
            for a, b in zip(actual["points"], fallback["points"], strict=True):
                for key in ("beta", "correlation", "annualizedTrackingError", "annualizedPortfolioVolatility"):
                    self.assertAlmostEqual(a[key], b[key])
            point = actual["points"][-1]
            self.assertEqual(point["lastSession"], cutoff)
            self.assertAlmostEqual(point["beta"], .75)
            self.assertAlmostEqual(point["correlation"], 1.)
            self.assertGreater(point["annualizedTrackingError"], 0)
        if os.environ.get("REQUIRE_QUANT_SERIES") == "1":
            self.assertEqual(actual["engine"]["id"], "quant-core-cpp")
        with self.assertRaisesRegex(ValueError, "portfolio holding"):
            evaluate_portfolio_risk(data, **{**options, "benchmark_symbol": "MISSING"})
        for row in data["observations"]:
            row["returns"]["A"] = 0.01
        point = evaluate_portfolio_risk(data, **options)["relativeRisk"]["points"][-1]
        self.assertIsNone(point["beta"])
        self.assertIsNone(point["correlation"])
        thin = evaluate_portfolio_risk(data, **{**options, "rolling_window": 100})["relativeRisk"]
        self.assertEqual(thin["status"], "insufficient-aligned-sessions")

    def test_market_adapter_excludes_holidays_and_refuses_to_bridge_missing_closes(self):
        from portfolio_market import evaluate_market_portfolio

        example = {
            "weights": {"SPY": 0.5, "TLT": 0.5}, "asOf": "2025-12-02", "confidence": 0.95, "horizon": 2,
            "history": {
                "requestedFrom": "2025-11-26", "fetchedAt": "2025-12-03T00:00:00Z",
                "feed": "iex", "source": "ALPACA_IEX", "adjustment": "SPLIT_ONLY_NOT_DIVIDENDS",
                "values": {
                    "SPY": {"bars": [{"date": day, "close": i + 100} for i, day in enumerate(
                        ["2025-11-26", "2025-11-28", "2025-12-01", "2025-12-02"]
                    )]},
                    "TLT": {"bars": [{"date": day, "close": i + 100} for i, day in enumerate(
                        ["2025-11-26", "2025-12-01", "2025-12-02"]
                    )]},
                },
            },
        }
        result = evaluate_market_portfolio(example)
        self.assertEqual(result["status"], "insufficient-common-sessions")
        self.assertEqual(result["sampleSessions"], 1)
        self.assertEqual(result["coverage"]["firstCloseSession"], "2025-12-01")
        self.assertEqual(result["coverage"]["symbolCoverage"], {"SPY": 0, "TLT": 1})
        self.assertEqual(result["coverage"]["latestScheduledSession"], "2025-12-02")
        self.assertEqual(len(result["inputSha256"]), 64)
