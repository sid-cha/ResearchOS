"""Bounded, dated TradeScope research calculations and a JSON worker entry point."""

import csv
import hashlib
import json
import math
import sys
import warnings
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np
from performance_contract import performance_conventions
from quant_signals import pairs_study, strategy_study, volatility_study

EAST = ZoneInfo("America/New_York")
HORIZONS = (1, 5, 20)


def unavailable(reason, **details):
    return {"status": "insufficient-data", "reason": reason, **details}


def session_schedule(request):
    from market_archive import exchange_sessions

    requested = request["history"]["requestedFrom"]
    schedule = exchange_sessions("XNYS", requested, request["through"])
    timestamps = [datetime.fromisoformat(row["close"]) for row in schedule["sessions"]]
    dates = [ts.astimezone(EAST).date().isoformat() for ts in timestamps]
    return dates, timestamps, schedule["source"]


def aligned_history(request):
    dates, closes, calendar = session_schedule(request)
    history = request["history"]
    prices = []
    missing = {}
    for symbol in request["symbols"]:
        values = dict(history["prices"].get(symbol, ()))
        column = np.array([values.get(day, np.nan) for day in dates], dtype=float)
        column[~np.isfinite(column) | (column <= 0)] = np.nan
        prices.append(column)
        missing[symbol] = int(np.isnan(column).sum())
    matrix = np.array(prices).T
    coverage = {"provider": history["source"], "feed": history["feed"], "adjustment": history["adjustment"],
                "currency": "USD", "calendar": calendar, "fetchedAt": history["fetchedAt"],
                "requestedFrom": history["requestedFrom"], "requestedThrough": request["through"],
                "missingSessions": missing, "returnBasis": ("corporate-action-adjusted return proxy"
                 if history["adjustment"] == "ALL_CORPORATE_ACTIONS" else "split-adjusted price return")}
    return dates, closes, matrix, coverage


def latest_common(dates, prices):
    # Skip only a trailing gap. Never bridge a missing session with a multi-day return.
    complete = np.all(np.isfinite(prices), axis=1)
    eligible = np.flatnonzero(complete)
    if not len(eligible):
        return [], prices[:0]
    end = eligible[-1] + 1
    gaps = np.flatnonzero(~complete[:end])
    start = gaps[-1] + 1 if len(gaps) else 0
    return dates[start:end], prices[start:end]


def event_index(event, dates, closes):
    if len(event["anchor"]) == 10:
        return next((i for i, day in enumerate(dates) if day >= event["anchor"]), len(dates))
    anchor = datetime.fromisoformat(event["anchor"])
    return next((i for i, close in enumerate(closes) if close > anchor), len(dates))


