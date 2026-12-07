from pathlib import Path
from statistics import mean, quantiles, stdev, variance
from tempfile import TemporaryDirectory
import os
from unittest import TestCase, skipUnless
from unittest.mock import patch

from native_quant_series import analyze_series, capabilities


class NativeSeriesTest(TestCase):
    def test_missing_native_binary_fails_visibly(self):
        with TemporaryDirectory() as folder:
            with patch.dict(os.environ, {"QUANT_SERIES_CLI_PATH": str(Path(folder) / "missing")}):
                with self.assertRaisesRegex(RuntimeError, "CLI unavailable"):
                    capabilities()

    @skipUnless(os.environ.get("REQUIRE_QUANT_SERIES") == "1", "Native series CLI check is opt-in")
    def test_python_reference_and_missing_samples(self):
        values = [2, 9, 3, 6, 11, 4]
        result = analyze_series(values, window=3, alpha=0.25, probability=0.25)
        self.assertIn("rollingStatistics", capabilities()["operations"])
        self.assertEqual(result["rollingStatistics"][:2], [None, None])
        for index in range(2, len(values)):
            sample = values[index - 2:index + 1]
            observed = result["rollingStatistics"][index]
            self.assertAlmostEqual(observed["mean"], mean(sample))
            self.assertAlmostEqual(observed["sampleVariance"], variance(sample))
        self.assertAlmostEqual(result["quantile"], quantiles(values, n=4, method="inclusive")[0])
        self.assertAlmostEqual(result["lastSampleZscore"], (values[-1] - mean(values)) / stdev(values))
        for index in range(1, len(values)):
            self.assertAlmostEqual(result["simpleReturns"][index], values[index] / values[index - 1] - 1)
            self.assertAlmostEqual(result["ewma"][index], 0.75 * result["ewma"][index - 1] + 0.25 * values[index])
        gaps = analyze_series([2, None, 4, 6], window=2, alpha=0.5, probability=0.5)
        self.assertEqual(gaps["rollingStatistics"], [None, None, None, {"mean": 5, "sampleVariance": 2}])
        self.assertEqual(gaps["ewma"], [2, None, 4, 5])
        self.assertEqual(gaps["simpleReturns"], [None, None, None, 0.5])
        self.assertIsNone(gaps["quantile"])
        self.assertIsNone(gaps["lastSampleZscore"])
