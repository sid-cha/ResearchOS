"""Out-of-sample price-return studies for the TradeScope research workspace."""

import math

import numpy as np

from performance_contract import TRADING_DAYS, metrics, moving_block_indices, realized_return_path


def trend_signals(prices, period):
    means = np.lib.stride_tricks.sliding_window_view(prices, period).mean(axis=1)
    desired = np.zeros(len(prices))
    desired[period - 1:] = prices[period - 1:] > means
    return desired


def mean_reversion_signals(prices, period=20, threshold=1):
    """Long when the observed close is one sample standard deviation below its prior window."""
    desired = np.zeros(len(prices))
    if len(prices) <= period:
        return desired
    history = np.lib.stride_tricks.sliding_window_view(prices[:-1], period)
    sigma = history.std(axis=1, ddof=1)
    desired[period:] = (sigma > 1e-12) & (prices[period:] < history.mean(axis=1) - threshold * sigma)
    return desired


def fixed_strategy_comparators(prices, start, cost, request):
    momentum_window = request.get("momentumSessions", 20)
    threshold = request.get("reversionZ", 1)
    if type(momentum_window) is not int or not 2 <= momentum_window <= 100 or not 0.25 <= threshold <= 4:
        raise ValueError("Invalid fixed strategy parameters")
    momentum = np.zeros(len(prices))
    momentum[momentum_window:] = prices[momentum_window:] > prices[:-momentum_window]
    inputs = [
        ("fixed-sma-20", "Fixed 20-session SMA", trend_signals(prices, 20)),
        ("fixed-mean-reversion-20", f"20-session mean reversion (z < −{threshold:g})",
         mean_reversion_signals(prices, threshold=threshold)),
        ("fixed-momentum", f"Fixed {momentum_window}-session momentum", momentum),
        ("no-trade", "No trade", np.zeros(len(prices))),
    ]
    comparisons = []
    for method, label, weights in inputs:
        # Start flat and use the same decision, execution and holdout dates as
        # the adaptive run. No fixed parameters are selected on these returns.
        weights[:start] = 0
        gross, net, turnover = replay_weights(prices[:, None], weights[:, None], cost)
        comparisons.append({
            "method": method, "label": label, "net": metrics(net[start:]),
            "gross": metrics(gross[start:]), "tradedSides": float(turnover[start:].sum()),
        })
    return comparisons


def replay_weights(prices, weights, cost, daily_borrow=0):
    # The signal known at one close is executed at the following close.
    executed = np.zeros_like(weights)
    executed[1:] = weights[:-1]
    price_relatives = prices[1:] / prices[:-1]
    gross = np.sum((price_relatives - 1) * executed[:-1], axis=1)
    borrow = -np.minimum(0, executed[:-1]).sum(axis=1) * daily_borrow
    wealth_before_trade = 1 + gross - borrow
    marked = np.divide(executed[:-1] * price_relatives, wealth_before_trade[:, None],
                       out=np.zeros_like(executed[:-1]), where=wealth_before_trade[:, None] > 1e-12)
    turnover = np.abs(executed[1:] - marked).sum(axis=1)
    net = np.maximum(wealth_before_trade, 0) * np.maximum(1 - cost * turnover, 0) - 1
    depleted = np.flatnonzero(net <= -1)
    if len(depleted):
        turnover[depleted[0] + 1:] = 0
    return gross, net, turnover


def strategy_robustness(request, prices, desired, holdout_start, strategy_net, baseline_net):
    block = request.get("bootstrapBlockSessions", 5)
    seed = request.get("bootstrapSeed", 42)
    if type(block) is not int or not 1 <= block <= 20 or type(seed) is not int or not 0 <= seed <= 4294967295:
        raise ValueError("Invalid study block length or seed")
    count = len(strategy_net)
    paths = 2000
    minimum = max(60, 4 * block)
    cost_bps = request["costBps"]
    sensitivity = []
    for bps in sorted({0.0, cost_bps, min(1000, 2*cost_bps), min(1000, cost_bps+10)}):
        _, repriced, turnover = replay_weights(prices[:, None], desired[:, None], bps / 10000)
        sensitivity.append({"oneWayCostBps": bps, "tradedSides": float(turnover[holdout_start:].sum()),
                            "net": metrics(repriced[holdout_start:])})
    report = {
        "schemaVersion": 1, "method": "paired-moving-block-net-excess-v1", "benchmark": "buy-and-hold",
        "status": "insufficient-aligned-sessions", "sampleSessions": count, "minimumSessions": minimum,
        "blockSessions": block, "seed": seed, "paths": paths, "rng": "PCG64", "numpyVersion": np.__version__,
        "confidence": 0.95, "annualizationSessions": TRADING_DAYS, "costSensitivity": sensitivity,
        "annualizedMeanExcess": None, "interval": None,
        "scope": ("Historical interval conditional on the realized strategy and benchmark paths. "
                  "Cost sensitivity keeps the original strategy selections and signals fixed."),
    }
    if count < minimum:
        return report
    paired = realized_return_path(strategy_net)[0] - realized_return_path(baseline_net)[0]
    draws = moving_block_indices(np.random.Generator(np.random.PCG64(seed)), count, paths, count, block)
    means = paired[draws].mean(axis=1) * TRADING_DAYS
    return {**report, "status": "available", "annualizedMeanExcess": float(paired.mean() * TRADING_DAYS),
            "interval": [float(value) for value in np.quantile(means, [0.025, 0.975])]}


