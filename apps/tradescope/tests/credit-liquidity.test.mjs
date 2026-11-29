import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  ALFRED_SERIES,
  CREDIT_REGIMES,
  MATURITY_BUCKETS,
  ISSUER_SECTORS,
  RATING_CATEGORIES,
  createCreditLiquidityLedger,
  validateAlfredSeries,
  validateCreditRegime,
  validateMaturityBucket,
  validateIssuerSector,
  validateRatingCategory,
  validateAlfredObservation,
  validateIssuerFinancingProfile,
  validateRateSensitivity,
  validateCreditRegimeAssessment,
  validateOutOfTimeEvaluation
} from '../lib/credit-liquidity.mjs';

const now = () => new Date('2026-11-13T12:00:00Z');
const temp = async t => {
  const d = await mkdtemp(join(tmpdir(), 'tradescope-credit-'));
  t.after(() => rm(d, {recursive: true, force: true}));
  return join(d, 'credit-liquidity.json');
};

test('ALFRED_SERIES contains key yield curve and spread series', () => {
  assert.equal(ALFRED_SERIES.YIELD_CURVE_10Y_3M, 'T10Y3M');
  assert.equal(ALFRED_SERIES.YIELD_CURVE_10Y_2Y, 'T10Y2Y');
  assert.equal(ALFRED_SERIES.HIGH_YIELD_OAS, 'BAMLH0A0HYM2');
  assert.equal(ALFRED_SERIES.INVESTMENT_GRADE_OAS, 'BAMLC0A0CM');
  assert.equal(ALFRED_SERIES.FINANCIAL_CONDITIONS_NFCI, 'NFCI');
  assert.equal(ALFRED_SERIES.SENIOR_LOAN_OFFICER_OPINION, 'DRTSCILM');
  assert.equal(ALFRED_SERIES.FED_FUNDS_RATE, 'FEDFUNDS');
  assert.equal(ALFRED_SERIES.SOFR, 'SOFR');
  assert.equal(ALFRED_SERIES.TREASURY_10Y, 'GS10');
  assert.equal(ALFRED_SERIES.TREASURY_2Y, 'GS2');
  assert.equal(ALFRED_SERIES.AAA_CORPORATE_YIELD, 'AAA');
  assert.equal(ALFRED_SERIES.BAA_CORPORATE_YIELD, 'BAA');
});

test('CREDIT_REGIMES defines three regimes', () => {
  assert.equal(CREDIT_REGIMES.TIGHT, 'TIGHT');
  assert.equal(CREDIT_REGIMES.NEUTRAL, 'NEUTRAL');
  assert.equal(CREDIT_REGIMES.EASY, 'EASY');
});

test('MATURITY_BUCKETS covers standard maturity ranges', () => {
  assert.equal(MATURITY_BUCKETS.length, 7);
  assert.equal(MATURITY_BUCKETS[0].label, '0-1Y');
  assert.equal(MATURITY_BUCKETS[0].min, 0);
  assert.equal(MATURITY_BUCKETS[0].max, 1);
  assert.equal(MATURITY_BUCKETS[6].label, '20Y+');
  assert.equal(MATURITY_BUCKETS[6].min, 20);
  assert.equal(MATURITY_BUCKETS[6].max, 100);
});

test('ISSUER_SECTORS covers GICS sectors plus sovereign', () => {
  assert.ok(ISSUER_SECTORS.includes('FINANCIALS'));
  assert.ok(ISSUER_SECTORS.includes('TECHNOLOGY'));
  assert.ok(ISSUER_SECTORS.includes('ENERGY'));
  assert.ok(ISSUER_SECTORS.includes('SOVEREIGN'));
  assert.equal(ISSUER_SECTORS.length, 12);
});

test('RATING_CATEGORIES covers standard rating scale', () => {
  assert.ok(RATING_CATEGORIES.includes('AAA'));
  assert.ok(RATING_CATEGORIES.includes('BBB'));
  assert.ok(RATING_CATEGORIES.includes('BB'));
  assert.ok(RATING_CATEGORIES.includes('CCC'));
  assert.ok(RATING_CATEGORIES.includes('NR'));
  assert.equal(RATING_CATEGORIES.length, 11);
});

