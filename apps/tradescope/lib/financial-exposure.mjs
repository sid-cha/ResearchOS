/**
 * EXP-006: Sector-specific measured financial exposure
 * Revenue/volume/cost/insurance contract inputs, operating leverage, recovery costs, avoided expenses
 * Missing data produces UNAVAILABLE, not hypothetical financial dollars
 */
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
const boundedNumber = (value, min, max) => finite(value) && value >= min && value <= max ? value : null;
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const SECTORS = Object.freeze({
  AGRICULTURE: 'AGRICULTURE',
  ENERGY: 'ENERGY',
  AVIATION: 'AVIATION',
  SHIPPING: 'SHIPPING',
  MANUFACTURING: 'MANUFACTURING',
  MINING: 'MINING',
  UTILITIES: 'UTILITIES',
  REAL_ESTATE: 'REAL_ESTATE',
  INSURANCE: 'INSURANCE',
  RETAIL: 'RETAIL',
  TECHNOLOGY: 'TECHNOLOGY',
  HEALTHCARE: 'HEALTHCARE',
  FINANCIAL_SERVICES: 'FINANCIAL_SERVICES',
  TRANSPORTATION: 'TRANSPORTATION',
  CONSTRUCTION: 'CONSTRUCTION'
});

const EXPOSURE_STATES = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  UNAVAILABLE: 'UNAVAILABLE',
  PARTIAL: 'PARTIAL'
});

const INPUT_TYPES = Object.freeze({
  REVENUE: 'REVENUE',
  VOLUME: 'VOLUME',
  COST: 'COST',
  INSURANCE_CONTRACT: 'INSURANCE_CONTRACT',
  OPERATING_LEVERAGE: 'OPERATING_LEVERAGE',
  RECOVERY_COST: 'RECOVERY_COST',
  AVOIDED_EXPENSE: 'AVOIDED_EXPENSE'
});

const EXPOSURE_ID = /^[A-Za-z][A-Za-z0-9._-]{1,63}$/;
const ENTITY_ID = /^[A-Za-z][A-Za-z0-9._-]{1,63}$/;
const CITATION_ID = /^[A-Za-z0-9_.:/-]{1,160}$/;

function validateExposureInput(input) {
  if (!object(input)) throw fail('Exposure input must be an object');
  const id = input.id;
  if (!id || !EXPOSURE_ID.test(id)) throw fail('Exposure input requires valid id');
  const entityId = input.entityId;
  if (!entityId || !ENTITY_ID.test(entityId)) throw fail('Exposure input requires valid entityId');
  const sector = plain(input.sector, 30);
  if (!sector || !Object.values(SECTORS).includes(sector)) throw fail('Exposure input requires valid sector');
  const type = plain(input.type, 30);
  if (!type || !Object.values(INPUT_TYPES).includes(type)) throw fail('Exposure input requires valid type');
  const period = input.period;
  if (!object(period)) throw fail('Exposure input requires period object');
  const periodStart = day(period.start);
  const periodEnd = day(period.end);
  if (!periodStart || !periodEnd || periodStart > periodEnd) throw fail('Exposure input requires valid period start/end');
  const value = input.value;
  if (value === null || value === undefined) throw fail('Exposure input requires value');
  if (!finite(value)) throw fail('Exposure input value must be a finite number');
  const unit = plain(input.unit, 20);
  if (!unit) throw fail('Exposure input requires unit');
  const currency = plain(input.currency, 3);
  const sourceCitation = input.sourceCitation ? plain(input.sourceCitation, 200) : null;
  if (!sourceCitation) throw fail('Exposure input requires source citation');
  const reportedAt = instant(input.reportedAt);
  if (!reportedAt) throw fail('Exposure input requires reportedAt timestamp');
  const methodology = plain(input.methodology, 500);
  const adjustments = input.adjustments || [];
  if (!Array.isArray(adjustments)) throw fail('Adjustments must be an array');
  for (const adj of adjustments) {
    if (!object(adj) || !plain(adj.description, 200) || !finite(adj.amount)) {
      throw fail('Each adjustment requires description and amount');
    }
  }
  return {id, entityId, sector, type, period: {start: periodStart, end: periodEnd}, value, unit, currency, sourceCitation, reportedAt, methodology, adjustments};
}

