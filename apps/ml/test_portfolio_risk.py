from datetime import date, timedelta
from unittest import TestCase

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