test('validateAlfredSeries accepts valid series and rejects invalid', () => {
  assert.equal(validateAlfredSeries('T10Y3M'), 'T10Y3M');
  assert.equal(validateAlfredSeries('BAMLH0A0HYM2'), 'BAMLH0A0HYM2');
  assert.equal(validateAlfredSeries('NFCI'), 'NFCI');
  assert.throws(() => validateAlfredSeries('INVALID'), /Unsupported ALFRED series/);
  assert.throws(() => validateAlfredSeries(''), /Unsupported ALFRED series/);
});

test('validateCreditRegime accepts valid regimes and rejects invalid', () => {
  assert.equal(validateCreditRegime('TIGHT'), 'TIGHT');
  assert.equal(validateCreditRegime('NEUTRAL'), 'NEUTRAL');
  assert.equal(validateCreditRegime('EASY'), 'EASY');
  assert.throws(() => validateCreditRegime('INVALID'), /Invalid credit regime/);
});

test('validateMaturityBucket accepts valid buckets and rejects invalid', () => {
  const bucket = validateMaturityBucket('3-5Y');
  assert.equal(bucket.label, '3-5Y');
  assert.equal(bucket.min, 3);
  assert.equal(bucket.max, 5);
  assert.throws(() => validateMaturityBucket('INVALID'), /Invalid maturity bucket/);
});

test('validateIssuerSector accepts valid sectors and rejects invalid', () => {
  assert.equal(validateIssuerSector('FINANCIALS'), 'FINANCIALS');
  assert.equal(validateIssuerSector('TECHNOLOGY'), 'TECHNOLOGY');
  assert.throws(() => validateIssuerSector('INVALID'), /Invalid issuer sector/);
});

test('validateRatingCategory accepts valid ratings and rejects invalid', () => {
  assert.equal(validateRatingCategory('AAA'), 'AAA');
  assert.equal(validateRatingCategory('BBB'), 'BBB');
  assert.equal(validateRatingCategory('NR'), 'NR');
  assert.throws(() => validateRatingCategory('INVALID'), /Invalid rating category/);
});

test('validateAlfredObservation validates observation structure', () => {
  const obs = {
    seriesId: 'T10Y3M',
    vintageDate: '2024-06-15',
    observationDate: '2024-06-14',
    value: 1.25,
    sourceCitation: 'FRED ALFRED'
  };
  const validated = validateAlfredObservation(obs);
  assert.equal(validated.seriesId, 'T10Y3M');
  assert.equal(validated.vintageDate, '2024-06-15');
  assert.equal(validated.observationDate, '2024-06-14');
  assert.equal(validated.value, 1.25);
});

test('validateAlfredObservation rejects invalid observations', () => {
  assert.throws(() => validateAlfredObservation({}), /ALFRED observation must be an object/);
  assert.throws(() => validateAlfredObservation({seriesId: 'INVALID', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 1}), /Unsupported ALFRED series/);
  assert.throws(() => validateAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-16', value: 1}), /Observation date cannot exceed vintage date/);
  assert.throws(() => validateAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: NaN}), /ALFRED observation requires numeric value/);
});

test('validateIssuerFinancingProfile validates complete profile', () => {
  const profile = {
    issuerId: 'ISSUER-001',
    sector: 'TECHNOLOGY',
    rating: 'AAA',
    asOf: '2024-12-31',
    totalDebt: 50000000000,
    cashEquivalents: 100000000000,
    maturitySchedule: [
      {bucket: '0-1Y', amount: 5000000000, coupon: 4.5},
      {bucket: '1-3Y', amount: 10000000000, coupon: 4.75},
      {bucket: '3-5Y', amount: 15000000000, coupon: 5.0},
      {bucket: '5-7Y', amount: 10000000000, coupon: 5.25},
      {bucket: '7-10Y', amount: 10000000000, coupon: 5.5}
    ],
    interestExpense: 2000000000,
    ebitda: 30000000000,
    sourceCitation: '10-K filing 2024'
  };
  const validated = validateIssuerFinancingProfile(profile);
  assert.equal(validated.issuerId, 'ISSUER-001');
  assert.equal(validated.sector, 'TECHNOLOGY');
  assert.equal(validated.rating, 'AAA');
  assert.equal(validated.asOf, '2024-12-31');
  assert.equal(validated.totalDebt, 50000000000);
  assert.equal(validated.cashEquivalents, 100000000000);
  assert.equal(validated.maturitySchedule.length, 5);
  assert.equal(validated.interestExpense, 2000000000);
  assert.equal(validated.ebitda, 30000000000);
});