function validateOperatingLeverageInput(input) {
  if (!object(input)) throw fail('Operating leverage input must be an object');
  const entityId = input.entityId;
  if (!entityId || !ENTITY_ID.test(entityId)) throw fail('Operating leverage input requires valid entityId');
  const sector = plain(input.sector, 30);
  if (!sector || !Object.values(SECTORS).includes(sector)) throw fail('Operating leverage input requires valid sector');
  const period = input.period;
  if (!object(period)) throw fail('Operating leverage input requires period object');
  const periodStart = day(period.start);
  const periodEnd = day(period.end);
  if (!periodStart || !periodEnd || periodStart > periodEnd) throw fail('Operating leverage input requires valid period start/end');
  const revenue = input.revenue;
  const variableCosts = input.variableCosts;
  const fixedCosts = input.fixedCosts;
  const ebit = input.ebit;
  if (revenue === undefined || variableCosts === undefined || fixedCosts === undefined || ebit === undefined) {
    throw fail('Operating leverage input requires revenue, variableCosts, fixedCosts, and ebit');
  }
  if (!finite(revenue) || !finite(variableCosts) || !finite(fixedCosts) || !finite(ebit)) {
    throw fail('All financial values must be finite numbers');
  }
  const sourceCitation = plain(input.sourceCitation, 200);
  if (!sourceCitation) throw fail('Operating leverage input requires source citation');
  const reportedAt = instant(input.reportedAt);
  if (!reportedAt) throw fail('Operating leverage input requires reportedAt timestamp');
  return {entityId, sector, period: {start: periodStart, end: periodEnd}, revenue, variableCosts, fixedCosts, ebit, sourceCitation, reportedAt};
}

function validateInsuranceContractInput(input) {
  if (!object(input)) throw fail('Insurance contract input must be an object');
  const entityId = input.entityId;
  if (!entityId || !ENTITY_ID.test(entityId)) throw fail('Insurance contract input requires valid entityId');
  const sector = plain(input.sector, 30);
  if (!sector || !Object.values(SECTORS).includes(sector)) throw fail('Insurance contract input requires valid sector');
  const contractId = plain(input.contractId, 60);
  if (!contractId) throw fail('Insurance contract input requires contractId');
  const coverageType = plain(input.coverageType, 50);
  if (!coverageType) throw fail('Insurance contract input requires coverageType');
  const limit = input.limit;
  const deductible = input.deductible;
  const premium = input.premium;
  if (limit === undefined || deductible === undefined || premium === undefined) {
    throw fail('Insurance contract input requires limit, deductible, and premium');
  }
  if (!finite(limit) || !finite(deductible) || !finite(premium)) {
    throw fail('All insurance values must be finite numbers');
  }
  const currency = plain(input.currency, 3);
  if (!currency) throw fail('Insurance contract input requires currency');
  const period = input.period;
  if (!object(period)) throw fail('Insurance contract input requires period object');
  const periodStart = day(period.start);
  const periodEnd = day(period.end);
  if (!periodStart || !periodEnd || periodStart > periodEnd) throw fail('Insurance contract input requires valid period start/end');
  const sourceCitation = plain(input.sourceCitation, 200);
  if (!sourceCitation) throw fail('Insurance contract input requires source citation');
  const reportedAt = instant(input.reportedAt);
  if (!reportedAt) throw fail('Insurance contract input requires reportedAt timestamp');
  const exclusions = input.exclusions || [];
  if (!Array.isArray(exclusions)) throw fail('Exclusions must be an array');
  return {entityId, sector, contractId, coverageType, limit, deductible, premium, currency, period: {start: periodStart, end: periodEnd}, sourceCitation, reportedAt, exclusions};
}

function validateRecoveryCostInput(input) {
  if (!object(input)) throw fail('Recovery cost input must be an object');
  const entityId = input.entityId;
  if (!entityId || !ENTITY_ID.test(entityId)) throw fail('Recovery cost input requires valid entityId');
  const sector = plain(input.sector, 30);
  if (!sector || !Object.values(SECTORS).includes(sector)) throw fail('Recovery cost input requires valid sector');
  const eventId = plain(input.eventId, 60);
  if (!eventId) throw fail('Recovery cost input requires eventId');
  const costCategory = plain(input.costCategory, 50);
  if (!costCategory) throw fail('Recovery cost input requires costCategory');
  const estimatedCost = input.estimatedCost;
  const actualCost = input.actualCost;
  if (estimatedCost === undefined && actualCost === undefined) {
    throw fail('Recovery cost input requires estimatedCost or actualCost');
  }
  if (estimatedCost !== undefined && !finite(estimatedCost)) throw fail('Estimated cost must be a finite number');
  if (actualCost !== undefined && !finite(actualCost)) throw fail('Actual cost must be a finite number');
  const currency = plain(input.currency, 3);
  if (!currency) throw fail('Recovery cost input requires currency');
  const period = input.period;
  if (!object(period)) throw fail('Recovery cost input requires period object');
  const periodStart = day(period.start);
  const periodEnd = day(period.end);
  if (!periodStart || !periodEnd || periodStart > periodEnd) throw fail('Recovery cost input requires valid period start/end');
  const sourceCitation = plain(input.sourceCitation, 200);
  if (!sourceCitation) throw fail('Recovery cost input requires source citation');
  const reportedAt = instant(input.reportedAt);
  if (!reportedAt) throw fail('Recovery cost input requires reportedAt timestamp');
  const methodology = plain(input.methodology, 500);
  return {entityId, sector, eventId, costCategory, estimatedCost, actualCost, currency, period: {start: periodStart, end: periodEnd}, sourceCitation, reportedAt, methodology};
}