def strategy_study(request, dates, prices):
    period_choices = (20, 50, 100)
    cost = request["costBps"] / 10000
    training, fold_length = 252, 63
    choices = {period: trend_signals(prices, period) for period in period_choices}
    training_returns = {period: replay_weights(prices[:, None], weights[:, None], cost)[1]
                        for period, weights in choices.items()}
    # All scoring windows start after the longest feature warm-up. Each selection
    # uses returns completed by the decision close. Its position trades at the next close.
    def score(period, start, end):
        sample = training_returns[period][start:end]
        sigma = float(np.std(sample, ddof=1))
        return float(np.mean(sample) / sigma) if sigma > 1e-12 else -math.inf

    desired = np.zeros(len(prices))
    folds = []
    for i in range(training, len(prices) - 1, fold_length):
        end = min(i + fold_length, len(prices) - 1)
        leaderboard = {period: score(period, max(100, i - training), i) for period in period_choices}
        chosen = max(period_choices, key=leaderboard.get)
        if not math.isfinite(leaderboard[chosen]):
            folds.append({"decision": dates[i], "through": dates[end], "period": None})
            continue
        desired[i:end] = choices[chosen][i:end]
        folds.append({"decision": dates[i], "through": dates[end], "period": chosen})
    gross, net, turnover = replay_weights(prices[:, None], desired[:, None], cost)
    buy_hold = np.ones(len(prices) - training)
    _, baseline, _ = replay_weights(prices[training:, None], buy_hold[:, None], cost)
    gross, net, turnover = gross[training:], net[training:], turnover[training:]
    robustness = (strategy_robustness(request, prices, desired, training, net, baseline)
                  if request.get("includeRobustness") is True else None)
    return {"status": "available", "symbol": request["symbols"][0], "firstEvaluationClose": dates[training],
            "lastEvaluationClose": dates[-1], "evaluationSessions": len(net), "folds": folds,
            "net": metrics(net), "gross": metrics(gross), "buyAndHold": metrics(baseline),
            "fixedComparators": fixed_strategy_comparators(prices, training, cost, request),
            "tradedSides": float(turnover.sum()), "oneWayCostBps": request["costBps"],
            "candidatesPerFold": list(period_choices),
            "deflatedSharpe": None,
            **({"robustness": robustness} if robustness is not None else {}),
            "limitations": ["Period selection uses only prior completed closes. Each signal executes at the following close.",
                            "Fixed benchmarks start flat at the holdout boundary and apply the same costs.",
                            "Costs are entered all-in estimates per traded side. Remaining holdings are marked to the final close.",
                            "Sharpe uses zero cash return. Deflated Sharpe requires an independent research-trial record."]}