test('validateIssuerFinancingProfile rejects invalid profiles', () => {
  assert.throws(() => validateIssuerFinancingProfile({}), /Issuer financing profile must be an object/);
  assert.throws(() => validateIssuerFinancingProfile({issuerId: 'I1', sector: 'INVALID', asOf: '2024-12-31'}), /Invalid issuer sector/);
  assert.throws(() => validateIssuerFinancingProfile({issuerId: 'I1', sector: 'TECHNOLOGY', rating: 'INVALID', asOf: '2024-12-31'}), /Invalid rating category/);
  assert.throws(() => validateIssuerFinancingProfile({issuerId: 'I1', sector: 'TECHNOLOGY', asOf: '2024-12-31', maturitySchedule: [{bucket: 'INVALID', amount: 1000}]}), /Invalid maturity bucket/);
  assert.throws(() => validateIssuerFinancingProfile({issuerId: 'I1', sector: 'TECHNOLOGY', asOf: '2024-12-31', maturitySchedule: [{bucket: '0-1Y', amount: -1000}]}), /Maturity bucket amount must be non-negative/);
  assert.throws(() => validateIssuerFinancingProfile({issuerId: 'I1', sector: 'TECHNOLOGY', asOf: '2024-12-31', maturitySchedule: [{bucket: '0-1Y', amount: 1000, coupon: 150}]}), /Maturity bucket coupon must be 0-100/);
});

test('validateRateSensitivity validates sensitivity structure', () => {
  const sensitivity = {
    issuerId: 'ISSUER-001',
    asOf: '2024-12-31',
    scenario: 'PARALLEL_UP',
    rateChangeBps: 100,
    interestExpenseDelta: 500000000,
    debtServiceCoverageDelta: -0.15,
    sourceCitation: 'Internal model'
  };
  const validated = validateRateSensitivity(sensitivity);
  assert.equal(validated.issuerId, 'ISSUER-001');
  assert.equal(validated.asOf, '2024-12-31');
  assert.equal(validated.scenario, 'PARALLEL_UP');
  assert.equal(validated.rateChangeBps, 100);
  assert.equal(validated.interestExpenseDelta, 500000000);
  assert.equal(validated.debtServiceCoverageDelta, -0.15);
});

test('validateRateSensitivity rejects invalid scenarios', () => {
  assert.throws(() => validateRateSensitivity({issuerId: 'I1', asOf: '2024-12-31', scenario: 'INVALID', rateChangeBps: 100, interestExpenseDelta: 100}), /Invalid rate scenario/);
  assert.throws(() => validateRateSensitivity({issuerId: 'I1', asOf: '2024-12-31', scenario: 'PARALLEL_UP', rateChangeBps: 2000, interestExpenseDelta: 100}), /rateChangeBps/);
  assert.throws(() => validateRateSensitivity({issuerId: 'I1', asOf: '2024-12-31', scenario: 'PARALLEL_UP', rateChangeBps: 100, interestExpenseDelta: NaN}), /interestExpenseDelta/);
});

test('validateCreditRegimeAssessment validates assessment structure', () => {
  const assessment = {
    asOf: '2024-06-15',
    regime: 'TIGHT',
    indicators: {nfci: 0.5, highYieldOas: 550, yieldCurve10y3m: -20},
    confidence: 0.85,
    methodology: 'Multi-indicator threshold model',
    sourceCitation: 'Internal research'
  };
  const validated = validateCreditRegimeAssessment(assessment);
  assert.equal(validated.asOf, '2024-06-15');
  assert.equal(validated.regime, 'TIGHT');
  assert.equal(validated.confidence, 0.85);
  assert.equal(validated.indicators.nfci, 0.5);
});

test('validateCreditRegimeAssessment rejects invalid assessments', () => {
  assert.throws(() => validateCreditRegimeAssessment({}), /Credit regime assessment must be an object/);
  assert.throws(() => validateCreditRegimeAssessment({asOf: '2024-06-15', regime: 'INVALID', confidence: 0.5}), /Invalid credit regime/);
  assert.throws(() => validateCreditRegimeAssessment({asOf: '2024-06-15', regime: 'TIGHT', confidence: 1.5}), /confidence \(0-1\)/);
});

