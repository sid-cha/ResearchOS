"""Historical and simulated portfolio loss distributions for offline research."""

import hashlib
import json
import math
from datetime import date
from pathlib import Path

import numpy as np

from native_quant_series import analyze_series
from performance_contract import TRADING_DAYS, loss_summary, tail_risk_conventions

MAX_SESSIONS = 10000


def _day(value):
    if not isinstance(value, str):
        raise ValueError("Session and cutoff must be ISO calendar dates")
    day = date.fromisoformat(value)
    if day.isoformat() != value:
        raise ValueError("Session and cutoff must use YYYY-MM-DD")
    return day


def _number(value):
    return type(value) in (int, float) and -math.inf < value < math.inf


def _relative_risk(sessions, returns, benchmark, *, symbol, window, basis):
    report = {
        "schemaVersion": 1, "kind": "rolling-benchmark-risk",
        "benchmarkSymbol": symbol, "windowSessions": window, "returnBasis": basis,
        "periodsPerYear": TRADING_DAYS, "volatilityDegreesOfFreedom": 1,
        "points": [], "status": "insufficient-aligned-sessions",
        "engine": None,
    }
    if len(sessions) < window:
        return report
    # Bound the retained series while keeping a complete trailing window for every point.
    start = max(0, len(sessions) - window - 63)
    sessions, returns, benchmark = sessions[start:], returns[start:], benchmark[start:]
    try:
        native = analyze_series(returns, paired=benchmark, window=window, alpha=1, probability=0.5)
        stats = native["rollingStatistics"][window-1:]
        if any(not row or "pairedSampleVariance" not in row for row in stats):
            raise RuntimeError("Native paired variance is unavailable")
        engine = {"id": native["engine"], "version": native.get("engineVersion")}
    except (RuntimeError, KeyError, ValueError):
        left = np.lib.stride_tricks.sliding_window_view(returns, window)
        right = np.lib.stride_tricks.sliding_window_view(benchmark, window)
        stats = []
        for x, y in zip(left, right, strict=True):
            moment = np.cov(x, y, ddof=1)
            variance = moment[0, 0] if np.ptp(x) else 0.
            benchmark_variance = moment[1, 1] if np.ptp(y) else 0.
            covariance = moment[0, 1] if variance > 0 and benchmark_variance > 0 else 0.
            correlation = covariance / math.sqrt(variance * benchmark_variance) if variance > 0 and benchmark_variance > 0 else None
            stats.append({"sampleVariance": float(variance), "pairedSampleVariance": float(benchmark_variance),
                          "sampleCovariance": float(covariance),
                          "correlation": min(1., max(-1., correlation)) if correlation is not None else None})
        engine = {"id": "numpy-reference", "version": np.__version__}
    for index, row in enumerate(stats):
        variance, benchmark_variance, covariance = (
            row["sampleVariance"], row["pairedSampleVariance"], row["sampleCovariance"])
        difference_variance = max(0., variance + benchmark_variance - 2 * covariance)
        report["points"].append({
            "firstSession": sessions[index].isoformat(), "lastSession": sessions[index+window-1].isoformat(),
            "sampleCovariance": covariance, "correlation": row["correlation"],
            "beta": covariance / benchmark_variance if benchmark_variance > 0 else None,
            "annualizedTrackingError": math.sqrt(difference_variance * TRADING_DAYS),
            "annualizedPortfolioVolatility": math.sqrt(variance * TRADING_DAYS),
        })
    return {**report, "status": "available", "engine": engine}