function validateAvoidedExpenseInput(input) {
  if (!object(input)) throw fail('Avoided expense input must be an object');
  const entityId = input.entityId;
  if (!entityId || !ENTITY_ID.test(entityId)) throw fail('Avoided expense input requires valid entityId');
  const sector = plain(input.sector, 30);
  if (!sector || !Object.values(SECTORS).includes(sector)) throw fail('Avoided expense input requires valid sector');
  const eventId = plain(input.eventId, 60);
  if (!eventId) throw fail('Avoided expense input requires eventId');
  const expenseCategory = plain(input.expenseCategory, 50);
  if (!expenseCategory) throw fail('Avoided expense input requires expenseCategory');
  const avoidedAmount = input.avoidedAmount;
  if (avoidedAmount === undefined || !finite(avoidedAmount)) throw fail('Avoided expense input requires avoidedAmount as finite number');
  const currency = plain(input.currency, 3);
  if (!currency) throw fail('Avoided expense input requires currency');
  const period = input.period;
  if (!object(period)) throw fail('Avoided expense input requires period object');
  const periodStart = day(period.start);
  const periodEnd = day(period.end);
  if (!periodStart || !periodEnd || periodStart > periodEnd) throw fail('Avoided expense input requires valid period start/end');
  const sourceCitation = plain(input.sourceCitation, 200);
  if (!sourceCitation) throw fail('Avoided expense input requires source citation');
  const reportedAt = instant(input.reportedAt);
  if (!reportedAt) throw fail('Avoided expense input requires reportedAt timestamp');
  const methodology = plain(input.methodology, 500);
  const baseline = input.baseline;
  if (baseline === undefined || !finite(baseline)) throw fail('Avoided expense input requires baseline as finite number');
  return {entityId, sector, eventId, expenseCategory, avoidedAmount, currency, period: {start: periodStart, end: periodEnd}, sourceCitation, reportedAt, methodology, baseline};
}

function calculateOperatingLeverage(revenue, variableCosts, fixedCosts, ebit) {
  if (revenue <= 0) return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'Revenue must be positive'};
  const contributionMargin = revenue - variableCosts;
  if (contributionMargin <= 0) return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'Contribution margin must be positive'};
  const degreeOfOperatingLeverage = contributionMargin / ebit;
  if (!finite(degreeOfOperatingLeverage)) return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'EBIT must be non-zero'};
  const fixedCostRatio = fixedCosts / revenue;
  const variableCostRatio = variableCosts / revenue;
  return {
    state: EXPOSURE_STATES.AVAILABLE,
    degreeOfOperatingLeverage,
    fixedCostRatio,
    variableCostRatio,
    contributionMargin,
    contributionMarginRatio: contributionMargin / revenue
  };
}

function calculateRecoveryCostEstimate(insuranceContracts, eventType, damageEstimate) {
  if (!Array.isArray(insuranceContracts) || insuranceContracts.length === 0) {
    return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'No insurance contracts provided'};
  }
  if (damageEstimate === undefined || !finite(damageEstimate) || damageEstimate < 0) {
    return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'Damage estimate required'};
  }
  let totalRecovery = 0;
  let hasValidContract = false;
  for (const contract of insuranceContracts) {
    if (contract.coverageType !== eventType && contract.coverageType !== 'ALL_RISK') continue;
    const covered = Math.max(0, damageEstimate - contract.deductible);
    const recovery = Math.min(covered, contract.limit);
    totalRecovery += recovery;
    hasValidContract = true;
  }
  if (!hasValidContract) {
    return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'No applicable insurance coverage for event type'};
  }
  return {state: EXPOSURE_STATES.AVAILABLE, estimatedRecovery: totalRecovery, netExposure: Math.max(0, damageEstimate - totalRecovery)};
}

