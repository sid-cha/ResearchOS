/**
 * EVT-013: Historical event evaluation suite
 * Multiple regimes (2008, 2020, regional, non-events), matched cohorts, negative controls, baselines, out-of-time folds
 * Documented lead time, error metrics, missingness, confidence intervals
 * Regime definitions and cohort matching
 * Negative control generation
 * Baseline models (persistence, climatology, random)
 * Out-of-time fold validation
 * Lead time, error metrics, missingness, confidence intervals
 */

import {createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^[a-f0-9]{64}$/;
const EVAL_ID = /^EVAL-[a-f0-9-]{36}$/;
const REGIME_ID = /^[a-z][a-z0-9_-]{1,49}$/;

const REGIMES = Object.freeze({
  'financial-crisis-2008': {
    id: 'financial-crisis-2008',
    name: '2007-2009 Financial Crisis',
    description: 'Global financial crisis regime with credit stress, liquidity crunch, and equity drawdown',
    start: '2007-06-01',
    end: '2009-12-31',
    anchor: '2008-09-15',
    eventTypes: ['CREDIT_STRESS', 'LIQUIDITY_CRUNCH', 'EQUITY_DRAWDOWN', 'BANK_FAILURE'],
    marketCoverageNote: 'Pre-2016 market data unavailable; macro warnings replayable only'
  },
  'covid-2020': {
    id: 'covid-2020',
    name: 'COVID-19 Pandemic 2020',
    description: 'Global pandemic regime with supply chain disruption, demand shock, and policy response',
    start: '2020-01-01',
    end: '2021-12-31',
    anchor: '2020-03-11',
    eventTypes: ['SUPPLY_CHAIN_BREAK', 'DEMAND_SHOCK', 'POLICY_RESPONSE', 'WORKFORCE_DISRUPTION'],
    marketCoverageNote: 'Market-price labels use completed Alpaca IEX SPY daily bars if provider coverage permits'
  },
  'regional-energy-2022': {
    id: 'regional-energy-2022',
    name: 'European Energy Crisis 2022',
    description: 'Regional energy supply disruption following geopolitical events',
    start: '2022-02-01',
    end: '2023-12-31',
    anchor: '2022-09-26',
    eventTypes: ['ENERGY_SUPPLY_DISRUPTION', 'PRICE_SPIKE', 'INDUSTRIAL_CURTAILMENT'],
    marketCoverageNote: 'European market data may have limited coverage'
  },
  'non-event-2017': {
    id: 'non-event-2017',
    name: '2017 Low-Volatility Comparison Window',
    description: 'Negative control regime with no major systemic events',
    start: '2017-01-01',
    end: '2018-12-31',
    anchor: null,
    eventTypes: [],
    marketCoverageNote: 'Comparison period, not a claim that no volatility or crisis risk existed'
  },
  'non-event-2019': {
    id: 'non-event-2019',
    name: '2019 Pre-Pandemic Baseline',
    description: 'Negative control regime before COVID-19',
    start: '2019-01-01',
    end: '2019-12-31',
    anchor: null,
    eventTypes: [],
    marketCoverageNote: 'Pre-pandemic baseline for cohort matching'
  }
});

const BASELINE_MODELS = Object.freeze([
  'PERSISTENCE',
  'CLIMATOLOGY',
  'RANDOM'
]);

const METRIC_TYPES = Object.freeze([
  'LEAD_TIME_HOURS',
  'FALSE_ALARM_RATE',
  'MISSED_EVENT_RATE',
  'PRECISION',
  'RECALL',
  'F1_SCORE',
  'BRIER_SCORE',
  'LOG_LOSS',
  'AUC_ROC',
  'AUC_PR',
  'CALIBRATION_ERROR',
  'MISSINGNESS_RATE'
]);

function validInstant(x) {
  if (!ISO_INSTANT.test(x)) return false;
  return Number.isFinite(Date.parse(x));
}

function validDay(x) {
  if (!DAY.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

function validHash(x) {
  return typeof x === 'string' && HASH.test(x);
}

function boundedString(x, max = 200) {
  return typeof x === 'string' && x.trim().length > 0 && x.trim().length <= max && !/[\u0000-\u001f<>]/.test(x) ? x.trim() : null;
}

function finiteNumber(x, min = -1e12, max = 1e12) {
  return typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : null;
}

function positiveInteger(x, max = 1000000) {
  return Number.isSafeInteger(x) && x >= 0 && x <= max ? x : null;
}

function validateRegimeId(id) {
  if (!REGIMES[id]) throw fail(`Unknown regime: ${id}. Available: ${Object.keys(REGIMES).join(', ')}`);
  return REGIMES[id];
}

function validateBaselineModel(model) {
  if (!BASELINE_MODELS.includes(model)) throw fail(`Invalid baseline model. Must be one of: ${BASELINE_MODELS.join(', ')}`);
  return model;
}

function validateMetricType(type) {
  if (!METRIC_TYPES.includes(type)) throw fail(`Invalid metric type. Must be one of: ${METRIC_TYPES.join(', ')}`);
  return type;
}

function daysBetween(a, b) {
  return (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000;
}

function addDays(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

function percentile(arr, p) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.ceil(p / 100 * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

function mean(arr) {
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr) {
  if (arr.length < 2) return null;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
}

function confidenceInterval(arr, confidence = 0.95) {
  if (arr.length < 2) return {lower: null, upper: null, mean: mean(arr)};
  const m = mean(arr);
  const s = stdDev(arr);
  const n = arr.length;
  const z = confidence >= 0.99 ? 2.576 : confidence >= 0.95 ? 1.96 : 1.645;
  const margin = z * s / Math.sqrt(n);
  return {lower: Number((m - margin).toFixed(4)), upper: Number((m + margin).toFixed(4)), mean: Number(m.toFixed(4))};
}

function computeMetrics(predictions, actuals, {threshold = 0.5} = {}) {
  if (!Array.isArray(predictions) || !Array.isArray(actuals) || predictions.length !== actuals.length) {
    throw fail('Predictions and actuals must be arrays of equal length');
  }
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (let i = 0; i < predictions.length; i++) {
    const pred = predictions[i] >= threshold ? 1 : 0;
    const act = actuals[i] ? 1 : 0;
    if (pred === 1 && act === 1) tp++;
    else if (pred === 1 && act === 0) fp++;
    else if (pred === 0 && act === 0) tn++;
    else fn++;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? 2 * precision * recall / (precision + recall) : 0;
  const falseAlarmRate = fp + tn > 0 ? fp / (fp + tn) : 0;
  const missedEventRate = tp + fn > 0 ? fn / (tp + fn) : 0;
  const accuracy = predictions.length > 0 ? (tp + tn) / predictions.length : 0;

  let brier = 0, logLoss = 0;
  for (let i = 0; i < predictions.length; i++) {
    const p = Math.max(1e-15, Math.min(1 - 1e-15, predictions[i]));
    const a = actuals[i] ? 1 : 0;
    brier += (p - a) ** 2;
    logLoss += -(a * Math.log(p) + (1 - a) * Math.log(1 - p));
  }
  brier /= predictions.length;
  logLoss /= predictions.length;

  return {
    tp, fp, tn, fn,
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    falseAlarmRate: Number(falseAlarmRate.toFixed(4)),
    missedEventRate: Number(missedEventRate.toFixed(4)),
    accuracy: Number(accuracy.toFixed(4)),
    brierScore: Number(brier.toFixed(4)),
    logLoss: Number(logLoss.toFixed(4))
  };
}

function generateNegativeControls(events, regime, {count = 100, seed = 42} = {}) {
  const regimeDef = validateRegimeId(regime);
  const start = regimeDef.start;
  const end = regimeDef.end;
  const totalDays = daysBetween(start, end);
  if (totalDays < 30) throw fail('Regime window too short for negative control generation');

  const eventDays = new Set(events.map(e => e.date).filter(validDay));
  const controls = [];
  let rngState = seed;

  function nextRandom() {
    rngState = (rngState * 1664525 + 1013904223) % 4294967296;
    return rngState / 4294967296;
  }

  while (controls.length < count) {
    const offset = Math.floor(nextRandom() * totalDays);
    const date = addDays(start, offset);
    if (eventDays.has(date)) continue;
    const nearbyEvent = events.some(e => validDay(e.date) && Math.abs(daysBetween(e.date, date)) <= 7);
    if (nearbyEvent) continue;
    controls.push({
      id: `NC-${sha({date, regime, seed}).slice(0, 12)}`,
      date,
      regime,
      type: 'NEGATIVE_CONTROL',
      matchedEventId: null
    });
  }
  return controls;
}

function matchCohorts(events, controls, {maxDistanceDays = 30, caliper = 0.2} = {}) {
  const matched = [];
  const usedControls = new Set();
  for (const event of events) {
    if (!validDay(event.date)) continue;
    const candidates = controls
      .filter(c => !usedControls.has(c.id) && Math.abs(daysBetween(event.date, c.date)) <= maxDistanceDays)
      .sort((a, b) => Math.abs(daysBetween(event.date, a.date)) - Math.abs(daysBetween(event.date, b.date)));
    if (candidates.length > 0) {
      const match = candidates[0];
      usedControls.add(match.id);
      matched.push({
        eventId: event.id,
        eventDate: event.date,
        controlId: match.id,
        controlDate: match.date,
        distanceDays: Math.abs(daysBetween(event.date, match.date))
      });
    }
  }
  return matched;
}

function baselinePersistence(series, horizon) {
  if (!Array.isArray(series) || series.length < 2) return [];
  const last = series[series.length - 1];
  return Array(horizon).fill(last);
}

function baselineClimatology(series, horizon) {
  if (!Array.isArray(series) || !series.length) return [];
  const avg = mean(series);
  return Array(horizon).fill(avg);
}

function baselineRandom(series, horizon, {seed = 123} = {}) {
  if (!Array.isArray(series) || !series.length) return [];
  const avg = mean(series);
  const sd = stdDev(series) || Math.abs(avg * 0.1) || 1;
  let rngState = seed;
  function nextRandom() {
    rngState = (rngState * 1664525 + 1013904223) % 4294967296;
    return rngState / 4294967296;
  }
  function boxMuller() {
    const u1 = nextRandom();
    const u2 = nextRandom();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  return Array.from({length: horizon}, () => avg + sd * boxMuller());
}

function outOfTimeFolds(data, {nFolds = 5, minTrainSize = 50, gapDays = 0} = {}) {
  if (!Array.isArray(data) || data.length < minTrainSize + nFolds) {
    throw fail('Insufficient data for out-of-time folds');
  }
  const sorted = [...data].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const foldSize = Math.floor((sorted.length - minTrainSize) / nFolds);
  if (foldSize < 1) throw fail('Fold size too small');
  const folds = [];
  for (let i = 0; i < nFolds; i++) {
    const trainEnd = minTrainSize + i * foldSize;
    const testStart = trainEnd + gapDays;
    const testEnd = testStart + foldSize;
    if (testEnd > sorted.length) break;
    folds.push({
      fold: i + 1,
      train: sorted.slice(0, trainEnd),
      test: sorted.slice(testStart, testEnd),
      trainSize: trainEnd,
      testSize: testEnd - testStart,
      gapDays
    });
  }
  return folds;
}

function computeLeadTime(predictions, events, {threshold = 0.5} = {}) {
  if (!Array.isArray(predictions) || !Array.isArray(events)) throw fail('Predictions and events must be arrays');
  const leadTimes = [];
  for (const event of events) {
    if (!validInstant(event.timestamp)) continue;
    const eventTime = Date.parse(event.timestamp);
    const priorPredictions = predictions
      .filter(p => validInstant(p.timestamp) && Date.parse(p.timestamp) < eventTime && p.value >= threshold)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    if (priorPredictions.length > 0) {
      const firstAlert = priorPredictions[0];
      const hours = (eventTime - Date.parse(firstAlert.timestamp)) / 3600000;
      leadTimes.push(Number(hours.toFixed(2)));
    }
  }
  return {
    count: leadTimes.length,
    mean: mean(leadTimes),
    median: percentile(leadTimes, 50),
    p25: percentile(leadTimes, 25),
    p75: percentile(leadTimes, 75),
    min: Math.min(...leadTimes),
    max: Math.max(...leadTimes),
    ci95: confidenceInterval(leadTimes, 0.95)
  };
}

function computeMissingness(data, requiredFields) {
  if (!Array.isArray(data)) throw fail('Data must be an array');
  const total = data.length;
  if (total === 0) return {total: 0, byField: {}, overall: 0};
  const byField = {};
  for (const field of requiredFields) {
    const missing = data.filter(d => d[field] === undefined || d[field] === null || d[field] === '').length;
    byField[field] = {missing, rate: Number((missing / total).toFixed(4))};
  }
  const anyMissing = data.filter(d => requiredFields.some(f => d[f] === undefined || d[f] === null || d[f] === '')).length;
  return {total, byField, overall: Number((anyMissing / total).toFixed(4))};
}

export function createEvaluationSuite({now = () => new Date()} = {}) {
  return {
    regimes: REGIMES,
    baselineModels: BASELINE_MODELS,
    metricTypes: METRIC_TYPES,

    getRegime(id) {
      return validateRegimeId(id);
    },

    listRegimes() {
      return Object.values(REGIMES).map(r => ({id: r.id, name: r.name, start: r.start, end: r.end, anchor: r.anchor}));
    },

    generateNegativeControls(events, regimeId, options) {
      return generateNegativeControls(events, regimeId, options);
    },

    matchCohorts(events, controls, options) {
      return matchCohorts(events, controls, options);
    },

    baselinePersistence(series, horizon) {
      if (!Number.isSafeInteger(horizon) || horizon < 1 || horizon > 252) throw fail('Horizon must be 1-252');
      return baselinePersistence(series, horizon);
    },

    baselineClimatology(series, horizon) {
      if (!Number.isSafeInteger(horizon) || horizon < 1 || horizon > 252) throw fail('Horizon must be 1-252');
      return baselineClimatology(series, horizon);
    },

    baselineRandom(series, horizon, options) {
      if (!Number.isSafeInteger(horizon) || horizon < 1 || horizon > 252) throw fail('Horizon must be 1-252');
      return baselineRandom(series, horizon, options);
    },

    outOfTimeFolds(data, options) {
      return outOfTimeFolds(data, options);
    },

    computeMetrics(predictions, actuals, options) {
      return computeMetrics(predictions, actuals, options);
    },

    computeLeadTime(predictions, events, options) {
      return computeLeadTime(predictions, events, options);
    },

    computeMissingness(data, requiredFields) {
      if (!Array.isArray(requiredFields) || !requiredFields.length) throw fail('Required fields array required');
      return computeMissingness(data, requiredFields);
    },

    confidenceInterval(arr, confidence) {
      return confidenceInterval(arr, confidence);
    },

    evaluateModel({model, regimeId, data, horizon = 20, nFolds = 5, threshold = 0.5, baselineModels = BASELINE_MODELS} = {}) {
      if (!model || typeof model !== 'function') throw fail('Model must be a function');
      const regime = validateRegimeId(regimeId);
      if (!Array.isArray(data) || !data.length) throw fail('Data array required');
      if (!Number.isSafeInteger(horizon) || horizon < 1 || horizon > 252) throw fail('Horizon must be 1-252');
      if (!Number.isSafeInteger(nFolds) || nFolds < 2 || nFolds > 10) throw fail('nFolds must be 2-10');

      const folds = outOfTimeFolds(data, {nFolds, minTrainSize: 50});
      const results = {
        regime: regimeId,
        horizon,
        nFolds: folds.length,
        threshold,
        folds: [],
        aggregate: {},
        baselines: {}
      };

      for (const fold of folds) {
        const trainData = fold.train;
        const testData = fold.test;

        const predictions = [];
        const actuals = [];
        for (const point of testData) {
          const pred = model(point, trainData, {horizon, regime: regimeId});
          if (pred !== undefined && pred !== null && finiteNumber(pred)) {
            predictions.push(pred);
            actuals.push(point.actual ?? 0);
          }
        }

        const metrics = computeMetrics(predictions, actuals, {threshold});
        results.folds.push({fold: fold.fold, trainSize: fold.trainSize, testSize: fold.testSize, metrics, predictions: predictions.length});

        for (const baseline of baselineModels) {
          const baselinePreds = [];
          const baselineActuals = [];
          for (const point of testData) {
            let pred;
            if (baseline === 'PERSISTENCE') {
              const series = trainData.map(d => d.value).filter(finiteNumber);
              const preds = baselinePersistence(series, horizon);
              pred = preds[0];
            } else if (baseline === 'CLIMATOLOGY') {
              const series = trainData.map(d => d.value).filter(finiteNumber);
              const preds = baselineClimatology(series, horizon);
              pred = preds[0];
            } else if (baseline === 'RANDOM') {
              const series = trainData.map(d => d.value).filter(finiteNumber);
              const preds = baselineRandom(series, horizon);
              pred = preds[0];
            }
            if (pred !== undefined && finiteNumber(pred)) {
              baselinePreds.push(pred);
              baselineActuals.push(point.actual ?? 0);
            }
          }
          if (!results.baselines[baseline]) results.baselines[baseline] = {folds: []};
          results.baselines[baseline].folds.push({
            fold: fold.fold,
            metrics: computeMetrics(baselinePreds, baselineActuals, {threshold})
          });
        }
      }

      const allMetrics = results.folds.map(f => f.metrics);
      results.aggregate = {
        precision: confidenceInterval(allMetrics.map(m => m.precision)),
        recall: confidenceInterval(allMetrics.map(m => m.recall)),
        f1: confidenceInterval(allMetrics.map(m => m.f1)),
        falseAlarmRate: confidenceInterval(allMetrics.map(m => m.falseAlarmRate)),
        missedEventRate: confidenceInterval(allMetrics.map(m => m.missedEventRate)),
        brierScore: confidenceInterval(allMetrics.map(m => m.brierScore)),
        logLoss: confidenceInterval(allMetrics.map(m => m.logLoss))
      };

      for (const baseline of baselineModels) {
        const baselineMetrics = results.baselines[baseline]?.folds.map(f => f.metrics) ?? [];
        results.baselines[baseline].aggregate = {
          precision: confidenceInterval(baselineMetrics.map(m => m.precision)),
          recall: confidenceInterval(baselineMetrics.map(m => m.recall)),
          f1: confidenceInterval(baselineMetrics.map(m => m.f1)),
          falseAlarmRate: confidenceInterval(baselineMetrics.map(m => m.falseAlarmRate)),
          missedEventRate: confidenceInterval(baselineMetrics.map(m => m.missedEventRate)),
          brierScore: confidenceInterval(baselineMetrics.map(m => m.brierScore)),
          logLoss: confidenceInterval(baselineMetrics.map(m => m.logLoss))
        };
      }

      return results;
    },

    createEvaluationRecord(input) {
      if (!input || typeof input !== 'object') throw fail('Evaluation record must be an object');
      const {id, regimeId, modelName, modelVersion, description, parameters, results, notes, createdAt} = input;
      if (!id || !EVAL_ID.test(id)) throw fail('Evaluation id must follow EVAL-<uuid> format');
      if (!regimeId || !REGIMES[regimeId]) throw fail('Valid regimeId required');
      if (!boundedString(modelName, 100)) throw fail('Model name required');
      if (!boundedString(modelVersion, 50)) throw fail('Model version required');
      if (description !== undefined && !boundedString(description, 500)) throw fail('Description must be bounded string');
      if (parameters !== undefined && (typeof parameters !== 'object' || Array.isArray(parameters))) throw fail('Parameters must be an object');
      if (!results || typeof results !== 'object') throw fail('Results object required');
      if (notes !== undefined && !boundedString(notes, 1000)) throw fail('Notes must be bounded string');
      const timestamp = createdAt ? (validInstant(createdAt) ? createdAt : (() => { throw fail('createdAt must be valid ISO instant'); })()) : now().toISOString();
      return {
        schemaVersion: 1,
        id,
        regimeId,
        modelName: modelName.trim(),
        modelVersion: modelVersion.trim(),
        description: description?.trim() ?? null,
        parameters: parameters ?? {},
        results,
        notes: notes?.trim() ?? null,
        createdAt: timestamp,
        evaluationHash: sha({id, regimeId, modelName, modelVersion, parameters, results})
      };
    }
  };
}

export const EVALUATION_SUITE_SCHEMA = Object.freeze({
  regimes: Object.keys(REGIMES),
  baselineModels: BASELINE_MODELS,
  metricTypes: METRIC_TYPES
});