test('validateOutOfTimeEvaluation validates evaluation structure', () => {
  const eval_ = {
    modelId: 'credit-regime-v1',
    trainEndDate: '2023-12-31',
    testStartDate: '2024-01-01',
    testEndDate: '2024-12-31',
    metrics: {accuracy: 0.78, precision: 0.75, recall: 0.80},
    predictions: [{date: '2024-03-31', predicted: 'TIGHT', actual: 'TIGHT'}],
    sourceCitation: 'Backtest report 2024'
  };
  const validated = validateOutOfTimeEvaluation(eval_);
  assert.equal(validated.modelId, 'credit-regime-v1');
  assert.equal(validated.trainEndDate, '2023-12-31');
  assert.equal(validated.testStartDate, '2024-01-01');
  assert.equal(validated.testEndDate, '2024-12-31');
  assert.equal(validated.metrics.accuracy, 0.78);
  assert.equal(validated.predictions.length, 1);
});

test('validateOutOfTimeEvaluation rejects invalid evaluations', () => {
  assert.throws(() => validateOutOfTimeEvaluation({}), /Out-of-time evaluation must be an object/);
  assert.throws(() => validateOutOfTimeEvaluation({modelId: 'm1', trainEndDate: '2024-01-01', testStartDate: '2023-12-31', testEndDate: '2024-12-31'}), /Test start date must be after train end date/);
  assert.throws(() => validateOutOfTimeEvaluation({modelId: 'm1', trainEndDate: '2023-12-31', testStartDate: '2024-01-01', testEndDate: '2023-12-31'}), /Test end date must be on or after test start date/);
});

test('createCreditLiquidityLedger persists ALFRED observations', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  const result = await ledger.addAlfredObservation({
    seriesId: 'T10Y3M',
    vintageDate: '2024-06-15',
    observationDate: '2024-06-14',
    value: 1.25,
    sourceCitation: 'FRED ALFRED'
  });
  assert.equal(result.status, 'RECORDED');
  assert.ok(result.id.includes('T10Y3M:2024-06-15:2024-06-14'));
});

test('createCreditLiquidityLedger persists issuer financing profiles', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  const result = await ledger.addIssuerFinancingProfile({
    issuerId: 'ISSUER-001',
    sector: 'TECHNOLOGY',
    rating: 'AAA',
    asOf: '2024-12-31',
    totalDebt: 50000000000,
    cashEquivalents: 100000000000,
    maturitySchedule: [{bucket: '0-1Y', amount: 5000000000, coupon: 4.5}],
    interestExpense: 2000000000,
    ebitda: 30000000000,
    sourceCitation: '10-K 2024'
  });
  assert.equal(result.status, 'RECORDED');
  assert.ok(result.id.includes('ISSUER-001:2024-12-31'));
});

test('createCreditLiquidityLedger persists rate sensitivities', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  const result = await ledger.addRateSensitivity({
    issuerId: 'ISSUER-001',
    asOf: '2024-12-31',
    scenario: 'PARALLEL_UP',
    rateChangeBps: 100,
    interestExpenseDelta: 500000000,
    debtServiceCoverageDelta: -0.15,
    sourceCitation: 'Internal model'
  });
  assert.equal(result.status, 'RECORDED');
  assert.ok(result.id.includes('ISSUER-001:2024-12-31:PARALLEL_UP'));
});

test('createCreditLiquidityLedger persists credit regime assessments', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  const result = await ledger.addCreditRegimeAssessment({
    asOf: '2024-06-15',
    regime: 'TIGHT',
    indicators: {nfci: 0.5, highYieldOas: 550},
    confidence: 0.85,
    methodology: 'Threshold model',
    sourceCitation: 'Internal'
  });
  assert.equal(result.status, 'RECORDED');
  assert.ok(result.id.includes('regime:2024-06-15'));
});

test('createCreditLiquidityLedger persists out-of-time evaluations', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  const result = await ledger.addOutOfTimeEvaluation({
    modelId: 'credit-regime-v1',
    trainEndDate: '2023-12-31',
    testStartDate: '2024-01-01',
    testEndDate: '2024-12-31',
    metrics: {accuracy: 0.78},
    predictions: [],
    sourceCitation: 'Backtest'
  });
  assert.equal(result.status, 'RECORDED');
  assert.ok(result.id.includes('credit-regime-v1:2023-12-31:2024-01-01'));
});