function calculateAvoidedExpenses(baselineExpenses, actualExpenses, eventPeriod, methodology) {
  if (baselineExpenses === undefined || !finite(baselineExpenses) || baselineExpenses < 0) {
    return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'Baseline expenses required'};
  }
  if (actualExpenses === undefined || !finite(actualExpenses) || actualExpenses < 0) {
    return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'Actual expenses required'};
  }
  const avoided = baselineExpenses - actualExpenses;
  if (avoided <= 0) return {state: EXPOSURE_STATES.AVAILABLE, avoidedAmount: 0, note: 'No avoided expenses'};
  return {state: EXPOSURE_STATES.AVAILABLE, avoidedAmount: avoided, methodology};
}

function aggregateExposure(inputs, entityId, sector, asOf) {
  const targetDate = day(asOf);
  if (!targetDate) throw fail('Valid asOf date required');
  const relevant = inputs.filter(i => i.entityId === entityId && i.sector === sector && day(i.period.end) <= targetDate);
  if (relevant.length === 0) return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'No exposure inputs for entity/sector/period'};
  const byType = {};
  for (const input of relevant) {
    if (!byType[input.type]) byType[input.type] = [];
    byType[input.type].push(input);
  }
  const result = {entityId, sector, asOf, inputs: relevant.map(copy), aggregated: {}, state: EXPOSURE_STATES.AVAILABLE};
  for (const [type, items] of Object.entries(byType)) {
    const latest = items.sort((a, b) => day(b.period.end).localeCompare(day(a.period.end)))[0];
    result.aggregated[type] = {value: latest.value, unit: latest.unit, currency: latest.currency, period: latest.period, sourceCitation: latest.sourceCitation};
  }
  const requiredTypes = [INPUT_TYPES.REVENUE, INPUT_TYPES.COST, INPUT_TYPES.VOLUME];
  for (const req of requiredTypes) {
    if (!byType[req] || byType[req].length === 0) {
      result.state = EXPOSURE_STATES.PARTIAL;
      result.aggregated[req] = {state: EXPOSURE_STATES.UNAVAILABLE, reason: `Missing ${req} input`};
    }
  }
  return result;
}