def volatility_study(dates, prices):
    from arch import arch_model

    returns = prices[1:] / prices[:-1] - 1
    split = int(len(returns) * .70)
    train, test = returns[:split], returns[split:]
    if float(np.var(train)) < 1e-12:
        return {"status": "insufficient-data", "reason": "Training prices have too little return variation."}
    fitted = arch_model(train * 100, mean="Zero", vol="GARCH", p=1, q=1, dist="t", rescale=False).fit(
        disp="off", show_warning=False
    )
    p = fitted.params
    if fitted.convergence_flag or not np.all(np.isfinite(p)):
        return {"status": "model-unavailable", "reason": "GARCH estimation did not converge."}
    decay = .94
    ewma = float(np.mean(train[:20] ** 2))
    for value in train:
        ewma = decay * ewma + (1 - decay) * value ** 2
    omega = float(p["omega"]) / 10000
    alpha, beta = float(p["alpha[1]"]), float(p["beta[1]"])
    garch = omega + alpha * train[-1] ** 2 + beta * (float(fitted.conditional_volatility[-1]) / 100) ** 2
    scores = {"EWMA": [], "GARCH-t": []}
    for realized in test:
        for model, variance in (("EWMA", ewma), ("GARCH-t", garch)):
            variance = max(float(variance), 1e-12)
            scores[model].append(math.log(variance) + float(realized) ** 2 / variance)
        ewma = decay * ewma + (1 - decay) * realized ** 2
        garch = omega + alpha * realized ** 2 + beta * garch
    rows = [{"model": model, "meanQLIKE": float(np.mean(scores[model])),
             "nextSessionVolatility": math.sqrt(max(0, variance))}
            for model, variance in (("EWMA", ewma), ("GARCH-t", garch))]
    return {"status": "available", "trainingThrough": dates[split], "testFrom": dates[split + 1],
            "evaluationSessions": len(test), "models": rows, "garchPersistence": alpha + beta,
            "limitations": ["GARCH parameters fit on the initial 70% of returns and remain fixed through the holdout.",
                            "Both one-step forecasts use only earlier returns. QLIKE is lower-is-better using squared daily return as the variance proxy."]}


def pairs_study(request, dates, prices):
    from statsmodels.tsa.stattools import coint

    logged = np.log(prices)
    split = int(len(logged) * .70)
    train = logged[:split]
    if np.min(np.std(train, axis=0)) <= 1e-9:
        return {"status": "insufficient-data", "reason": "Each leg needs variable training prices."}
    intercept, beta = np.linalg.lstsq(np.column_stack((np.ones(split), train[:, 1])), train[:, 0], rcond=None)[0]
    stat, pvalue, _ = coint(train[:, 0], train[:, 1], trend="c", maxlag=5)
    spread = logged[:, 0] - beta * logged[:, 1] - intercept
    sigma = np.std(spread[:split], ddof=1)
    coverage = {"symbols": request["symbols"], "trainingThrough": dates[split - 1], "holdoutFrom": dates[split],
                "hedgeRatio": float(beta), "cointegrationP": float(pvalue) if np.isfinite(pvalue) else None}
    if not np.isfinite(stat) or not np.isfinite(pvalue) or pvalue >= .05 or sigma < 1e-8 or beta <= 0:
        return {"status": "signal-withheld", "reason": "Training evidence for a stable, positive hedge ratio was insufficient.", **coverage}
    holdout = logged[split:]
    holdout_beta = np.linalg.lstsq(np.column_stack((np.ones(len(holdout)), holdout[:, 1])), holdout[:, 0], rcond=None)[0][1]
    # Held-out beta is diagnostic only. Execution uses the original hedge ratio.
    phi = np.linalg.lstsq(np.column_stack((np.ones(split - 1), spread[:split - 1])), spread[1:split], rcond=None)[0][1]
    half_life = -math.log(2) / math.log(phi) if 0 < phi < 1 else None
    weights = np.zeros_like(prices)
    hedge = np.array([1., -beta]) / (1 + beta)
    position = 0
    z = spread / sigma
    for i in range(split - 1, len(z) - 1):
        if position and (abs(z[i]) <= .5 or position * z[i] >= 0):
            position = 0
        elif not position and abs(z[i]) >= 2:
            position = -np.sign(z[i])
        weights[i] = position * hedge
    gross, net, turnover = replay_weights(prices, weights, request["costBps"] / 10000,
                                          request["borrowBps"] / 10000 / TRADING_DAYS)
    first = split - 1
    return {"status": "available", **coverage, "holdoutHedgeRatio": float(holdout_beta),
            "trainingHalfLifeSessions": half_life, "latestZScore": float(z[-1]),
            "evaluationSessions": len(net[first:]), "tradedNotional": float(turnover[first:].sum()),
            "gross": metrics(gross[first:]), "net": metrics(net[first:]),
            "limitations": ["Training hedge ratio and spread scale remain fixed during the holdout.",
                            "Uses a two-leg close-price simulation, fixed gross exposure and assumed borrow availability.",
                            "Entry is 2 standard deviations and exit is within 0.5 or at a spread sign reversal."] }