test('createCreditLiquidityLedger prevents duplicates', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 1.25});
  const duplicate = await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 1.25});
  assert.equal(duplicate.status, 'ALREADY_EXISTS');
});

test('getAlfredObservations filters by series and date ranges', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 1.25});
  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-13', value: 1.20});
  await ledger.addAlfredObservation({seriesId: 'BAMLH0A0HYM2', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 450});
  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-07-15', observationDate: '2024-07-14', value: 1.10});

  const t10y3m = await ledger.getAlfredObservations({seriesId: 'T10Y3M'});
  assert.equal(t10y3m.total, 3);

  const vintageJune = await ledger.getAlfredObservations({vintageDateFrom: '2024-06-01', vintageDateTo: '2024-06-30'});
  assert.equal(vintageJune.total, 3);

  const obsJune14 = await ledger.getAlfredObservations({observationDateFrom: '2024-06-14', observationDateTo: '2024-06-14'});
  assert.equal(obsJune14.total, 2);
});

test('getIssuerFinancingProfiles filters by issuer, sector, rating, and date', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addIssuerFinancingProfile({issuerId: 'ISSUER-001', sector: 'TECHNOLOGY', rating: 'AAA', asOf: '2024-12-31', totalDebt: 50000000000, maturitySchedule: []});
  await ledger.addIssuerFinancingProfile({issuerId: 'ISSUER-002', sector: 'FINANCIALS', rating: 'A', asOf: '2024-12-31', totalDebt: 200000000000, maturitySchedule: []});
  await ledger.addIssuerFinancingProfile({issuerId: 'ISSUER-001', sector: 'TECHNOLOGY', rating: 'AAA', asOf: '2023-12-31', totalDebt: 40000000000, maturitySchedule: []});

  const issuer1 = await ledger.getIssuerFinancingProfiles({issuerId: 'ISSUER-001'});
  assert.equal(issuer1.total, 2);

  const tech = await ledger.getIssuerFinancingProfiles({sector: 'TECHNOLOGY'});
  assert.equal(tech.total, 2);

  const aaa = await ledger.getIssuerFinancingProfiles({rating: 'AAA'});
  assert.equal(aaa.total, 2);

  const recent = await ledger.getIssuerFinancingProfiles({asOfFrom: '2024-01-01'});
  assert.equal(recent.total, 2);
});

test('getRateSensitivities filters by issuer, asOf, and scenario', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addRateSensitivity({issuerId: 'ISSUER-001', asOf: '2024-12-31', scenario: 'PARALLEL_UP', rateChangeBps: 100, interestExpenseDelta: 500000000});
  await ledger.addRateSensitivity({issuerId: 'ISSUER-001', asOf: '2024-12-31', scenario: 'PARALLEL_DOWN', rateChangeBps: -100, interestExpenseDelta: -500000000});
  await ledger.addRateSensitivity({issuerId: 'ISSUER-002', asOf: '2024-12-31', scenario: 'PARALLEL_UP', rateChangeBps: 100, interestExpenseDelta: 1000000000});

  const issuer1 = await ledger.getRateSensitivities({issuerId: 'ISSUER-001'});
  assert.equal(issuer1.total, 2);

  const asOf = await ledger.getRateSensitivities({asOf: '2024-12-31'});
  assert.equal(asOf.total, 3);

  const parallelUp = await ledger.getRateSensitivities({scenario: 'PARALLEL_UP'});
  assert.equal(parallelUp.total, 2);
});

test('getCreditRegimeAssessments filters by date range and regime', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addCreditRegimeAssessment({asOf: '2024-03-31', regime: 'NEUTRAL', indicators: {}, confidence: 0.6});
  await ledger.addCreditRegimeAssessment({asOf: '2024-06-30', regime: 'TIGHT', indicators: {}, confidence: 0.8});
  await ledger.addCreditRegimeAssessment({asOf: '2024-09-30', regime: 'TIGHT', indicators: {}, confidence: 0.85});

  const tight = await ledger.getCreditRegimeAssessments({regime: 'TIGHT'});
  assert.equal(tight.total, 2);

  const h1 = await ledger.getCreditRegimeAssessments({asOfFrom: '2024-01-01', asOfTo: '2024-06-30'});
  assert.equal(h1.total, 2);
});