function createFinancialExposureRegistry({filename, now = () => new Date(), maxInputs = 10000} = {}) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new TypeError('Absolute local registry path required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    let x;
    try { x = JSON.parse(await fs.readFile(filename, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return {version: 1, revision: 0, inputs: [], operatingLeverage: [], insuranceContracts: [], recoveryCosts: [], avoidedExpenses: []}; throw fail('Local financial exposure registry unreadable', 409); }
    if (x?.version !== 1 || !Number.isSafeInteger(x.revision) || x.revision < 0 ||
        !Array.isArray(x.inputs) || x.inputs.length > maxInputs) {
      throw fail('Local financial exposure registry schema or capacity mismatch', 409);
    }
    return x;
  }

  async function listInputs({entityId, sector, type, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let inputs = db.inputs;
      if (entityId) inputs = inputs.filter(i => i.entityId === entityId);
      if (sector) inputs = inputs.filter(i => i.sector === sector);
      if (type) inputs = inputs.filter(i => i.type === type);
      inputs = inputs.sort((a, b) => day(b.period.end).localeCompare(day(a.period.end)));
      const start = cursor ? inputs.findIndex(i => i.id === cursor) + 1 : 0;
      const page = inputs.slice(start, start + limit);
      return {inputs: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: inputs.length};
    });
  }

  async function addInput(input) {
    const validated = validateExposureInput(input);
    return work(async () => {
      const db = await read();
      if (db.inputs.length >= maxInputs) throw fail('Exposure input registry capacity reached', 409);
      if (db.inputs.some(i => i.id === validated.id)) return {status: 'ALREADY_EXISTS', id: validated.id, revision: db.revision};
      const item = {id: validated.id, createdAt: now().toISOString(), evidenceHash: sha(validated), ...validated};
      db.inputs.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addOperatingLeverage(input) {
    const validated = validateOperatingLeverageInput(input);
    return work(async () => {
      const db = await read();
      const id = 'ol-' + randomUUID();
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(validated), ...validated};
      db.operatingLeverage.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addInsuranceContract(input) {
    const validated = validateInsuranceContractInput(input);
    return work(async () => {
      const db = await read();
      const id = 'ic-' + randomUUID();
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(validated), ...validated};
      db.insuranceContracts.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addRecoveryCost(input) {
    const validated = validateRecoveryCostInput(input);
    return work(async () => {
      const db = await read();
      const id = 'rc-' + randomUUID();
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(validated), ...validated};
      db.recoveryCosts.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addAvoidedExpense(input) {
    const validated = validateAvoidedExpenseInput(input);
    return work(async () => {
      const db = await read();
      const id = 'ae-' + randomUUID();
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(validated), ...validated};
      db.avoidedExpenses.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function getEntityExposure(entityId, sector, asOf) {
    return work(async () => {
      const db = await read();
      return aggregateExposure(db.inputs, entityId, sector, asOf);
    });
  }

  async function getOperatingLeverage(entityId, sector, asOf) {
    return work(async () => {
      const db = await read();
      const targetDate = day(asOf);
      if (!targetDate) throw fail('Valid asOf date required');
      const relevant = db.operatingLeverage.filter(o => o.entityId === entityId && o.sector === sector && day(o.period.end) <= targetDate);
      if (relevant.length === 0) return {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'No operating leverage data for entity/sector/period'};
      const latest = relevant.sort((a, b) => day(b.period.end).localeCompare(day(a.period.end)))[0];
      return calculateOperatingLeverage(latest.revenue, latest.variableCosts, latest.fixedCosts, latest.ebit);
    });
  }

  async function getInsuranceContracts(entityId, sector, asOf) {
    return work(async () => {
      const db = await read();
      const targetDate = day(asOf);
      if (!targetDate) throw fail('Valid asOf date required');
      return db.insuranceContracts.filter(c => c.entityId === entityId && c.sector === sector && day(c.period.end) <= targetDate).map(copy);
    });
  }

  async function getRecoveryCosts(entityId, sector, eventId) {
    return work(async () => {
      const db = await read();
      return db.recoveryCosts.filter(c => c.entityId === entityId && c.sector === sector && c.eventId === eventId).map(copy);
    });
  }

  async function getAvoidedExpenses(entityId, sector, eventId) {
    return work(async () => {
      const db = await read();
      return db.avoidedExpenses.filter(c => c.entityId === entityId && c.sector === sector && c.eventId === eventId).map(copy);
    });
  }

  async function estimateEventExposure(entityId, sector, eventId, eventType, damageEstimate, asOf) {
    return work(async () => {
      const db = await read();
      const contracts = await getInsuranceContracts(entityId, sector, asOf);
      const recovery = calculateRecoveryCostEstimate(contracts, eventType, damageEstimate);
      const avoided = db.avoidedExpenses.filter(a => a.entityId === entityId && a.sector === sector && a.eventId === eventId);
      let totalAvoided = 0;
      for (const a of avoided) {
        const calc = calculateAvoidedExpenses(a.baseline, a.avoidedAmount + a.baseline, a.period, a.methodology);
        if (calc.state === EXPOSURE_STATES.AVAILABLE) totalAvoided += calc.avoidedAmount;
      }
      const operatingLeverage = await getOperatingLeverage(entityId, sector, asOf);
      return {
        entityId,
        sector,
        eventId,
        eventType,
        damageEstimate,
        asOf,
        insuranceRecovery: recovery,
        avoidedExpenses: totalAvoided > 0 ? {state: EXPOSURE_STATES.AVAILABLE, amount: totalAvoided} : {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'No avoided expenses recorded'},
        operatingLeverage,
        netExposure: recovery.state === EXPOSURE_STATES.AVAILABLE ? recovery.netExposure : {state: EXPOSURE_STATES.UNAVAILABLE, reason: 'Cannot calculate net exposure without insurance recovery'}
      };
    });
  }

  return {
    listInputs,
    addInput,
    addOperatingLeverage,
    addInsuranceContract,
    addRecoveryCost,
    addAvoidedExpense,
    getEntityExposure,
    getOperatingLeverage,
    getInsuranceContracts,
    getRecoveryCosts,
    getAvoidedExpenses,
    estimateEventExposure
  };
}

export {
  SECTORS,
  EXPOSURE_STATES,
  INPUT_TYPES,
  createFinancialExposureRegistry,
  validateExposureInput,
  validateOperatingLeverageInput,
  validateInsuranceContractInput,
  validateRecoveryCostInput,
  validateAvoidedExpenseInput,
  calculateOperatingLeverage,
  calculateRecoveryCostEstimate,
  calculateAvoidedExpenses,
  aggregateExposure
};