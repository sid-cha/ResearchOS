/**
 * VERT-012: Credit/liquidity/banking
 * ALFRED vintage yield curve/spreads/lending, issuer financing maturity/interest expense, regime analyses, out-of-time evaluation
 */
'use strict';

import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = value => structuredClone(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const plain = (value, max = 200) => typeof value === 'string' ? value.slice(0, max * 4).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : null;
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value ? value : null;
const instant = value => typeof value === 'string' && !Number.isNaN(Date.parse(value)) && value.length < 40 ? value : null;
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const ALFRED_SERIES = Object.freeze({
  YIELD_CURVE_10Y_3M: 'T10Y3M',
  YIELD_CURVE_10Y_2Y: 'T10Y2Y',
  YIELD_CURVE_30Y_10Y: 'T30Y10Y',
  HIGH_YIELD_OAS: 'BAMLH0A0HYM2',
  INVESTMENT_GRADE_OAS: 'BAMLC0A0CM',
  FINANCIAL_CONDITIONS_NFCI: 'NFCI',
  SENIOR_LOAN_OFFICER_OPINION: 'DRTSCILM',
  COMMERCIAL_REAL_ESTATE_LOANS: 'CRELACBW027SBOG',
  CONSUMER_LOANS: 'CONSUMER',
  BANK_CREDIT_ALL: 'TOTBKCR',
  FED_FUNDS_RATE: 'FEDFUNDS',
  SOFR: 'SOFR',
  TERM_SOFR_1M: 'SOFR1M',
  TERM_SOFR_3M: 'SOFR3M',
  TERM_SOFR_6M: 'SOFR6M',
  TERM_SOFR_12M: 'SOFR12M',
  TREASURY_3M: 'TB3MS',
  TREASURY_6M: 'TB6MS',
  TREASURY_1Y: 'GS1',
  TREASURY_2Y: 'GS2',
  TREASURY_5Y: 'GS5',
  TREASURY_10Y: 'GS10',
  TREASURY_30Y: 'GS30',
  AAA_CORPORATE_YIELD: 'AAA',
  BAA_CORPORATE_YIELD: 'BAA',
  PRIME_RATE: 'MPRIME',
  DISCOUNT_WINDOW_PRIMARY: 'DPCREDIT',
  EXCESS_RESERVES: 'EXCSRESNS',
  M2_MONEY_SUPPLY: 'M2SL',
  COMMERCIAL_PAPER_3M: 'CP3M',
  FINANCIAL_COMMERCIAL_PAPER: 'CPF3M',
  NONFINANCIAL_COMMERCIAL_PAPER: 'CPN3M'
});

const CREDIT_REGIMES = Object.freeze({
  TIGHT: 'TIGHT',
  NEUTRAL: 'NEUTRAL',
  EASY: 'EASY'
});

const MATURITY_BUCKETS = Object.freeze([
  {label: '0-1Y', min: 0, max: 1},
  {label: '1-3Y', min: 1, max: 3},
  {label: '3-5Y', min: 3, max: 5},
  {label: '5-7Y', min: 5, max: 7},
  {label: '7-10Y', min: 7, max: 10},
  {label: '10-20Y', min: 10, max: 20},
  {label: '20Y+', min: 20, max: 100}
]);

const ISSUER_SECTORS = Object.freeze([
  'FINANCIALS', 'ENERGY', 'MATERIALS', 'INDUSTRIALS', 'CONSUMER_DISCRETIONARY',
  'CONSUMER_STAPLES', 'HEALTHCARE', 'TECHNOLOGY', 'COMMUNICATION_SERVICES',
  'UTILITIES', 'REAL_ESTATE', 'SOVEREIGN'
]);

const RATING_CATEGORIES = Object.freeze([
  'AAA', 'AA', 'A', 'BBB', 'BB', 'B', 'CCC', 'CC', 'C', 'D', 'NR'
]);

function validateAlfredSeries(seriesId) {
  if (!Object.values(ALFRED_SERIES).includes(seriesId)) {
    throw fail(`Unsupported ALFRED series: ${seriesId}`);
  }
  return seriesId;
}

function validateCreditRegime(regime) {
  if (!Object.values(CREDIT_REGIMES).includes(regime)) {
    throw fail(`Invalid credit regime: ${regime}`);
  }
  return regime;
}

function validateMaturityBucket(bucket) {
  const found = MATURITY_BUCKETS.find(b => b.label === bucket);
  if (!found) throw fail(`Invalid maturity bucket: ${bucket}`);
  return found;
}

function validateIssuerSector(sector) {
  if (!ISSUER_SECTORS.includes(sector)) {
    throw fail(`Invalid issuer sector: ${sector}`);
  }
  return sector;
}

function validateRatingCategory(rating) {
  if (!RATING_CATEGORIES.includes(rating)) {
    throw fail(`Invalid rating category: ${rating}`);
  }
  return rating;
}

function validateAlfredObservation(obs) {
  if (!object(obs)) throw fail('ALFRED observation must be an object');
  const seriesId = validateAlfredSeries(obs.seriesId);
  const vintageDate = day(obs.vintageDate);
  if (!vintageDate) throw fail('ALFRED observation requires valid vintageDate');
  const observationDate = day(obs.observationDate);
  if (!observationDate) throw fail('ALFRED observation requires valid observationDate');
  if (observationDate > vintageDate) throw fail('Observation date cannot exceed vintage date');
  const value = obs.value !== undefined ? boundedNumber(obs.value) : null;
  if (value === null) throw fail('ALFRED observation requires numeric value');
  const sourceUrl = obs.sourceUrl ? safeUrl(obs.sourceUrl) : null;
  const sourceCitation = plain(obs.sourceCitation, 160);
  return {seriesId, vintageDate, observationDate, value, sourceUrl, sourceCitation};
}

function validateIssuerFinancingProfile(profile) {
  if (!object(profile)) throw fail('Issuer financing profile must be an object');
  const issuerId = plain(profile.issuerId, 64);
  if (!issuerId) throw fail('Issuer financing profile requires issuerId');
  const sector = validateIssuerSector(profile.sector);
  const rating = profile.rating ? validateRatingCategory(profile.rating) : null;
  const asOf = day(profile.asOf);
  if (!asOf) throw fail('Issuer financing profile requires valid asOf date');
  const totalDebt = profile.totalDebt !== undefined ? boundedNumber(profile.totalDebt, 0) : null;
  const cashEquivalents = profile.cashEquivalents !== undefined ? boundedNumber(profile.cashEquivalents, 0) : null;
  const maturitySchedule = profile.maturitySchedule || [];
  if (!Array.isArray(maturitySchedule)) throw fail('Maturity schedule must be an array');
  for (const bucket of maturitySchedule) {
    if (!object(bucket)) throw fail('Maturity bucket must be an object');
    validateMaturityBucket(bucket.bucket);
    if (bucket.amount !== undefined && boundedNumber(bucket.amount, 0) === null) throw fail('Maturity bucket amount must be non-negative');
    if (bucket.coupon !== undefined && boundedNumber(bucket.coupon, 0, 100) === null) throw fail('Maturity bucket coupon must be 0-100');
  }
  const interestExpense = profile.interestExpense !== undefined ? boundedNumber(profile.interestExpense, 0) : null;
  const ebitda = profile.ebitda !== undefined ? boundedNumber(profile.ebitda) : null;
  const sourceUrl = profile.sourceUrl ? safeUrl(profile.sourceUrl) : null;
  const sourceCitation = plain(profile.sourceCitation, 160);
  return {issuerId, sector, rating, asOf, totalDebt, cashEquivalents, maturitySchedule, interestExpense, ebitda, sourceUrl, sourceCitation};
}

function validateRateSensitivity(sensitivity) {
  if (!object(sensitivity)) throw fail('Rate sensitivity must be an object');
  const issuerId = plain(sensitivity.issuerId, 64);
  if (!issuerId) throw fail('Rate sensitivity requires issuerId');
  const asOf = day(sensitivity.asOf);
  if (!asOf) throw fail('Rate sensitivity requires valid asOf date');
  const scenario = plain(sensitivity.scenario, 32);
  if (!['PARALLEL_UP', 'PARALLEL_DOWN', 'STEEPENING', 'FLATTENING', 'SHORT_END_UP', 'LONG_END_UP'].includes(scenario)) {
    throw fail(`Invalid rate scenario: ${scenario}`);
  }
  const rateChangeBps = sensitivity.rateChangeBps !== undefined ? boundedNumber(sensitivity.rateChangeBps, -1000, 1000) : null;
  if (rateChangeBps === null) throw fail('Rate sensitivity requires rateChangeBps');
  const interestExpenseDelta = sensitivity.interestExpenseDelta !== undefined ? boundedNumber(sensitivity.interestExpenseDelta) : null;
  if (interestExpenseDelta === null) throw fail('Rate sensitivity requires interestExpenseDelta');
  const debtServiceCoverageDelta = sensitivity.debtServiceCoverageDelta !== undefined ? boundedNumber(sensitivity.debtServiceCoverageDelta) : null;
  const sourceCitation = plain(sensitivity.sourceCitation, 160);
  return {issuerId, asOf, scenario, rateChangeBps, interestExpenseDelta, debtServiceCoverageDelta, sourceCitation};
}

function validateCreditRegimeAssessment(assessment) {
  if (!object(assessment)) throw fail('Credit regime assessment must be an object');
  const asOf = day(assessment.asOf);
  if (!asOf) throw fail('Credit regime assessment requires valid asOf date');
  const regime = validateCreditRegime(assessment.regime);
  const indicators = assessment.indicators || {};
  if (!object(indicators)) throw fail('Indicators must be an object');
  const confidence = boundedNumber(assessment.confidence, 0, 1);
  if (confidence === null) throw fail('Credit regime assessment requires confidence (0-1)');
  const methodology = plain(assessment.methodology, 500);
  const sourceCitation = plain(assessment.sourceCitation, 160);
  return {asOf, regime, indicators, confidence, methodology, sourceCitation};
}

function validateOutOfTimeEvaluation(eval_) {
  if (!object(eval_)) throw fail('Out-of-time evaluation must be an object');
  const modelId = plain(eval_.modelId, 64);
  if (!modelId) throw fail('Out-of-time evaluation requires modelId');
  const trainEndDate = day(eval_.trainEndDate);
  if (!trainEndDate) throw fail('Out-of-time evaluation requires valid trainEndDate');
  const testStartDate = day(eval_.testStartDate);
  if (!testStartDate) throw fail('Out-of-time evaluation requires valid testStartDate');
  if (testStartDate <= trainEndDate) throw fail('Test start date must be after train end date');
  const testEndDate = day(eval_.testEndDate);
  if (!testEndDate) throw fail('Out-of-time evaluation requires valid testEndDate');
  if (testEndDate < testStartDate) throw fail('Test end date must be on or after test start date');
  const metrics = eval_.metrics || {};
  if (!object(metrics)) throw fail('Metrics must be an object');
  const predictions = eval_.predictions || [];
  if (!Array.isArray(predictions)) throw fail('Predictions must be an array');
  const sourceCitation = plain(eval_.sourceCitation, 160);
  return {modelId, trainEndDate, testStartDate, testEndDate, metrics, predictions, sourceCitation};
}

function boundedNumber(value, min, max = Number.MAX_SAFE_INTEGER) {
  return finite(value) && value >= min && value <= max ? value : null;
}

function safeUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    if ([...url.searchParams.keys()].some(key => /^(?:api[-_]?key|access[-_]?token|token|secret|password|authorization)$/i.test(key))) return null;
    return url.href;
  } catch { return null; }
}

