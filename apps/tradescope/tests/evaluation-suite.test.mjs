import test from 'node:test';
import assert from 'node:assert/strict';
import {createEvaluationSuite, EVALUATION_SUITE_SCHEMA} from '../lib/evaluation-suite.mjs';

const suite = createEvaluationSuite({now: () => new Date('2026-11-12T20:00:00Z')});

test('evaluation-suite: regime definitions', async t => {
  const regimes = suite.listRegimes();
  assert.equal(regimes.length, 5);
  const ids = regimes.map(r => r.id);
  assert.deepEqual(ids.sort(), ['covid-2020', 'financial-crisis-2008', 'non-event-2017', 'non-event-2019', 'regional-energy-2022']);

  const crisis = suite.getRegime('financial-crisis-2008');
  assert.equal(crisis.name, '2007-2009 Financial Crisis');
  assert.equal(crisis.start, '2007-06-01');
  assert.equal(crisis.end, '2009-12-31');
  assert.equal(crisis.anchor, '2008-09-15');
  assert.deepEqual(crisis.eventTypes, ['CREDIT_STRESS', 'LIQUIDITY_CRUNCH', 'EQUITY_DRAWDOWN', 'BANK_FAILURE']);

  const covid = suite.getRegime('covid-2020');
  assert.equal(covid.anchor, '2020-03-11');

  const nonEvent = suite.getRegime('non-event-2017');
  assert.equal(nonEvent.anchor, null);
  assert.deepEqual(nonEvent.eventTypes, []);

  await assert.rejects(() => suite.getRegime('unknown-regime'), {status: 400});
});

test('evaluation-suite: negative control generation', async t => {
  const events = [
    {id: 'evt-1', date: '2020-03-15'},
    {id: 'evt-2', date: '2020-04-20'},
    {id: 'evt-3', date: '2020-06-10'}
  ];
  const controls = suite.generateNegativeControls(events, 'covid-2020', {count: 10, seed: 42});
  assert.equal(controls.length, 10);
  assert(controls.every(c => c.type === 'NEGATIVE_CONTROL' && c.regime === 'covid-2020'));
  assert(controls.every(c => c.matchedEventId === null));
  const controlDates = new Set(controls.map(c => c.date));
  assert.equal(controlDates.size, 10);
  for (const evt of events) {
    assert.ok(!controlDates.has(evt.date));
    for (const c of controls) {
      const diff = Math.abs((Date.parse(c.date + 'T00:00:00Z') - Date.parse(evt.date + 'T00:00:00Z')) / 86400000);
      assert.ok(diff > 7);
    }
  }

  const controls2 = suite.generateNegativeControls(events, 'covid-2020', {count: 10, seed: 42});
  assert.deepEqual(controls.map(c => c.id), controls2.map(c => c.id));

  const controls3 = suite.generateNegativeControls(events, 'covid-2020', {count: 10, seed: 123});
  assert.notDeepEqual(controls.map(c => c.id), controls3.map(c => c.id));
});

test('evaluation-suite: cohort matching', async t => {
  const events = [
    {id: 'evt-1', date: '2020-03-15'},
    {id: 'evt-2', date: '2020-04-20'},
    {id: 'evt-3', date: '2020-06-10'}
  ];
  const controls = [
    {id: 'nc-1', date: '2020-03-10'},
    {id: 'nc-2', date: '2020-03-20'},
    {id: 'nc-3', date: '2020-04-15'},
    {id: 'nc-4', date: '2020-04-25'},
    {id: 'nc-5', date: '2020-06-05'},
    {id: 'nc-6', date: '2020-06-15'}
  ];
  const matched = suite.matchCohorts(events, controls, {maxDistanceDays: 30});
  assert.equal(matched.length, 3);
  assert.equal(matched[0].eventId, 'evt-1');
  assert.equal(matched[0].controlId, 'nc-1');
  assert.equal(matched[0].distanceDays, 5);
  assert.equal(matched[1].eventId, 'evt-2');
  assert.equal(matched[1].controlId, 'nc-3');
  assert.equal(matched[2].eventId, 'evt-3');
  assert.equal(matched[2].controlId, 'nc-5');

  const matchedTight = suite.matchCohorts(events, controls, {maxDistanceDays: 3});
  assert.equal(matchedTight.length, 0);
});