def evaluate_portfolio_risk(data, *, as_of, horizon=1, confidence=0.95, paths=10000, seed=0, block_length=1,
                            benchmark_symbol=None, rolling_window=20):
    if not isinstance(data, dict) or data.get("schemaVersion") != 1:
        raise ValueError("Expected a version 1 portfolio return dataset")
    if confidence not in (0.95, 0.975, 0.99):
        raise ValueError("Choose confidence 0.95, 0.975 or 0.99")
    if not (type(horizon) is int and 1 <= horizon <= 20 and type(paths) is int and 200 <= paths <= 100000
            and type(seed) is int and 0 <= seed < 2**32):
        raise ValueError("Use 1–20 sessions, 200–100,000 paths and a 32-bit unsigned seed")
    if type(block_length) is not int or not 1 <= block_length <= horizon:
        raise ValueError("Bootstrap block length must be between 1 and the horizon")
    source, basis = data.get("source"), data.get("returnBasis")
    if not isinstance(source, str) or not source.strip() or basis not in ("price-return", "total-return", "synthetic"):
        raise ValueError("Specify a source and a uniform returnBasis")
    weights, sessions = data.get("weights"), data.get("observations")
    if (not isinstance(weights, dict) or not 1 <= len(weights) <= 100
            or any(not isinstance(key, str) or not key.strip() or len(key) > 40 for key in weights)
            or any(not _number(value) or not 0 <= value <= 1 for value in weights.values())
            or not math.isclose(sum(weights.values()), 1, rel_tol=0, abs_tol=1e-9)):
        raise ValueError("Provide 1–100 long-only asset weights that sum to 1")
    if benchmark_symbol is not None and (not isinstance(benchmark_symbol, str) or benchmark_symbol not in weights
            or type(rolling_window) is not int or not 5 <= rolling_window <= 252):
        raise ValueError("Choose a portfolio holding and a rolling window from 5 to 252 sessions")
    if not isinstance(sessions, list) or not 1 <= len(sessions) <= MAX_SESSIONS:
        raise ValueError("Provide 1–10,000 aligned observations")
    cutoff = _day(as_of)
    symbols = sorted(weights)
    included, returns, benchmark_returns = [], [], []
    previous = date.min
    for row in sessions:
        if not isinstance(row, dict):
            raise ValueError("Expected dated return observations")
        session = _day(row.get("session"))
        if session <= previous:
            raise ValueError("Observations must be in strictly increasing session order")
        previous = session
        if session > cutoff:
            continue
        values = row.get("returns")
        if (not isinstance(values, dict) or values.keys() != weights.keys()
                or any(not _number(value) or not -1 <= value <= 100 for value in values.values())):
            raise ValueError("Each included session requires a finite decimal simple return for every asset")
        included.append(session)
        returns.append(sum(weights[symbol] * values[symbol] for symbol in symbols))
        if benchmark_symbol is not None:
            benchmark_returns.append(values[benchmark_symbol])
    count = len(returns)
    if count < horizon:
        raise ValueError("Not enough complete sessions on or before the cutoff")
    daily = np.maximum(1 + np.array(returns), 0)
    windows = np.lib.stride_tricks.sliding_window_view(daily, horizon)
    historical = loss_summary(1 - windows.prod(axis=1), confidence)
    simulated = None
    # A large number of draws cannot remedy a thin input sample.
    if historical["var"] is not None:
        rng = np.random.Generator(np.random.PCG64(seed))
        if block_length == 1:
            draws = rng.integers(0, count, size=(paths, horizon))
        else:
            blocks = (horizon + block_length - 1) // block_length
            starts = rng.integers(0, count - block_length + 1, size=(paths, blocks))
            draws = (starts[..., None] + np.arange(block_length)).reshape(paths, -1)[:, :horizon]
        simulated = loss_summary(1 - daily[draws].prod(axis=1), confidence)
    return {
        "schemaVersion": 1, "method": ("fixed-weight-historical-and-iid-bootstrap-v1" if block_length == 1
                   else "fixed-weight-historical-and-moving-block-bootstrap-v1"),
        "source": source, "returnBasis": basis, "asOf": as_of, "weights": weights,
        "firstSession": included[0].isoformat(), "lastSession": included[-1].isoformat(),
        "sampleSessions": count, "horizonSessions": horizon, "confidence": confidence,
        "bootstrap": {"seed": seed, "requestedPaths": paths, "generator": "PCG64", "numpy": np.__version__,
                      "blockLength": block_length},
        "status": "available" if simulated is not None else "insufficient-historical-tail",
        "historical": historical, "simulated": simulated,
        "metricConventions": tail_risk_conventions(basis, historical["scenarios"], horizon, confidence),
        **({"relativeRisk": _relative_risk(included, returns, benchmark_returns, symbol=benchmark_symbol,
                                          window=rolling_window, basis=basis)} if benchmark_symbol is not None else {}),
        "limitations": [
            "Losses are fractions of initial value. Positive values represent losses.",
            "Assumes supplied rows are consecutive, aligned completed sessions. Rebalances to fixed weights each day without costs.",
            "Historical windows overlap for horizons above one session. Each sampled session preserves same-day co-movement.",
            ("Sessions are sampled independently." if block_length == 1 else
             "Non-wrapping consecutive sessions are sampled in blocks. Dependence can be lost between blocks."),
            "Scenario sensitivity to supplied returns. Source publication vintages, extreme shocks absent from the sample, and future performance are unverified.",
        ],
    }


def load_portfolio_risk(path, **options):
    limit = 32 * 1024 * 1024
    with Path(path).open("rb") as source:
        payload = source.read(limit + 1)
    if len(payload) > limit:
        raise ValueError("Portfolio return dataset exceeds 32 MiB")
    report = evaluate_portfolio_risk(json.loads(payload), **options)
    return {**report, "inputSha256": hashlib.sha256(payload).hexdigest()}