test('getOutOfTimeEvaluations filters by model and train date', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addOutOfTimeEvaluation({modelId: 'model-v1', trainEndDate: '2023-12-31', testStartDate: '2024-01-01', testEndDate: '2024-12-31', metrics: {accuracy: 0.78}, predictions: []});
  await ledger.addOutOfTimeEvaluation({modelId: 'model-v1', trainEndDate: '2022-12-31', testStartDate: '2023-01-01', testEndDate: '2023-12-31', metrics: {accuracy: 0.75}, predictions: []});
  await ledger.addOutOfTimeEvaluation({modelId: 'model-v2', trainEndDate: '2023-12-31', testStartDate: '2024-01-01', testEndDate: '2024-12-31', metrics: {accuracy: 0.80}, predictions: []});

  const modelV1 = await ledger.getOutOfTimeEvaluations({modelId: 'model-v1'});
  assert.equal(modelV1.total, 2);

  const train2023 = await ledger.getOutOfTimeEvaluations({trainEndDateFrom: '2023-01-01', trainEndDateTo: '2023-12-31'});
  assert.equal(train2023.total, 2);
});

test('getLatestAlfredVintage returns latest observation for a vintage', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 1.25});
  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-13', value: 1.20});
  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-12', value: 1.15});

  const latest = await ledger.getLatestAlfredVintage('T10Y3M', '2024-06-15');
  assert.ok(latest);
  assert.equal(latest.observationDate, '2024-06-14');
  assert.equal(latest.value, 1.25);

  const none = await ledger.getLatestAlfredVintage('T10Y3M', '2024-07-15');
  assert.equal(none, null);
});

test('getYieldCurveSnapshot builds curve from ALFRED observations', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addAlfredObservation({seriesId: 'TB3MS', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 5.33});
  await ledger.addAlfredObservation({seriesId: 'TB6MS', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 5.25});
  await ledger.addAlfredObservation({seriesId: 'GS1', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 5.10});
  await ledger.addAlfredObservation({seriesId: 'GS2', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 4.85});
  await ledger.addAlfredObservation({seriesId: 'GS5', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 4.50});
  await ledger.addAlfredObservation({seriesId: 'GS10', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 4.35});
  await ledger.addAlfredObservation({seriesId: 'GS30', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 4.55});

  const snapshot = await ledger.getYieldCurveSnapshot('2024-06-15');
  assert.equal(snapshot.asOf, '2024-06-15');
  assert.ok(snapshot.curve.TB3MS);
  assert.ok(snapshot.curve.GS10);
  assert.ok(snapshot.spreads['10Y_3M']);
  assert.ok(snapshot.spreads['10Y_2M'] || snapshot.spreads['10Y_2Y']);
  assert.equal(snapshot.spreads['10Y_3M'], 4.35 - 5.33);
});

test('getIssuerMaturityProfile computes weighted averages', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addIssuerFinancingProfile({
    issuerId: 'ISSUER-001',
    sector: 'TECHNOLOGY',
    rating: 'AAA',
    asOf: '2024-12-31',
    totalDebt: 50000000000,
    cashEquivalents: 100000000000,
    maturitySchedule: [
      {bucket: '0-1Y', amount: 5000000000, coupon: 4.5},
      {bucket: '1-3Y', amount: 10000000000, coupon: 4.75},
      {bucket: '3-5Y', amount: 15000000000, coupon: 5.0},
      {bucket: '5-7Y', amount: 10000000000, coupon: 5.25},
      {bucket: '7-10Y', amount: 10000000000, coupon: 5.5}
    ],
    interestExpense: 2000000000,
    ebitda: 30000000000
  });

  const profile = await ledger.getIssuerMaturityProfile('ISSUER-001', '2024-12-31');
  assert.ok(profile);
  assert.equal(profile.issuerId, 'ISSUER-001');
  assert.equal(profile.totalDebt, 50000000000);
  assert.equal(profile.cashEquivalents, 100000000000);
  assert.equal(profile.netDebt, -50000000000);
  assert.equal(profile.maturityBuckets.length, 7);
  assert.ok(profile.weightedAvgMaturityYears > 0);
  assert.ok(profile.weightedAvgCoupon > 0);
  assert.equal(profile.interestCoverage, 15);
});