test('evaluation-suite: baseline models', async t => {
  const series = [10, 12, 11, 13, 12, 14, 13];
  const persistence = suite.baselinePersistence(series, 5);
  assert.deepEqual(persistence, [13, 13, 13, 13, 13]);

  const climatology = suite.baselineClimatology(series, 5);
  const mean = series.reduce((a, b) => a + b, 0) / series.length;
  assert.deepEqual(climatology, Array(5).fill(mean));

  const random = suite.baselineRandom(series, 5, {seed: 42});
  assert.equal(random.length, 5);
  assert(random.every(v => Number.isFinite(v)));

  const random2 = suite.baselineRandom(series, 5, {seed: 42});
  assert.deepEqual(random, random2);

  const random3 = suite.baselineRandom(series, 5, {seed: 123});
  assert.notDeepEqual(random, random3);
});

test('evaluation-suite: out-of-time folds', async t => {
  const data = Array.from({length: 200}, (_, i) => ({
    timestamp: new Date(2020 + Math.floor(i / 50), (i % 50) % 12, (i % 28) + 1).toISOString(),
    value: 100 + Math.sin(i * 0.1) * 10,
    actual: i % 2
  }));
  const folds = suite.outOfTimeFolds(data, {nFolds: 5, minTrainSize: 50, gapDays: 0});
  assert.equal(folds.length, 5);
  for (let i = 0; i < folds.length; i++) {
    const fold = folds[i];
    assert.equal(fold.fold, i + 1);
    assert.ok(fold.trainSize >= 50);
    assert.ok(fold.testSize > 0);
    assert.ok(fold.train.every((d, idx) => idx === 0 || Date.parse(d.timestamp) >= Date.parse(fold.train[idx - 1].timestamp)));
    assert.ok(fold.test.every((d, idx) => idx === 0 || Date.parse(d.timestamp) >= Date.parse(fold.test[idx - 1].timestamp)));
    const lastTrain = Date.parse(fold.train.at(-1).timestamp);
    const firstTest = Date.parse(fold.test[0].timestamp);
    assert.ok(firstTest >= lastTrain);
  }

  await assert.rejects(() => suite.outOfTimeFolds([], {nFolds: 5}), {status: 400});
  await assert.rejects(() => suite.outOfTimeFolds(data.slice(0, 10), {nFolds: 5, minTrainSize: 50}), {status: 400});
});

test('evaluation-suite: compute metrics', async t => {
  const predictions = [0.9, 0.8, 0.7, 0.3, 0.2, 0.1, 0.6, 0.4];
  const actuals = [1, 1, 1, 0, 0, 0, 1, 0];
  const metrics = suite.computeMetrics(predictions, actuals, {threshold: 0.5});
  assert.equal(metrics.tp, 3);
  assert.equal(metrics.fp, 1);
  assert.equal(metrics.tn, 2);
  assert.equal(metrics.fn, 1);
  assert.equal(metrics.precision, 0.75);
  assert.equal(metrics.recall, 0.75);
  assert.equal(metrics.f1, 0.75);
  assert.equal(metrics.falseAlarmRate, 1/3);
  assert.equal(metrics.missedEventRate, 1/4);
  assert.ok(metrics.brierScore > 0);
  assert.ok(metrics.logLoss > 0);

  await assert.rejects(() => suite.computeMetrics([0.5], [1, 0]), {status: 400});
});

test('evaluation-suite: lead time computation', async t => {
  const predictions = [
    {timestamp: '2020-03-01T10:00:00Z', value: 0.8},
    {timestamp: '2020-03-05T10:00:00Z', value: 0.9},
    {timestamp: '2020-03-10T10:00:00Z', value: 0.6},
    {timestamp: '2020-03-15T10:00:00Z', value: 0.4}
  ];
  const events = [
    {timestamp: '2020-03-12T10:00:00Z'},
    {timestamp: '2020-03-20T10:00:00Z'}
  ];
  const leadTime = suite.computeLeadTime(predictions, events, {threshold: 0.5});
  assert.equal(leadTime.count, 2);
  assert.ok(leadTime.mean > 0);
  assert.ok(leadTime.median > 0);
  assert.ok(leadTime.ci95.lower !== null);
  assert.ok(leadTime.ci95.upper !== null);
});

test('evaluation-suite: missingness computation', async t => {
  const data = [
    {a: 1, b: 2, c: 3},
    {a: 1, b: null, c: 3},
    {a: undefined, b: 2, c: 3},
    {a: 1, b: 2, c: ''},
    {a: 1, b: 2, c: 3}
  ];
  const missing = suite.computeMissingness(data, ['a', 'b', 'c']);
  assert.equal(missing.total, 5);
  assert.equal(missing.byField.a.missing, 1);
  assert.equal(missing.byField.a.rate, 0.2);
  assert.equal(missing.byField.b.missing, 1);
  assert.equal(missing.byField.b.rate, 0.2);
  assert.equal(missing.byField.c.missing, 2);
  assert.equal(missing.byField.c.rate, 0.4);
  assert.equal(missing.overall, 0.6);
});

