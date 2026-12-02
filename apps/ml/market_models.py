"""Offline, chronological next-candle classification from an intraday archive."""

from collections import Counter, defaultdict
from datetime import timedelta
import warnings

import numpy as np
from scipy.special import softmax
from sklearn.exceptions import ConvergenceWarning
from sklearn.feature_extraction import DictVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from market_archive import utc_text, validated_snapshot
from market_inputs import MarketInputs, finite, timestamp

LABELS = ["up", "down", "neutral"]
LOOKBACK = 3
MIN_TRAIN, MIN_CALIBRATION, MIN_TEST = 60, 20, 20
TEMPERATURES = (1.0, 0.75, 0.5, 1.25, 1.5, 2.0, 3.0, 4.0)


def candle_pattern(bar, prior):
    opens, high, low, close = (bar[k] for k in ("open", "high", "low", "close"))
    if prior:
        previous_open, previous_close = prior["open"], prior["close"]
        if previous_close < previous_open and close > opens and opens <= previous_close and close >= previous_open:
            return "bullishEngulfing"
        if previous_close > previous_open and close < opens and opens >= previous_close and close <= previous_open:
            return "bearishEngulfing"
    body = abs(close - opens)
    if body <= (high - low) * 0.1:
        return "doji"
    if min(opens, close) - low >= 2 * body and high - max(opens, close) <= body:
        return "hammer"
    if high - max(opens, close) >= 2 * body and min(opens, close) - low <= body:
        return "shootingStar"
    return "up" if close > opens else "down"


def research_rows(snapshot, inputs, cutoff, spread_aware):
    step = timedelta(minutes={"1Min": 1, "5Min": 5}[snapshot["interval"]])
    sessions = [(timestamp(row["open"]), timestamp(row["close"])) for row in snapshot["calendar"]["sessions"]]
    actions = [timestamp(row["effectiveAt"]) for row in snapshot.get("corporateActions", {}).get("events", [])]
    session_index = action_index = 0
    rows, history = [], []
    group, previous = 0, None
    coverage = Counter()
    for bar in snapshot["bars"]:
        start = timestamp(bar["time"])
        decision = start + step
        if decision > cutoff:
            break
        previous_boundary = (session_index, action_index)
        while start >= sessions[session_index][1]:
            session_index += 1
        while action_index < len(actions) and actions[action_index] <= start:
            action_index += 1
        if previous is None or start != previous + step or previous_boundary != (session_index, action_index):
            history.clear()
            group += 1

        session_open, session_close = sessions[session_index]
        session_fraction = (start - session_open) / (session_close - session_open)
        features = {"pattern": candle_pattern(bar, history[-1] if history else None)}
        prior_return = bar["close"] / history[-1]["close"] - 1 if history else None
        if prior_return is not None:
            features["oneBarReturn"] = prior_return
        features["sessionFraction"] = session_fraction
        if len(history) == LOOKBACK:
            features["trend"] = bar["close"] / history[0]["close"] - 1
            average = sum(item["volume"] for item in history) / LOOKBACK
            if average > 0:
                features["relativeVolume"] = bar["volume"] / average

        market = {key: value for key, value in inputs.at(start, decision, session_open).items() if finite(value)}
        coverage.update(market.keys())
        spread = market.get("spreadBps")
        band_bps = (None if spread is None else max(5, spread)) if spread_aware else 5
        rows.append({
            "features": features, "market": market, "group": group, "close": bar["close"],
            "time": decision, "band": None if band_bps is None else band_bps / 10_000,
        })
        history.append(bar)
        history = history[-LOOKBACK:]
        previous = start
    return rows, dict(coverage)


def outcome(change, band):
    return 0 if change > band else 1 if change < -band else 2


def samples(rows, horizon, start, stop):
    """Keep labels and lookbacks inside each partition and use disjoint windows."""
    index = start + LOOKBACK
    selected = []
    while index + horizon < stop:
        current, target = rows[index], rows[index + horizon]
        prior = rows[index - LOOKBACK]
        if current["band"] is not None and prior["group"] == target["group"]:
            label = outcome(target["close"] / current["close"] - 1, current["band"])
            selected.append((current, label))
            index += horizon + LOOKBACK + 1
        else:
            index += 1
    return selected


def design_matrix(examples, include_market):
    return [
        {**row["features"], **row["market"]} if include_market else row["features"]
        for row, _ in examples
    ]


def losses(probabilities, labels):
    actual = np.eye(len(LABELS))[labels]
    return {
        "brier": np.square(probabilities - actual).sum(axis=1),
        "logLoss": -np.log(np.clip(probabilities[np.arange(len(labels)), labels], 1e-15, 1)),
    }


def fit_predict(training, calibration, test, include_market):
    labels = np.array([label for _, label in training])
    cal_labels = np.array([label for _, label in calibration])
    model = make_pipeline(DictVectorizer(sparse=False), StandardScaler(), LogisticRegression(max_iter=500))
    with warnings.catch_warnings():
        warnings.simplefilter("error", ConvergenceWarning)
        model.fit(design_matrix(training, include_market), labels)
    cal_logits = model.decision_function(design_matrix(calibration, include_market))
    temperature = min(TEMPERATURES, key=lambda value: losses(
        softmax(cal_logits / value, axis=1), cal_labels
    )["logLoss"].mean())
    logits = model.decision_function(design_matrix(test, include_market))
    return softmax(logits, axis=1), softmax(logits / temperature, axis=1), temperature