function createCreditLiquidityLedger({filename, now = () => new Date(), maxRecords = 10000} = {}) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new TypeError('Absolute local ledger file required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    let x;
    try { x = JSON.parse(await fs.readFile(filename, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return {version: 1, revision: 0, alfredObservations: [], issuerProfiles: [], rateSensitivities: [], regimeAssessments: [], outOfTimeEvaluations: []}; throw fail('Local credit liquidity ledger unreadable', 409); }
    if (x?.version !== 1 || !Number.isSafeInteger(x.revision) || x.revision < 0) {
      throw fail('Local credit liquidity ledger schema or capacity mismatch', 409);
    }
    return x;
  }

  async function addAlfredObservation(input) {
    const obs = validateAlfredObservation(input);
    return work(async () => {
      const db = await read();
      if (db.alfredObservations.length >= maxRecords) throw fail('ALFRED observation registry capacity reached', 409);
      const id = obs.seriesId + ':' + obs.vintageDate + ':' + obs.observationDate;
      if (db.alfredObservations.some(o => o.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(obs), ...obs};
      db.alfredObservations.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addIssuerFinancingProfile(input) {
    const profile = validateIssuerFinancingProfile(input);
    return work(async () => {
      const db = await read();
      if (db.issuerProfiles.length >= maxRecords) throw fail('Issuer profile registry capacity reached', 409);
      const id = profile.issuerId + ':' + profile.asOf;
      if (db.issuerProfiles.some(p => p.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(profile), ...profile};
      db.issuerProfiles.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addRateSensitivity(input) {
    const sensitivity = validateRateSensitivity(input);
    return work(async () => {
      const db = await read();
      if (db.rateSensitivities.length >= maxRecords) throw fail('Rate sensitivity registry capacity reached', 409);
      const id = sensitivity.issuerId + ':' + sensitivity.asOf + ':' + sensitivity.scenario;
      if (db.rateSensitivities.some(s => s.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(sensitivity), ...sensitivity};
      db.rateSensitivities.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addCreditRegimeAssessment(input) {
    const assessment = validateCreditRegimeAssessment(input);
    return work(async () => {
      const db = await read();
      if (db.regimeAssessments.length >= maxRecords) throw fail('Regime assessment registry capacity reached', 409);
      const id = 'regime:' + assessment.asOf;
      if (db.regimeAssessments.some(r => r.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(assessment), ...assessment};
      db.regimeAssessments.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addOutOfTimeEvaluation(input) {
    const eval_ = validateOutOfTimeEvaluation(input);
    return work(async () => {
      const db = await read();
      if (db.outOfTimeEvaluations.length >= maxRecords) throw fail('Out-of-time evaluation registry capacity reached', 409);
      const id = eval_.modelId + ':' + eval_.trainEndDate + ':' + eval_.testStartDate;
      if (db.outOfTimeEvaluations.some(e => e.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(eval_), ...eval_};
      db.outOfTimeEvaluations.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function getAlfredObservations({seriesId, vintageDateFrom, vintageDateTo, observationDateFrom, observationDateTo, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let obs = db.alfredObservations;
      if (seriesId) obs = obs.filter(o => o.seriesId === seriesId);
      if (vintageDateFrom) {
        const from = day(vintageDateFrom);
        if (!from) throw fail('Invalid vintageDateFrom');
        obs = obs.filter(o => o.vintageDate >= from);
      }
      if (vintageDateTo) {
        const to = day(vintageDateTo);
        if (!to) throw fail('Invalid vintageDateTo');
        obs = obs.filter(o => o.vintageDate <= to);
      }
      if (observationDateFrom) {
        const from = day(observationDateFrom);
        if (!from) throw fail('Invalid observationDateFrom');
        obs = obs.filter(o => o.observationDate >= from);
      }
      if (observationDateTo) {
        const to = day(observationDateTo);
        if (!to) throw fail('Invalid observationDateTo');
        obs = obs.filter(o => o.observationDate <= to);
      }
      obs = obs.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? obs.findIndex(o => o.id === cursor) + 1 : 0;
      const page = obs.slice(start, start + limit);
      return {observations: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: obs.length};
    });
  }

  async function getIssuerFinancingProfiles({issuerId, sector, rating, asOfFrom, asOfTo, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let profiles = db.issuerProfiles;
      if (issuerId) profiles = profiles.filter(p => p.issuerId === issuerId);
      if (sector) profiles = profiles.filter(p => p.sector === sector);
      if (rating) profiles = profiles.filter(p => p.rating === rating);
      if (asOfFrom) {
        const from = day(asOfFrom);
        if (!from) throw fail('Invalid asOfFrom');
        profiles = profiles.filter(p => p.asOf >= from);
      }
      if (asOfTo) {
        const to = day(asOfTo);
        if (!to) throw fail('Invalid asOfTo');
        profiles = profiles.filter(p => p.asOf <= to);
      }
      profiles = profiles.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? profiles.findIndex(p => p.id === cursor) + 1 : 0;
      const page = profiles.slice(start, start + limit);
      return {profiles: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: profiles.length};
    });
  }

  async function getRateSensitivities({issuerId, asOf, scenario, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let sensitivities = db.rateSensitivities;
      if (issuerId) sensitivities = sensitivities.filter(s => s.issuerId === issuerId);
      if (asOf) {
        const target = day(asOf);
        if (!target) throw fail('Invalid asOf');
        sensitivities = sensitivities.filter(s => s.asOf === target);
      }
      if (scenario) sensitivities = sensitivities.filter(s => s.scenario === scenario);
      sensitivities = sensitivities.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? sensitivities.findIndex(s => s.id === cursor) + 1 : 0;
      const page = sensitivities.slice(start, start + limit);
      return {sensitivities: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: sensitivities.length};
    });
  }

  async function getCreditRegimeAssessments({asOfFrom, asOfTo, regime, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let assessments = db.regimeAssessments;
      if (asOfFrom) {
        const from = day(asOfFrom);
        if (!from) throw fail('Invalid asOfFrom');
        assessments = assessments.filter(a => a.asOf >= from);
      }
      if (asOfTo) {
        const to = day(asOfTo);
        if (!to) throw fail('Invalid asOfTo');
        assessments = assessments.filter(a => a.asOf <= to);
      }
      if (regime) assessments = assessments.filter(a => a.regime === regime);
      assessments = assessments.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? assessments.findIndex(a => a.id === cursor) + 1 : 0;
      const page = assessments.slice(start, start + limit);
      return {assessments: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: assessments.length};
    });
  }

  async function getOutOfTimeEvaluations({modelId, trainEndDateFrom, trainEndDateTo, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let evals = db.outOfTimeEvaluations;
      if (modelId) evals = evals.filter(e => e.modelId === modelId);
      if (trainEndDateFrom) {
        const from = day(trainEndDateFrom);
        if (!from) throw fail('Invalid trainEndDateFrom');
        evals = evals.filter(e => e.trainEndDate >= from);
      }
      if (trainEndDateTo) {
        const to = day(trainEndDateTo);
        if (!to) throw fail('Invalid trainEndDateTo');
        evals = evals.filter(e => e.trainEndDate <= to);
      }
      evals = evals.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? evals.findIndex(e => e.id === cursor) + 1 : 0;
      const page = evals.slice(start, start + limit);
      return {evaluations: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: evals.length};
    });
  }

  async function getLatestAlfredVintage(seriesId, asOf) {
    validateAlfredSeries(seriesId);
    const target = day(asOf);
    if (!target) throw fail('Invalid asOf date');
    return work(async () => {
      const db = await read();
      const obs = db.alfredObservations
        .filter(o => o.seriesId === seriesId && o.vintageDate === target)
        .sort((a, b) => b.observationDate.localeCompare(a.observationDate));
      return obs.length > 0 ? copy(obs[0]) : null;
    });
  }

  async function getYieldCurveSnapshot(asOf) {
    const target = day(asOf);
    if (!target) throw fail('Invalid asOf date');
    return work(async () => {
      const db = await read();
      const curveSeries = [
        ALFRED_SERIES.TREASURY_3M, ALFRED_SERIES.TREASURY_6M, ALFRED_SERIES.TREASURY_1Y,
        ALFRED_SERIES.TREASURY_2Y, ALFRED_SERIES.TREASURY_5Y, ALFRED_SERIES.TREASURY_10Y,
        ALFRED_SERIES.TREASURY_30Y
      ];
      const snapshot = {};
      for (const seriesId of curveSeries) {
        const obs = db.alfredObservations
          .filter(o => o.seriesId === seriesId && o.vintageDate === target)
          .sort((a, b) => b.observationDate.localeCompare(a.observationDate));
        if (obs.length > 0) {
          snapshot[seriesId] = {value: obs[0].value, observationDate: obs[0].observationDate};
        }
      }
      const spreads = {};
      if (snapshot[ALFRED_SERIES.TREASURY_10Y] && snapshot[ALFRED_SERIES.TREASURY_3M]) {
        spreads['10Y_3M'] = snapshot[ALFRED_SERIES.TREASURY_10Y].value - snapshot[ALFRED_SERIES.TREASURY_3M].value;
      }
      if (snapshot[ALFRED_SERIES.TREASURY_10Y] && snapshot[ALFRED_SERIES.TREASURY_2Y]) {
        spreads['10Y_2Y'] = snapshot[ALFRED_SERIES.TREASURY_10Y].value - snapshot[ALFRED_SERIES.TREASURY_2Y].value;
      }
      if (snapshot[ALFRED_SERIES.TREASURY_30Y] && snapshot[ALFRED_SERIES.TREASURY_10Y]) {
        spreads['30Y_10Y'] = snapshot[ALFRED_SERIES.TREASURY_30Y].value - snapshot[ALFRED_SERIES.TREASURY_10Y].value;
      }
      return {asOf: target, curve: snapshot, spreads, fetchedAt: now().toISOString()};
    });
  }

  async function getIssuerMaturityProfile(issuerId, asOf) {
    const target = day(asOf);
    if (!target) throw fail('Invalid asOf date');
    return work(async () => {
      const db = await read();
      const profiles = db.issuerProfiles
        .filter(p => p.issuerId === issuerId && p.asOf <= target)
        .sort((a, b) => b.asOf.localeCompare(a.asOf));
      if (profiles.length === 0) return null;
      const latest = profiles[0];
      const buckets = MATURITY_BUCKETS.map(b => {
        const bucketData = latest.maturitySchedule.find(m => m.bucket === b.label);
        return {
          bucket: b.label,
          minYears: b.min,
          maxYears: b.max,
          amount: bucketData?.amount || 0,
          coupon: bucketData?.coupon || null
        };
      });
      const totalScheduled = buckets.reduce((sum, b) => sum + b.amount, 0);
      const weightedAvgMaturity = totalScheduled > 0
        ? buckets.reduce((sum, b) => sum + b.amount * ((b.minYears + b.maxYears) / 2), 0) / totalScheduled
        : null;
      const weightedAvgCoupon = totalScheduled > 0
        ? buckets.filter(b => b.coupon !== null).reduce((sum, b) => sum + b.amount * b.coupon, 0) / buckets.filter(b => b.coupon !== null).reduce((sum, b) => sum + b.amount, 0)
        : null;
      return {
        issuerId,
        asOf: latest.asOf,
        sector: latest.sector,
        rating: latest.rating,
        totalDebt: latest.totalDebt,
        cashEquivalents: latest.cashEquivalents,
        netDebt: latest.totalDebt !== null && latest.cashEquivalents !== null ? latest.totalDebt - latest.cashEquivalents : null,
        maturityBuckets: buckets,
        totalScheduled,
        weightedAvgMaturityYears: weightedAvgMaturity,
        weightedAvgCoupon: weightedAvgCoupon,
        interestExpense: latest.interestExpense,
        ebitda: latest.ebitda,
        interestCoverage: latest.interestExpense !== null && latest.ebitda !== null && latest.interestExpense > 0 ? latest.ebitda / latest.interestExpense : null
      };
    });
  }

  async function getIssuerRateSensitivity(issuerId, asOf) {
    const target = day(asOf);
    if (!target) throw fail('Invalid asOf date');
    return work(async () => {
      const db = await read();
      const sensitivities = db.rateSensitivities
        .filter(s => s.issuerId === issuerId && s.asOf === target);
      if (sensitivities.length === 0) return null;
      const scenarios = ['PARALLEL_UP', 'PARALLEL_DOWN', 'STEEPENING', 'FLATTENING', 'SHORT_END_UP', 'LONG_END_UP'];
      const result = {issuerId, asOf: target, scenarios: {}};
      for (const scenario of scenarios) {
        const s = sensitivities.find(x => x.scenario === scenario);
        if (s) {
          result.scenarios[scenario] = {
            rateChangeBps: s.rateChangeBps,
            interestExpenseDelta: s.interestExpenseDelta,
            debtServiceCoverageDelta: s.debtServiceCoverageDelta
          };
        }
      }
      return result;
    });
  }

  async function getCreditRegimeHistory(limit = 50) {
    return work(async () => {
      const db = await read();
      return db.regimeAssessments
        .sort((a, b) => b.asOf.localeCompare(a.asOf))
        .slice(0, limit)
        .map(copy);
    });
  }

  async function getCurrentCreditRegime(asOf) {
    const target = day(asOf);
    if (!target) throw fail('Invalid asOf date');
    return work(async () => {
      const db = await read();
      const assessments = db.regimeAssessments
        .filter(a => a.asOf <= target)
        .sort((a, b) => b.asOf.localeCompare(a.asOf));
      return assessments.length > 0 ? copy(assessments[0]) : null;
    });
  }

  async function classifyCreditRegime(indicators) {
    const nfci = indicators.nfci;
    const hyOas = indicators.highYieldOas;
    const igOas = indicators.investmentGradeOas;
    const sloos = indicators.seniorLoanOfficerOpinion;
    const yieldCurve = indicators.yieldCurve10y3m;
    let tightScore = 0, easyScore = 0;
    if (nfci !== undefined) {
      if (nfci > 0.5) tightScore += 0.3;
      else if (nfci > 0) tightScore += 0.15;
      else if (nfci < -0.5) easyScore += 0.3;
      else if (nfci < 0) easyScore += 0.15;
    }
    if (hyOas !== undefined) {
      if (hyOas > 600) tightScore += 0.25;
      else if (hyOas > 400) tightScore += 0.15;
      else if (hyOas < 300) easyScore += 0.2;
      else if (hyOas < 350) easyScore += 0.1;
    }
    if (igOas !== undefined) {
      if (igOas > 200) tightScore += 0.15;
      else if (igOas > 150) tightScore += 0.1;
      else if (igOas < 100) easyScore += 0.15;
      else if (igOas < 120) easyScore += 0.1;
    }
    if (sloos !== undefined) {
      if (sloos > 20) tightScore += 0.2;
      else if (sloos > 10) tightScore += 0.1;
      else if (sloos < -10) easyScore += 0.2;
      else if (sloos < 0) easyScore += 0.1;
    }
    if (yieldCurve !== undefined) {
      if (yieldCurve < -50) tightScore += 0.1;
      else if (yieldCurve < 0) tightScore += 0.05;
      else if (yieldCurve > 150) easyScore += 0.1;
      else if (yieldCurve > 100) easyScore += 0.05;
    }
    let regime, confidence;
    if (tightScore > easyScore && tightScore >= 0.3) {
      regime = CREDIT_REGIMES.TIGHT;
      confidence = Math.min(tightScore, 0.95);
    } else if (easyScore > tightScore && easyScore >= 0.3) {
      regime = CREDIT_REGIMES.EASY;
      confidence = Math.min(easyScore, 0.95);
    } else {
      regime = CREDIT_REGIMES.NEUTRAL;
      confidence = 1 - Math.abs(tightScore - easyScore);
    }
    return {regime, confidence, tightScore, easyScore, indicatorsUsed: Object.keys(indicators).filter(k => indicators[k] !== undefined)};
  }

  async function getOutOfTimeMetrics(modelId) {
    return work(async () => {
      const db = await read();
      const evals = db.outOfTimeEvaluations.filter(e => e.modelId === modelId);
      if (evals.length === 0) return null;
      const allMetrics = evals.flatMap(e => Object.entries(e.metrics).map(([k, v]) => ({metric: k, value: v, testPeriod: e.testStartDate + ' to ' + e.testEndDate})));
      const byMetric = {};
      for (const m of allMetrics) {
        if (!byMetric[m.metric]) byMetric[m.metric] = [];
        byMetric[m.metric].push(m.value);
      }
      const summary = {};
      for (const [metric, values] of Object.entries(byMetric)) {
        const nums = values.filter(v => typeof v === 'number' && Number.isFinite(v));
        if (nums.length > 0) {
          summary[metric] = {
            count: nums.length,
            mean: nums.reduce((a, b) => a + b, 0) / nums.length,
            min: Math.min(...nums),
            max: Math.max(...nums),
            stdDev: Math.sqrt(nums.reduce((a, b) => a + Math.pow(b - nums.reduce((x, y) => x + y, 0) / nums.length, 2), 0) / nums.length)
          };
        }
      }
      return {modelId, evaluationCount: evals.length, metricsSummary: summary, evaluations: evals.map(copy)};
    });
  }

  async function getLedgerStats() {
    return work(async () => {
      const db = await read();
      return {
        alfredObservations: db.alfredObservations.length,
        issuerProfiles: db.issuerProfiles.length,
        rateSensitivities: db.rateSensitivities.length,
        regimeAssessments: db.regimeAssessments.length,
        outOfTimeEvaluations: db.outOfTimeEvaluations.length,
        revision: db.revision
      };
    });
  }

  return {
    addAlfredObservation,
    addIssuerFinancingProfile,
    addRateSensitivity,
    addCreditRegimeAssessment,
    addOutOfTimeEvaluation,
    getAlfredObservations,
    getIssuerFinancingProfiles,
    getRateSensitivities,
    getCreditRegimeAssessments,
    getOutOfTimeEvaluations,
    getLatestAlfredVintage,
    getYieldCurveSnapshot,
    getIssuerMaturityProfile,
    getIssuerRateSensitivity,
    getCreditRegimeHistory,
    getCurrentCreditRegime,
    classifyCreditRegime,
    getOutOfTimeMetrics,
    getLedgerStats
  };
}

export {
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
};