test('getIssuerMaturityProfile returns latest profile on or before asOf', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addIssuerFinancingProfile({issuerId: 'ISSUER-001', sector: 'TECHNOLOGY', asOf: '2023-12-31', totalDebt: 40000000000, maturitySchedule: [], interestExpense: 1500000000, ebitda: 25000000000});
  await ledger.addIssuerFinancingProfile({issuerId: 'ISSUER-001', sector: 'TECHNOLOGY', asOf: '2024-12-31', totalDebt: 50000000000, maturitySchedule: [], interestExpense: 2000000000, ebitda: 30000000000});

  const profile2024 = await ledger.getIssuerMaturityProfile('ISSUER-001', '2024-06-30');
  assert.equal(profile2024.asOf, '2023-12-31');
  assert.equal(profile2024.totalDebt, 40000000000);

  const profile2025 = await ledger.getIssuerMaturityProfile('ISSUER-001', '2025-06-30');
  assert.equal(profile2025.asOf, '2024-12-31');
  assert.equal(profile2025.totalDebt, 50000000000);
});

test('getIssuerRateSensitivity returns all scenarios for an issuer', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addRateSensitivity({issuerId: 'ISSUER-001', asOf: '2024-12-31', scenario: 'PARALLEL_UP', rateChangeBps: 100, interestExpenseDelta: 500000000, debtServiceCoverageDelta: -0.15});
  await ledger.addRateSensitivity({issuerId: 'ISSUER-001', asOf: '2024-12-31', scenario: 'PARALLEL_DOWN', rateChangeBps: -100, interestExpenseDelta: -500000000, debtServiceCoverageDelta: 0.15});
  await ledger.addRateSensitivity({issuerId: 'ISSUER-001', asOf: '2024-12-31', scenario: 'STEEPENING', rateChangeBps: 50, interestExpenseDelta: 200000000, debtServiceCoverageDelta: -0.05});

  const sensitivity = await ledger.getIssuerRateSensitivity('ISSUER-001', '2024-12-31');
  assert.ok(sensitivity);
  assert.equal(sensitivity.issuerId, 'ISSUER-001');
  assert.ok(sensitivity.scenarios.PARALLEL_UP);
  assert.ok(sensitivity.scenarios.PARALLEL_DOWN);
  assert.ok(sensitivity.scenarios.STEEPENING);
  assert.equal(sensitivity.scenarios.PARALLEL_UP.rateChangeBps, 100);
  assert.equal(sensitivity.scenarios.PARALLEL_DOWN.rateChangeBps, -100);
});

test('getCreditRegimeHistory returns recent assessments', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addCreditRegimeAssessment({asOf: '2024-03-31', regime: 'NEUTRAL', indicators: {}, confidence: 0.6});
  await ledger.addCreditRegimeAssessment({asOf: '2024-06-30', regime: 'TIGHT', indicators: {}, confidence: 0.8});
  await ledger.addCreditRegimeAssessment({asOf: '2024-09-30', regime: 'TIGHT', indicators: {}, confidence: 0.85});

  const history = await ledger.getCreditRegimeHistory(2);
  assert.equal(history.length, 2);
  assert.equal(history[0].asOf, '2024-09-30');
  assert.equal(history[1].asOf, '2024-06-30');
});

test('getCurrentCreditRegime returns latest assessment on or before asOf', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addCreditRegimeAssessment({asOf: '2024-03-31', regime: 'NEUTRAL', indicators: {}, confidence: 0.6});
  await ledger.addCreditRegimeAssessment({asOf: '2024-06-30', regime: 'TIGHT', indicators: {}, confidence: 0.8});

  const regime2024 = await ledger.getCurrentCreditRegime('2024-05-15');
  assert.ok(regime2024);
  assert.equal(regime2024.regime, 'NEUTRAL');

  const regime2024h2 = await ledger.getCurrentCreditRegime('2024-07-15');
  assert.ok(regime2024h2);
  assert.equal(regime2024h2.regime, 'TIGHT');
});

