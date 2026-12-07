"""Shared QuantCore report conventions and existing performance/risk calculators."""

import math
from decimal import Decimal

import numpy as np

MIN_TAIL_SCENARIOS = 10

TRADING_DAYS = 252


def moving_block_indices(rng, observations, paths, horizon, block_length):
    """Draw consecutive, non-wrapping blocks using a caller-owned generator."""
    if block_length == 1:
        return rng.integers(0, observations, size=(paths, horizon))
    blocks = (horizon + block_length - 1) // block_length
    starts = rng.integers(0, observations - block_length + 1, size=(paths, blocks))
    return (starts[..., None] + np.arange(block_length)).reshape(paths, -1)[:, :horizon]


def realized_return_path(returns):
    returns = np.asarray(returns)
    fail = np.flatnonzero(returns <= -1)
    if len(fail):
        returns = returns.copy()
        returns[fail[0]] = -1
        returns[fail[0] + 1:] = 0
    return returns, bool(len(fail))


def metrics(returns):
    returns, depleted = realized_return_path(returns)
    wealth = np.r_[1., np.cumprod(1 + returns)]
    loss = 1 - wealth / np.maximum.accumulate(wealth)
    sigma = np.std(returns, ddof=1)
    return {"totalReturn": float(wealth[-1] - 1), "maxDrawdown": float(loss.max()), "depleted": depleted,
            "annualVolatility": float(sigma * math.sqrt(TRADING_DAYS)),
            "annualSharpe": float(np.mean(returns) / sigma * math.sqrt(TRADING_DAYS)) if sigma > 1e-12 else None}


def loss_summary(losses, confidence):
    """Empirical inverse CDF and average of the worst probability mass."""
    count = len(losses)
    tail = count * (1 - Decimal(str(confidence)))
    if tail < MIN_TAIL_SCENARIOS:
        return {"scenarios": count, "tailMassInScenarios": float(tail), "var": None, "expectedShortfall": None}
    values = np.sort(losses)
    whole = int(tail)
    fraction = float(tail - whole)
    boundary = count - whole - 1
    total = values[count - whole:].sum() + fraction * values[boundary]
    return {
        "scenarios": count, "tailMassInScenarios": float(tail),
        "var": float(values[boundary]), "expectedShortfall": float(total / float(tail)),
    }


def performance_conventions(return_basis, sample_count):
    return {
        "schemaVersion": 1, "kind": "performance", "returnBasis": return_basis,
        "sampleCount": sample_count, "horizonSessions": 1, "periodsPerYear": TRADING_DAYS,
        "cashRate": 0, "volatilityDegreesOfFreedom": 1
    }


def tail_risk_conventions(return_basis, sample_count, horizon, confidence):
    return {
        "schemaVersion": 1, "kind": "tail-risk", "returnBasis": return_basis,
        "sampleCount": sample_count, "horizonSessions": horizon,
        "confidence": confidence, "minimumTailScenarios": MIN_TAIL_SCENARIOS,
        "lossSign": "positive-is-loss", "quantileMethod": "empirical-inverse-cdf",
        "expectedShortfallMethod": "worst-probability-mass"
    }