test('evaluation-suite: confidence intervals', async t => {
  const arr = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const ci95 = suite.confidenceInterval(arr, 0.95);
  assert.ok(ci95.mean === 5.5);
  assert.ok(ci95.lower < ci95.mean);
  assert.ok(ci95.upper > ci95.mean);

  const ci99 = suite.confidenceInterval(arr, 0.99);
  assert.ok(ci99.lower < ci95.lower);
  assert.ok(ci99.upper > ci95.upper);

  const single = suite.confidenceInterval([5], 0.95);
  assert.ok(single.mean === 5);
  assert.ok(single.lower === null);
  assert.ok(single.upper === null);
});

test('evaluation-suite: evaluate model with baselines', async t => {
  const data = Array.from({length: 200}, (_, i) => ({
    timestamp: new Date(2020, 0, i + 1).toISOString(),
    value: 100 + Math.sin(i * 0.1) * 10 + (Math.random() - 0.5) * 2,
    actual: i % 3 === 0 ? 1 : 0
  }));

  const model = (point, trainData, {horizon}) => {
    const recent = trainData.slice(-horizon);
    const avg = recent.reduce((a, b) => a + b.value, 0) / recent.length;
    return avg > 100 ? 0.7 : 0.3;
  };

  const results = suite.evaluateModel({
    model,
    regimeId: 'covid-2020',
    data,
    horizon: 20,
    nFolds: 3,
    threshold: 0.5,
    baselineModels: ['PERSISTENCE', 'CLIMATOLOGY', 'RANDOM']
  });

  assert.equal(results.regime, 'covid-2020');
  assert.equal(results.horizon, 20);
  assert.equal(results.nFolds, 3);
  assert.equal(results.folds.length, 3);
  assert.ok(results.aggregate.precision.mean !== null);
  assert.ok(results.aggregate.recall.mean !== null);
  assert.ok(results.aggregate.f1.mean !== null);
  assert.ok(results.baselines.PERSISTENCE.aggregate.precision.mean !== null);
  assert.ok(results.baselines.CLIMATOLOGY.aggregate.precision.mean !== null);
  assert.ok(results.baselines.RANDOM.aggregate.precision.mean !== null);
});

test('evaluation-suite: create evaluation record', async t => {
  const record = suite.createEvaluationRecord({
    id: 'EVAL-12345678-1234-1234-1234-123456789012',
    regimeId: 'covid-2020',
    modelName: 'Test Model',
    modelVersion: 'v1.0.0',
    description: 'Test evaluation',
    parameters: {threshold: 0.5, horizon: 20},
    results: {precision: 0.8, recall: 0.75, f1: 0.77},
    notes: 'Initial evaluation'
  });
  assert.equal(record.id, 'EVAL-12345678-1234-1234-1234-123456789012');
  assert.equal(record.regimeId, 'covid-2020');
  assert.equal(record.modelName, 'Test Model');
  assert.equal(record.modelVersion, 'v1.0.0');
  assert.ok(record.evaluationHash);
  assert.ok(record.createdAt);

  await assert.rejects(() => suite.createEvaluationRecord({id: 'INVALID', regimeId: 'covid-2020', modelName: 'M', modelVersion: 'v1', results: {}}), {status: 400});
  await assert.rejects(() => suite.createEvaluationRecord({id: 'EVAL-valid', regimeId: 'unknown', modelName: 'M', modelVersion: 'v1', results: {}}), {status: 400});
});

test('evaluation-suite: schema constants', async t => {
  assert.deepEqual(EVALUATION_SUITE_SCHEMA.regimes.sort(), ['covid-2020', 'financial-crisis-2008', 'non-event-2017', 'non-event-2019', 'regional-energy-2022']);
  assert.deepEqual(EVALUATION_SUITE_SCHEMA.baselineModels, ['PERSISTENCE', 'CLIMATOLOGY', 'RANDOM']);
  assert.ok(EVALUATION_SUITE_SCHEMA.metricTypes.includes('LEAD_TIME_HOURS'));
  assert.ok(EVALUATION_SUITE_SCHEMA.metricTypes.includes('FALSE_ALARM_RATE'));
  assert.ok(EVALUATION_SUITE_SCHEMA.metricTypes.includes('MISSINGNESS_RATE'));
});