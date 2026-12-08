from datetime import date, datetime, timedelta, timezone
from unittest import TestCase

import numpy as np

from portfolio_risk import evaluate_portfolio_risk
from quant_lab import allocations, event_index, event_window, factor_report, option_report, rates_report, stress_report
from quant_signals import mean_reversion_signals, pairs_study, replay_weights, strategy_study, volatility_study
from test_portfolio_risk import dataset


class QuantLabTests(TestCase):
    def test_event_windows_use_close_after_release_and_stop_at_missing_prices(self):
        count = 170
        days = [(date(2024, 1, 1) + timedelta(days=i)).isoformat() for i in range(count)]
        closes = [datetime.fromisoformat(day + "T21:00:00+00:00") for day in days]
        prices = np.ones((count, 2)) * 100
        prices[1:, 1] = 100 * np.cumprod(1 + .01 * np.sin(np.arange(count - 1)))
        prices[1:, 0] = 100 * np.cumprod(1 + .015 * np.sin(np.arange(count - 1)))
        event = {"anchor": days[140] + "T21:00:00Z"}
        self.assertEqual(event_index(event, days, closes), 141)
        complete = event_window(event, days, closes, prices)
        self.assertEqual(complete["firstSession"], days[141])
        self.assertAlmostEqual(complete["beta"], 1.5)
        self.assertAlmostEqual(complete["horizons"][0]["abnormalReturn"], 0)
        prices[143, 0] = np.nan
        report = event_window(event, days, closes, prices)
        self.assertEqual([row["status"] for row in report["horizons"]], ["available", "unavailable", "unavailable"])

    def test_svb_exact_clocks_and_portfolio_reverse_stress(self):
        dates = ["2023-03-09", "2023-03-10", "2023-03-13"]
        closes = [datetime(2023, 3, day, hour, tzinfo=timezone.utc) for day, hour in [(9, 21), (10, 21), (13, 20)]]
        self.assertEqual(event_index({"anchor": "2023-03-10T16:15:00Z"}, dates, closes), 1)
        self.assertEqual(event_index({"anchor": "2023-03-12T22:15:00Z"}, dates, closes), 2)
        request = {"weights": {"SPY": .6, "KRE": .4}, "shocks": {"SPY": 0, "KRE": -.25}, "lossLimit": .2, "horizon": 5}
        report = stress_report(request)
        self.assertAlmostEqual(report["portfolioReturn"], -.1)
        self.assertAlmostEqual(report["reverseShockMultiple"], 2)
        observations = dataset(400)
        options = {"as_of": "2026-01-01", "horizon": 5, "block_length": 3, "seed": 1, "paths": 1000}
        result = evaluate_portfolio_risk(observations, **options)
        self.assertEqual(result["bootstrap"]["blockLength"], 3)
        self.assertEqual(result, evaluate_portfolio_risk(observations, **options))
        self.assertEqual(result["simulated"]["expectedShortfall"], 0)

    def test_held_out_controls_use_nonoverlapping_windows_before_event(self):
        rng = np.random.default_rng(39)
        count = 300
        days = [(date(2024, 1, 1) + timedelta(days=i)).isoformat() for i in range(count)]
        closes = [datetime.fromisoformat(day + "T21:00:00+00:00") for day in days]
        returns = rng.normal(0, .005, (count - 1, 2))
        returns[269, 0] = .2
        prices = np.vstack((np.ones(2), np.cumprod(1 + returns, axis=0)))
        result = event_window({"anchor": days[270]}, days, closes, prices)
        for row in result["horizons"]:
            windows = 119 // row["sessions"]
            self.assertEqual(row["heldOutControls"]["windows"], windows)
            self.assertAlmostEqual(row["heldOutControls"]["twoSidedEmpiricalRank"], 1 / (windows + 1))

    def test_historical_fx_uses_reference_and_final_session_observations(self):
        days = ["2024-11-12", "2024-11-13", "2024-11-14"]
        prices = np.array([[100.], [106.], [110.]])
        fx = {"source": "FRED DEXUSEU", "rates": [(days[0], 1.10), (days[2], 1.21)]}
        request = {"event": {"anchor": days[1]}, "weights": {"SPY": 1}, "horizon": 2,
                   "lossLimit": .2, "baseCurrency": "EUR", "fx": fx}
        report = stress_report(request, days, None, prices)
        self.assertAlmostEqual(report["portfolioReturn"], 0)
        self.assertEqual(report["baseCurrency"], "EUR")
        self.assertEqual(report["fxSource"], fx["source"])
        missing = {**request, "fx": {**fx, "rates": [(days[0], 1.10), (days[1], 1.21)]}}
        self.assertEqual(stress_report(missing, days, None, prices)["status"], "insufficient-data")

    def test_option_and_duration_reference_values(self):
        config = {"spot": 100, "strike": 100, "days": 365, "rate": .05, "dividend": 0,
                  "volatility": .2, "right": "call", "style": "european", "bid": 10.45058357, "ask": 11}
        report = option_report(config)
        self.assertAlmostEqual(report["valuePerShare"], 10.45058357, places=7)
        self.assertAlmostEqual(report["impliedVolatility"]["bid"], .2, places=5)
        american = option_report({**config, "style": "american", "right": "put", "bid": None, "ask": None})
        european = option_report({**config, "right": "put", "bid": None, "ask": None})
        self.assertGreater(american["valuePerShare"], european["valuePerShare"])
        bond = rates_report({"face": 1000, "coupon": .04, "yield": .04, "years": 10, "shockBps": 100})
        self.assertAlmostEqual(bond["value"], 1000)
        self.assertLess(bond["shockedValue"], 1000)
        self.assertGreater(bond["dv01"], 0)

    def test_holdout_timing_volatility_and_cointegration(self):
        rng = np.random.default_rng(73)
        n = 700
        dates = [(date(2023, 1, 1) + timedelta(days=i)).isoformat() for i in range(n)]
        risk = np.zeros(n)
        residual = np.zeros(n)
        for i in range(1, n):
            risk[i] = rng.normal() * np.sqrt(.000025 + .25 * risk[i - 1] ** 2)
            residual[i] = .5 * residual[i - 1] + rng.normal(0, .011)
        main = 100 * np.exp(np.cumsum(risk))
        prices = np.column_stack((main * np.exp(residual), main))
        gross, _, _ = replay_weights(np.array([[100.], [110.], [121.]]), np.ones((3, 1)), .001)
        np.testing.assert_allclose(gross, [0, .1])
        strategy = strategy_study({"symbols": ["SPY"], "costBps": 8}, dates, main)
        self.assertEqual(strategy["evaluationSessions"], n - 253)
        self.assertGreaterEqual(strategy["gross"]["totalReturn"], strategy["net"]["totalReturn"])
        self.assertEqual([x["method"] for x in strategy["fixedComparators"]],
                         ["fixed-sma-20", "fixed-mean-reversion-20", "fixed-momentum", "no-trade"])
        self.assertEqual(strategy["fixedComparators"][-1]["net"]["totalReturn"], 0)
        settings = {"symbols": ["SPY"], "costBps": 8, "includeRobustness": True, "bootstrapSeed": 19}
        robust = strategy_study(settings, dates, main)
        check = robust["robustness"]
        self.assertEqual(check, strategy_study(settings, dates, main)["robustness"])
        self.assertEqual(check["sampleSessions"], robust["evaluationSessions"])
        self.assertEqual(check["status"], "available")
        self.assertLess(check["interval"][0], check["interval"][1])
        base_cost = next(row for row in check["costSensitivity"] if row["oneWayCostBps"] == 8)
        self.assertEqual(base_cost["net"], robust["net"])
        self.assertGreaterEqual(check["costSensitivity"][0]["net"]["totalReturn"],
                                check["costSensitivity"][-1]["net"]["totalReturn"])
        future = main.copy()
        future[300:] *= 1.1
        self.assertEqual(robust["folds"][0], strategy_study(settings, dates, future)["folds"][0])
        thin = strategy_study(settings, dates[:290], main[:290])["robustness"]
        self.assertEqual(thin["status"], "insufficient-aligned-sessions")
        self.assertIsNone(thin["interval"])
        observed = np.array([9., 10., 11., 8., 100.])
        np.testing.assert_equal(mean_reversion_signals(observed, 3)[:4], [0, 0, 0, 1])
        np.testing.assert_equal(mean_reversion_signals(observed[:4], 3), [0, 0, 0, 1])
        np.testing.assert_equal(mean_reversion_signals(np.ones(10), 3), np.zeros(10))
        vol = volatility_study(dates, main)
        self.assertEqual(vol["status"], "available")
        pair = pairs_study({"symbols": ["A", "B"], "costBps": 5, "borrowBps": 100}, dates, prices)
        self.assertEqual(pair["status"], "available")
        self.assertLess(pair["cointegrationP"], .05)

    def test_factor_exposures_and_feasible_weights(self):
        rng = np.random.default_rng(18)
        broad = rng.normal(0, .012, 299)
        sector = rng.normal(0, .008, 299)
        dates = [(date(2024, 1, 1) + timedelta(days=i)).isoformat() for i in range(300)]
        returns = np.column_stack((1.25 * broad + .25 * sector, broad, sector))
        prices = np.vstack((np.ones(3), np.cumprod(1 + returns, axis=0)))
        exposures = factor_report({"symbols": ["A", "SPY", "XLK"], "weights": {"A": 1}, "benchmark": "SPY",
                                   "sector": "XLK"}, dates, prices)
        self.assertAlmostEqual(exposures["factors"][0]["beta"], 1.25)
        self.assertAlmostEqual(exposures["factors"][1]["beta"], .25)
        result = allocations({"weights": {"A": .55, "B": .45}, "maxWeight": .65, "turnoverLimit": .30,
                              "costBps": 5}, prices[:, 1:])
        self.assertTrue(all(row["withinLimits"] for row in result["allocations"] if row.get("weights")))
        self.assertTrue(any(row.get("weights") and row["name"] == "Minimum variance" for row in result["allocations"]))


    def test_allocation_holdout_is_excluded_from_fit_and_rebalance_cost_is_one_time(self):
        rng = np.random.default_rng(42)
        prices = np.vstack((np.ones(2), np.cumprod(1 + rng.normal(0, .01, (120, 2)), axis=0)))
        request = {"weights": {"A": .65, "B": .35}, "maxWeight": .9, "turnoverLimit": .5,
                   "costBps": 20, "holdoutSessions": 20}
        result = allocations(request, prices)
        self.assertEqual(result["sampleReturns"], 100)
        altered = prices.copy()
        altered[-20:, 0] *= 1.25
        other = allocations(request, altered)
        self.assertEqual([row.get("weights") for row in result["allocations"]],
                         [row.get("weights") for row in other["allocations"]])
        equal = result["allocations"][1]
        gross = equal["holdout"]["grossReturn"]
        self.assertAlmostEqual(equal["holdout"]["netReturn"], (1 + gross) * (1 - equal["estimatedTradingCost"]) - 1)