def event_window(event, dates, closes, prices):
    start = event_index(event, dates, closes)
    entry = {"firstSession": dates[start] if start < len(dates) else None,
             "referenceClose": dates[start - 1] if 0 < start < len(dates) else None}
    before = prices[max(0, start - 126):max(0, start - 5)]
    if len(before) < 2:
        before_returns = np.empty((0, 2))
    else:
        before_returns = before[1:] / before[:-1] - 1
        before_returns = before_returns[np.all(np.isfinite(before_returns), axis=1)]
    fit = None
    if len(before_returns) >= 60 and np.std(before_returns[:, 1]) > 1e-8:
        x = np.column_stack((np.ones(len(before_returns)), before_returns[:, 1]))
        coefficients = np.linalg.lstsq(x, before_returns[:, 0], rcond=None)[0]
        errors = before_returns[:, 0] - x @ coefficients
        fit = (coefficients, errors)
    controls = prices[max(0, start - 125):max(0, start - 5)]
    prior = prices[max(0, start - 246):max(0, start - 125)]
    held_out = None
    if len(prior) > 80 and len(controls) > 40:
        prior = prior[1:] / prior[:-1] - 1
        prior = prior[np.all(np.isfinite(prior), axis=1)]
        if len(prior) >= 80 and np.std(prior[:, 1]) > 1e-8:
            design = np.column_stack((np.ones(len(prior)), prior[:, 1]))
            held_out = np.linalg.lstsq(design, prior[:, 0], rcond=None)[0]
    results = []
    for h in HORIZONS:
        row = {"sessions": h}
        if start < 1 or start + h > len(dates) or not np.all(np.isfinite(prices[start - 1:start + h])):
            results.append({**row, "status": "unavailable", "reason": "A required scheduled close is missing or pending."})
            continue
        interval = prices[start - 1:start + h]
        observed = interval[-1] / interval[0] - 1
        row.update(status="available", through=dates[start + h - 1], subjectReturn=float(observed[0]),
                   benchmarkReturn=float(observed[1]), relativeReturn=float(observed[0] - observed[1]))
        if fit:
            coefficients, errors = fit
            returns = interval[1:] / interval[:-1] - 1
            residuals = returns[:, 0] - coefficients[0] - coefficients[1] * returns[:, 1]
            # Historical reference sums use contiguous rows only. A gap in the fit
            # data can contaminate multi-day placebo intervals even when regression works.
            reference_before = before[1:] / before[:-1] - 1
            placebo = reference_before[:, 0] - coefficients[0] - coefficients[1] * reference_before[:, 1]
            placebo = np.lib.stride_tricks.sliding_window_view(placebo, h).sum(axis=1)
            placebo = placebo[np.isfinite(placebo)]
            row.update(abnormalReturn=float(residuals.sum()), referenceWindows=len(placebo))
            if len(placebo) >= 20:
                row["placeboRange"] = np.quantile(placebo, [.05, .95]).tolist()
        if held_out is not None:
            control_returns = controls[1:] / controls[:-1] - 1
            errors = control_returns[:, 0] - held_out[0] - held_out[1] * control_returns[:, 1]
            windows = errors[:len(errors) // h * h].reshape(-1, h).sum(axis=1)
            windows = windows[np.isfinite(windows)]
            reaction = interval[1:] / interval[:-1] - 1
            observed = (reaction[:, 0] - held_out[0] - held_out[1] * reaction[:, 1]).sum()
            row["heldOutControls"] = {"windows": len(windows),
                 "twoSidedEmpiricalRank": float((1 + np.sum(np.abs(windows) >= abs(observed))) / (len(windows) + 1))
                 if len(windows) >= 5 else None}
        results.append(row)
    return {**entry, "horizons": results, "estimationReturns": len(before_returns),
            "preEventBenchmarkVolatility": float(np.std(before_returns[:, 1], ddof=1)) if len(before_returns) >= 60 else None,
            "beta": float(fit[0][1]) if fit else None}


def event_study(request, dates, closes, prices):
    event = request["event"]
    report = event_window(event, dates, closes, prices)
    vol = report["preEventBenchmarkVolatility"]
    start = event_index(event, dates, closes)
    candidates = []
    if vol is not None:
        for match in request["matches"]:
            if event_index(match, dates, closes) + max(HORIZONS) > start:
                continue
            metrics = event_window(match, dates, closes, prices)
            match_vol = metrics["preEventBenchmarkVolatility"]
            if match_vol is None or metrics["horizons"][0]["status"] != "available":
                continue
            candidates.append((abs(match_vol - vol), match, metrics))
    candidates.sort(key=lambda row: (row[0], row[1]["id"]))
    seen = set()
    analogues = []
    for _, match, metrics in candidates:
        if match["episode"] in seen:
            continue
        seen.add(match["episode"])
        analogues.append({"event": match, "firstSession": metrics["firstSession"], "horizons": metrics["horizons"]})
    surprise = request.get("surprise")
    if surprise:
        surprise = {**surprise, "difference": surprise["actual"] - surprise["expectation"]}
    return {"status": "available" if any(row["status"] == "available" for row in report["horizons"]) else "pending",
            "event": event, "subject": request["symbols"][0], "benchmark": request["symbols"][1],
            **report, "analogues": analogues[:5], "otherAnnouncements": request["overlapping"], "surprise": surprise,
            "limitations": ["Uses the last scheduled close before the event session as the reference mark.",
                            "Daily bars include any earlier intraday move. Date-only anchors use the full dated session or next scheduled session.",
                            "Market model uses up to 120 pre-event returns and skips five recent sessions.",
                            "Abnormal returns are summed market-model residuals. Placebo bands are descriptive historical reference ranges.",
                            "Analogues are prior registered events in the same group, ranked by pre-event benchmark volatility.",
                            "Holdout ranks use separate, nonoverlapping pre-event control windows. The empirical rank is descriptive.",
                            "Return comparisons measure association and can include other news."]}


def stress_report(request, dates=None, closes=None, prices=None):
    weights = request["weights"]
    symbols = list(weights)
    if "shocks" in request:
        shocks = request["shocks"]
        context = {"scenario": "user-specified shocks"}
    else:
        event = request["event"]
        start = event_index(event, dates, closes)
        end = start + request["horizon"]
        if start < 1 or end > len(dates):
            return unavailable("The selected event horizon is still pending or outside coverage.", event=event)
        interval = prices[start - 1:end]
        if not np.all(np.isfinite(interval)):
            missing = [symbol for symbol, column in zip(symbols, interval.T) if np.isnan(column).any()]
            return unavailable("Required closes are missing for " + ", ".join(missing) + ".", event=event)
        relative = interval[-1] / interval[0]
        if request.get("fx"):
            fx_prices = dict(request["fx"]["rates"])
            reference_fx, last_fx = fx_prices.get(dates[start - 1]), fx_prices.get(dates[end - 1])
            if not reference_fx or not last_fx:
                return unavailable("Required FX observations are missing on the reference or final session.", event=event)
            relative *= reference_fx / last_fx
        shocks = dict(zip(symbols, (relative - 1).tolist()))
        context = {"scenario": "historical price replay", "event": event, "firstSession": dates[start],
                   "referenceClose": dates[start - 1], "through": dates[end - 1],
                   "baseCurrency": request.get("baseCurrency", "USD"), "fxSource": request.get("fx", {}).get("source")}
    positions = [{"symbol": symbol, "weight": weights[symbol], "shockReturn": shocks[symbol],
                  "contribution": weights[symbol] * shocks[symbol]} for symbol in symbols]
    total = sum(row["contribution"] for row in positions)
    scale = -request["lossLimit"] / total if total < -1e-12 else None
    if scale is not None and any(scale * shock < -1 for shock in shocks.values()):
        scale = None
    return {"status": "available", **context, "horizonSessions": request["horizon"], "positions": positions,
            "portfolioReturn": total, "lossLimit": request["lossLimit"], "reverseShockMultiple": scale,
            "limitations": ["Replays today’s entered weights as a buy-and-hold scenario over the window.",
                            "Reverse stress scales the supplied shock vector uniformly within feasible loss bounds."]}


def read_factor_csv(data, columns):
    header = None
    rows = {}
    for cell in csv.reader(data.splitlines()):
        keys = [key.strip().lower() for key in cell]
        if not header:
            if len(keys) >= len(columns) + 1 and all(col in keys[1:] for col in columns):
                header = keys
            continue
        day = keys[0] if keys else ""
        if len(day) != 8 or not day.isdigit():
            continue
        if len(cell) != len(header):
            continue
        values = [float(cell[header.index(col)]) for col in columns]
        if not all(math.isfinite(value) and -99 < value < 100 for value in values):
            continue
        iso_day = f"{day[:4]}-{day[4:6]}-{day[6:]}"
        if iso_day in rows:
            raise ValueError("Factor file contains duplicate dates")
        rows[iso_day] = [value / 100 for value in values]
    return rows


def factor_report(request, dates, prices):
    symbols = request["symbols"]
    returns = prices[1:] / prices[:-1] - 1
    held = list(request["weights"])
    indices = [symbols.index(s) for s in held]
    weights = np.array(list(request["weights"].values()))
    asset_returns = returns[:, indices]
    model = "Market and sector ETF price proxies"
    if request.get("factorCsv"):
        columns = ["mkt-rf", "smb", "hml", "rmw", "cma", "rf"]
        rows = read_factor_csv(request["factorCsv"], columns)
        momentum = read_factor_csv(request["momentumCsv"], ["mom"]) if request.get("momentumCsv") else None
        eligibility = np.array([day in rows and (momentum is None or day in momentum) for day in dates[1:]])
        assets_with_factors = np.where(eligibility[:, None], asset_returns, np.nan)
        dates_used, asset_returns = latest_common(dates[1:], assets_with_factors)
        if len(dates_used) < 80:
            return unavailable("At least 80 contiguous common daily returns with valid factor observations are required.")
        matrix = np.array([rows[day] for day in dates_used])
        y = asset_returns @ weights - matrix[:, -1]
        factors = ["Market excess", "Size", "Value", "Profitability", "Investment"]
        x = np.column_stack((np.ones(len(y)), matrix[:, :-1]))
        model = "Fama–French five factors · supplied daily file"
        if momentum is not None:
            x = np.column_stack((x, [momentum[day][0] for day in dates_used]))
            factors.append("Momentum")
            model += " + momentum"
    else:
        factors = [request["benchmark"]] + ([request["sector"]] if request["sector"] else [])
        y = asset_returns @ weights
        x = np.column_stack((np.ones(len(y)), *(returns[:, symbols.index(s)] for s in factors)))
        dates_used = dates[1:]
    if np.linalg.matrix_rank(x) != x.shape[1] or np.std(y) < 1e-10:
        return unavailable("Factor or portfolio returns have insufficient variation for a stable regression.")
    from statsmodels.regression.linear_model import OLS

    fit = OLS(y, x).fit(cov_type="HAC", cov_kwds={"maxlags": 5})
    beta = fit.params
    intervals = fit.conf_int()
    rolling = []
    for end in range(63, len(y) + 1, 21):
        segment = x[end - 63:end]
        if np.linalg.matrix_rank(segment) == x.shape[1]:
            coef = np.linalg.lstsq(segment, y[end - 63:end], rcond=None)[0]
            rolling.append({"date": dates_used[end - 1], **dict(zip(factors, coef[1:].tolist()))})
    covariance = np.atleast_2d(np.cov(asset_returns, rowvar=False))
    variance = float(weights @ covariance @ weights)
    risk = weights * (covariance @ weights) / variance if variance > 1e-14 else []
    attribution = [{"factor": factor, "beta": float(beta[i]), "interval": intervals[i].tolist(),
                    "contribution": float(beta[i] * x[:, i].sum())} for i, factor in enumerate(factors, 1)]
    return {"status": "available", "factorModel": model, "factors": attribution,
            "rollingBetas": rolling, "sampleReturns": len(y),
            "factorThrough": dates_used[-1],
            "rSquared": float(fit.rsquared), "dailyIntercept": float(beta[0]),
            "unexplainedVolatility": float(np.std(fit.resid, ddof=1) * math.sqrt(252)),
            "riskContributions": [{"symbol": symbol, "varianceShare": float(value)} for symbol, value in zip(held, risk)],
            "limitations": ["Regression includes an intercept and HAC intervals. Uploaded data is a user-supplied vintage.",
                            "Arithmetic factor contributions and variance shares can be negative."]}


def allocations(request, prices):
    from scipy.optimize import minimize
    from sklearn.covariance import LedoitWolf

    returns = prices[1:] / prices[:-1] - 1
    holdout_count = request.get("holdoutSessions", 0)
    if holdout_count and len(returns) - holdout_count < 80:
        return unavailable("Allocation holdout requires at least 80 training returns before the holdout.")
    training = returns[:-holdout_count] if holdout_count else returns
    holdout = returns[-holdout_count:] if holdout_count else None
    weights = np.array(list(request["weights"].values()))
    symbols = list(request["weights"])
    covariance = LedoitWolf().fit(training).covariance_ * 252
    if not np.all(np.diag(covariance) > 1e-12):
        return unavailable("Each holding needs variable returns to estimate concentration and risk parity.")
    n = len(weights)
    equal = np.full(n, 1 / n)
    limit = request["turnoverLimit"]
    cap = request["maxWeight"]

    def turnover(candidate):
        return .5 * float(np.abs(candidate - weights).sum())

    def summary(label, candidate):
        variance = float(candidate @ covariance @ candidate)
        row = {"name": label, "weights": dict(zip(symbols, candidate.tolist())), "annualVolatility": math.sqrt(variance),
                "turnover": turnover(candidate), "estimatedTradingCost": 2 * turnover(candidate) * request["costBps"] / 1e4,
                "withinLimits": bool(np.max(candidate) <= cap + 1e-7 and turnover(candidate) <= limit + 1e-7)}

        if holdout is not None:
            # Buy-and-hold the selected allocation after paying the modeled rebalance once.
            wealth = np.cumprod(1 + holdout, axis=0) @ candidate
            daily = wealth / np.r_[1., wealth[:-1]] - 1
            row["holdout"] = {"sessions": len(holdout), "grossReturn": float(wealth[-1] - 1),
                              "netReturn": float(max(0., 1 - row["estimatedTradingCost"]) * wealth[-1] - 1),
                              "annualVolatility": float(np.std(daily, ddof=1) * np.sqrt(252))}
        return row

    output = [summary("Current allocation", weights), summary("Equal weights", equal)]
    # The minimum turnover attainable under the cap is the weight that must be cut.
    if cap * n < 1 - 1e-9 or np.maximum(weights - cap, 0).sum() > limit + 1e-9:
        return {"status": "infeasible-constraints", "reason": "Weight caps and turnover limit are incompatible.",
                "allocations": output}
    constraints = [{"type": "eq", "fun": lambda v: v.sum() - 1},
                   {"type": "ineq", "fun": lambda v: limit - turnover(v)}]

    def risk_gap(v):
        contributions = v * (covariance @ v)
        total = contributions.sum()
        return float(np.sum((contributions / total - 1 / n) ** 2)) if total > 1e-14 else 1.0

    for name, objective in (("Minimum variance", lambda v: float(v @ covariance @ v)), ("Risk parity", risk_gap)):
        if n == 1 or limit == 0:
            output.append(summary(name, weights))
            continue
        result = minimize(objective, np.minimum(weights, cap), method="SLSQP", bounds=[(0, cap)] * n,
                          constraints=constraints, options={"ftol": 1e-10, "maxiter": 240})
        candidate = summary(name, result.x)
        if result.success and abs(result.x.sum() - 1) < 1e-7 and candidate["withinLimits"]:
            output.append(candidate)
        else:
            output.append({"name": name, "status": "unavailable", "reason": "Solver did not produce a feasible solution."})
    return {"status": "available", "allocations": output, "sampleReturns": len(training),
            **({"holdoutSessions": holdout_count} if holdout_count else {}),
            "limitations": ["Uses Ledoit–Wolf covariance shrinkage on common price returns.",
                            "Optimizers target sample risk. Trading cost is a sensitivity estimate for implementing the weight change."]}


def option_report(request):
    from scipy.optimize import brentq
    from scipy.special import ndtr

    spot, strike = request["spot"], request["strike"]
    time, rate, div, vol = request["days"] / 365, request["rate"], request["dividend"], request["volatility"]
    sign = 1 if request["right"] == "call" else -1
    american = request["style"] == "american"

    def price(s, t, v):
        if not american:
            d1 = (math.log(s / strike) + (rate - div + v * v / 2) * t) / (v * math.sqrt(t))
            d2 = d1 - v * math.sqrt(t)
            return sign * (s * math.exp(-div * t) * ndtr(sign * d1)
                           - strike * math.exp(-rate * t) * ndtr(sign * d2))
        steps = max(400, math.ceil(4 * t * (rate - div) ** 2 / (v * v)))
        if steps > 1600:
            raise ValueError("Tree requires inputs closer to its supported bounds")
        step = t / steps
        up = math.exp(v * math.sqrt(step))
        q = (math.exp((rate - div) * step) - 1 / up) / (up - 1 / up)
        discount = math.exp(-rate * step)
        stock = s * np.exp((2 * np.arange(steps + 1) - steps) * math.log(up))
        value = np.maximum(sign * (stock - strike), 0)
        for size in range(steps, 0, -1):
            stock = stock[:size] * up
            value = np.maximum(discount * (q * value[1:] + (1 - q) * value[:-1]), sign * (stock - strike))
        return float(value[0])

    if american and 4 * time * (rate - div) ** 2 >= 1600 * vol ** 2:
        return unavailable("The American tree needs higher volatility or a smaller funding and dividend spread for this expiry.")
    reference = price(spot, time, vol)
    h = spot * .01
    above, below = price(spot + h, time, vol), price(spot - h, time, vol)
    day = min(1 / 365, time / 2)
    implied = None
    if request["bid"] is not None:
        implied = {}
        lo = max(.001, abs(rate - div) * math.sqrt(4 * time / 1599)) if american else 1e-5
        low, high = price(spot, time, lo), price(spot, time, 5)
        for key in ("bid", "ask"):
            value = request[key]
            implied[key] = (brentq(lambda x: price(spot, time, x) - value, lo, 5, xtol=1e-6)
                            if low < value < high else None)
    return {"status": "available", "model": "CRR American tree" if american else "Black–Scholes–Merton European",
            "valuePerShare": float(reference), "delta": float((above - below) / (2 * h)),
            "gamma": float((above - 2 * reference + below) / (h * h)),
            "vegaPerVolPoint": float(price(spot, time, vol + .01) - reference),
            "thetaPerDay": float((price(spot, time - day, vol) - reference) / (day * 365)),
            "impliedVolatility": implied, "currency": "USD",
            "limitations": ["Theoretical per-share values use manual inputs and a continuous dividend yield.",
                            "Greeks are finite differences. Tree sensitivities depend on grid and bump sizes.",
                            "Bid/ask IV is withheld when the quote falls outside the model inversion range."]}


def rates_report(request):
    n = 2 * request["years"]
    periods = np.arange(1, n + 1)
    face, coupon, initial = request["face"], request["coupon"], request["yield"]
    flows = np.full(n, face * coupon / 2)
    flows[-1] += face
    pv = flows / (1 + initial / 2) ** periods
    value = float(pv.sum())
    macaulay = float(pv @ (periods / 2) / value)
    shocked = float(np.sum(flows / (1 + (initial + request["shockBps"] / 1e4) / 2) ** periods))
    duration = macaulay / (1 + initial / 2)
    curve = request.get("curve")
    if curve:
        curve = {**curve, "slopeBps": (curve["tenYear"] - curve["twoYear"]) * 100}
    return {"status": "available", "curve": curve, "value": value, "macaulayYears": macaulay,
            "modifiedDuration": duration, "dv01": value * duration / 10000,
            "convexity": float(pv @ (periods * (periods + 1)) / (4 * value * (1 + initial / 2) ** 2)),
            "shockedValue": shocked, "change": shocked - value,
            "limitations": ["Illustrative fixed-coupon bullet bond with semiannual payments and a flat yield.",
                            "Treasury curve quotes are published constant-maturity observations."]}


def evaluate(request):
    mode = request["mode"]
    coverage = None
    if mode == "options":
        result = option_report(request)
    elif mode == "rates":
        result = rates_report(request)
    elif mode == "stress" and "shocks" in request:
        result = stress_report(request)
    else:
        dates, closes, prices, coverage = aligned_history(request)
        if mode == "event-study":
            result = event_study(request, dates, closes, prices)
        elif mode == "stress":
            result = stress_report(request, dates, closes, prices)
        else:
            dates, prices = latest_common(dates, prices)
            coverage.update(firstCommon=dates[0] if dates else None, lastCommon=dates[-1] if dates else None,
                            commonSessions=len(dates))
            handlers = {"factors": (80, lambda: factor_report(request, dates, prices)),
                        "allocation": (80, lambda: allocations(request, prices)),
                        "strategy": (380, lambda: strategy_study(request, dates, prices[:, 0])),
                        "volatility": (240, lambda: volatility_study(dates, prices[:, 0])),
                        "pairs": (240, lambda: pairs_study(request, dates, prices))}
            minimum, calculate = handlers[mode]
            result = calculate() if len(dates) >= minimum else unavailable(
                f"This study requires at least {minimum} contiguous common closes.")
    if mode in ("strategy", "pairs") and result.get("status") == "available":
        result["metricConventions"] = performance_conventions(coverage["returnBasis"], result["evaluationSessions"])
    payload = json.dumps(request, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    context = {key: value for key, value in request.items() if key not in ("history", "matches", "overlapping", "factorCsv", "momentumCsv", "fx")}
    return {"schemaVersion": 1, "methodVersion": mode + "-v1", "study": mode, "coverage": coverage,
            "inputs": context, "inputSha256": hashlib.sha256(payload).hexdigest(), **result}


if __name__ == "__main__":
    try:
        # Some near-singular inputs are rejected explicitly by the calculations.
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            print(json.dumps(evaluate(json.load(sys.stdin)), allow_nan=False))
    except (ValueError, KeyError, TypeError, ArithmeticError, np.linalg.LinAlgError):
        sys.exit(2)