def evaluate_horizon(rows, horizon, has_market):
    count = len(rows)
    midpoint = count // 2
    folds, totals = [], defaultdict(list)
    for fold in range(3):
        test_start = midpoint + (count - midpoint) * fold // 3
        test_end = midpoint + (count - midpoint) * (fold + 1) // 3
        calibration_start = (test_start * 4) // 5
        training = samples(rows, horizon, 0, calibration_start)
        calibration = samples(rows, horizon, calibration_start, test_start)
        test = samples(rows, horizon, test_start, test_end)
        training_labels = {label for _, label in training}
        calibration_labels = {label for _, label in calibration}
        metadata = {
            "trainingN": len(training), "calibrationN": len(calibration), "testN": len(test),
            "calibrationClasses": [LABELS[i] for i in sorted(calibration_labels)],
            "testFrom": utc_text(rows[test_start]["time"]) if test_start < test_end else None,
            "testThrough": utc_text(rows[test_end - 1]["time"]) if test_start < test_end else None,
        }
        folds.append(metadata)
        if (len(training) < MIN_TRAIN or len(calibration) < MIN_CALIBRATION or len(test) < MIN_TEST
                or len(training_labels) != len(LABELS) or len(calibration_labels) != len(LABELS)):
            metadata.update(abstained=True, reason="Insufficient samples or outcome classes for fit, calibration, or test")
            continue

        metadata.update(abstained=False, temperatures={})
        labels = np.array([label for _, label in test])
        unconditional = np.ones(len(LABELS))
        by_pattern = defaultdict(lambda: np.ones(len(LABELS)))
        for row, label in training:
            unconditional[label] += 1
            by_pattern[row["features"]["pattern"]][label] += 1
        conditional = [by_pattern.get(row["features"]["pattern"], unconditional) for row, _ in test]
        normalized = np.array(conditional)
        probabilities = {
            "unconditional": np.tile(unconditional / unconditional.sum(), (len(test), 1)),
            "candlePattern": normalized / normalized.sum(axis=1, keepdims=True),
            "persistence": np.eye(len(LABELS))[
                [outcome(row["features"]["oneBarReturn"], row["band"]) for row, _ in test]
            ],
        }
        try:
            for name, include_market in (("ohlcv", False), ("ohlcvAndMarketInputs", True)):
                if include_market and not has_market:
                    continue
                raw, calibrated, temperature = fit_predict(training, calibration, test, include_market)
                probabilities[name], probabilities[f"{name}Calibrated"] = raw, calibrated
                metadata["temperatures"][name] = temperature
        except ConvergenceWarning:
            metadata.update(abstained=True, reason="Logistic optimizer did not converge")
            continue
        for name, prediction in probabilities.items():
            totals[name].append(losses(prediction, labels))

    scored = sum(fold["testN"] for fold in folds if not fold["abstained"])
    return {
        "horizon": horizon, "scoredN": scored, "abstained": scored == 0,
        "scores": {
            name: {
                metric: round(float(np.concatenate([score[metric] for score in results]).mean()), 6)
                for metric in ("brier", "logLoss")
            }
            for name, results in totals.items()
        },
        "folds": folds,
    }


def train_research_models(archive, market_paths, *, as_of=None, spread_aware=False):
    snapshot = validated_snapshot(archive)
    inputs = MarketInputs(market_paths, snapshot["symbol"])
    cutoff = timestamp(as_of or snapshot["capturedAt"])
    if cutoff > timestamp(snapshot["capturedAt"]):
        raise ValueError("Research cutoff cannot exceed snapshot capture time")
    if spread_aware and "quotes" not in inputs.records:
        raise ValueError("Spread-aware labeling requires a quote export")
    rows, coverage = research_rows(snapshot, inputs, cutoff, spread_aware)
    return {
        "schemaVersion": 1, "method": "chronological-multinomial-logistic-v1",
        "labelOrder": LABELS, "neutralBand": "max(5 bps, decision-time spread)" if spread_aware else "5 bps",
        "snapshotSha256": snapshot["sha256"], "symbol": snapshot["symbol"], "asOf": utc_text(cutoff),
        "barFeed": snapshot["feed"], "marketInputs": inputs.provenance, "featureCoverage": coverage,
        "completedBars": len(rows), "calendarSource": snapshot["calendar"]["source"],
        "corporateActionsWithoutPublicationTime": sum(
            event["knownAt"] is None for event in snapshot.get("corporateActions", {}).get("events", [])
        ),
        "horizons": [evaluate_horizon(rows, horizon, bool(coverage)) for horizon in range(1, 6)],
        "limitations": [
            "Offline evaluation of supplied archives. Raw bar publication vintage and historical quote coverage are user-supplied.",
            "Trade direction is estimated from a recent available midpoint. Unknown trade direction is excluded from signed volume.",
            "Temperature is fitted on an earlier calibration partition. No model or forecast is deployed.",
        ],
    }