test('classifyCreditRegime computes regime from indicators', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  const tight = await ledger.classifyCreditRegime({
    nfci: 0.8,
    highYieldOas: 650,
    investmentGradeOas: 180,
    seniorLoanOfficerOpinion: 25,
    yieldCurve10y3m: -30
  });
  assert.equal(tight.regime, 'TIGHT');
  assert.ok(tight.confidence > 0.5);
  assert.ok(tight.tightScore > tight.easyScore);

  const easy = await ledger.classifyCreditRegime({
    nfci: -0.8,
    highYieldOas: 280,
    investmentGradeOas: 90,
    seniorLoanOfficerOpinion: -15,
    yieldCurve10y3m: 120
  });
  assert.equal(easy.regime, 'EASY');
  assert.ok(easy.confidence > 0.5);
  assert.ok(easy.easyScore > easy.tightScore);

  const neutral = await ledger.classifyCreditRegime({
    nfci: 0.1,
    highYieldOas: 380,
    investmentGradeOas: 130,
    seniorLoanOfficerOpinion: 2,
    yieldCurve10y3m: 50
  });
  assert.equal(neutral.regime, 'NEUTRAL');
});

test('getOutOfTimeMetrics aggregates metrics across evaluations', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addOutOfTimeEvaluation({modelId: 'model-v1', trainEndDate: '2022-12-31', testStartDate: '2023-01-01', testEndDate: '2023-12-31', metrics: {accuracy: 0.75, precision: 0.72}, predictions: []});
  await ledger.addOutOfTimeEvaluation({modelId: 'model-v1', trainEndDate: '2023-12-31', testStartDate: '2024-01-01', testEndDate: '2024-12-31', metrics: {accuracy: 0.78, precision: 0.75}, predictions: []});

  const metrics = await ledger.getOutOfTimeMetrics('model-v1');
  assert.ok(metrics);
  assert.equal(metrics.modelId, 'model-v1');
  assert.equal(metrics.evaluationCount, 2);
  assert.ok(metrics.metricsSummary.accuracy);
  assert.ok(metrics.metricsSummary.accuracy.mean > 0.76 && metrics.metricsSummary.accuracy.mean < 0.77);
  assert.ok(metrics.metricsSummary.precision);
});

test('getLedgerStats returns correct counts', async t => {
  const file = await temp(t);
  const ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 1.25});
  await ledger.addIssuerFinancingProfile({issuerId: 'ISSUER-001', sector: 'TECHNOLOGY', asOf: '2024-12-31', totalDebt: 50000000000, maturitySchedule: []});
  await ledger.addRateSensitivity({issuerId: 'ISSUER-001', asOf: '2024-12-31', scenario: 'PARALLEL_UP', rateChangeBps: 100, interestExpenseDelta: 500000000});
  await ledger.addCreditRegimeAssessment({asOf: '2024-06-15', regime: 'TIGHT', indicators: {}, confidence: 0.8});
  await ledger.addOutOfTimeEvaluation({modelId: 'model-v1', trainEndDate: '2023-12-31', testStartDate: '2024-01-01', testEndDate: '2024-12-31', metrics: {accuracy: 0.78}, predictions: []});

  const stats = await ledger.getLedgerStats();
  assert.equal(stats.alfredObservations, 1);
  assert.equal(stats.issuerProfiles, 1);
  assert.equal(stats.rateSensitivities, 1);
  assert.equal(stats.regimeAssessments, 1);
  assert.equal(stats.outOfTimeEvaluations, 1);
  assert.equal(stats.revision, 5);
});

test('ledger persists across restarts', async t => {
  const file = await temp(t);
  let ledger = createCreditLiquidityLedger({filename: file, now});

  await ledger.addAlfredObservation({seriesId: 'T10Y3M', vintageDate: '2024-06-15', observationDate: '2024-06-14', value: 1.25});
  await ledger.addIssuerFinancingProfile({issuerId: 'ISSUER-001', sector: 'TECHNOLOGY', asOf: '2024-12-31', totalDebt: 50000000000, maturitySchedule: [], interestExpense: 2000000000, ebitda: 30000000000});

  ledger = createCreditLiquidityLedger({filename: file, now});

  const obs = await ledger.getAlfredObservations({seriesId: 'T10Y3M'});
  assert.equal(obs.total, 1);
  assert.equal(obs.observations[0].value, 1.25);

  const profile = await ledger.getIssuerMaturityProfile('ISSUER-001', '2024-12-31');
  assert.ok(profile);
  assert.equal(profile.totalDebt, 50000000000);
  assert.equal(profile.interestCoverage, 15);
});