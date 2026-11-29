import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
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
} from '../lib/financial-exposure.mjs';

const NOW = Date.parse('2026-11-12T18:00:00Z');
const iso = value => new Date(value).toISOString();

const TEST_EXPOSURE_INPUT = {
  id: 'input-1',
  entityId: 'entity-1',
  sector: SECTORS.MANUFACTURING,
  type: INPUT_TYPES.REVENUE,
  period: {start: '2026-01-01', end: '2026-03-31'},
  value: 1000000,
  unit: 'USD',
  currency: 'USD',
  sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1',
  reportedAt: '2026-04-15T10:00:00Z',
  methodology: 'GAAP revenue recognition',
  adjustments: []
};

const TEST_OPERATING_LEVERAGE = {
  entityId: 'entity-1',
  sector: SECTORS.MANUFACTURING,
  period: {start: '2026-01-01', end: '2026-03-31'},
  revenue: 1000000,
  variableCosts: 600000,
  fixedCosts: 200000,
  ebit: 200000,
  sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.1',
  reportedAt: '2026-04-15T10:00:00Z'
};

const TEST_INSURANCE_CONTRACT = {
  entityId: 'entity-1',
  sector: SECTORS.MANUFACTURING,
  contractId: 'policy-1',
  coverageType: 'PROPERTY',
  limit: 5000000,
  deductible: 100000,
  premium: 50000,
  currency: 'USD',
  period: {start: '2026-01-01', end: '2026-12-31'},
  sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.2',
  reportedAt: '2026-01-15T10:00:00Z',
  exclusions: ['flood', 'earthquake']
};

const TEST_RECOVERY_COST = {
  entityId: 'entity-1',
  sector: SECTORS.MANUFACTURING,
  eventId: 'event-1',
  costCategory: 'equipment_repair',
  estimatedCost: 250000,
  actualCost: 275000,
  currency: 'USD',
  period: {start: '2026-03-01', end: '2026-06-30'},
  sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.3',
  reportedAt: '2026-07-15T10:00:00Z',
  methodology: 'Contractor estimates and actual invoices'
};

const TEST_AVOIDED_EXPENSE = {
  entityId: 'entity-1',
  sector: SECTORS.MANUFACTURING,
  eventId: 'event-1',
  expenseCategory: 'business_interruption',
  avoidedAmount: 150000,
  currency: 'USD',
  period: {start: '2026-03-01', end: '2026-06-30'},
  sourceCitation: 'SEC_FILING:0001234567-26-000001:exhibit-10.4',
  reportedAt: '2026-07-15T10:00:00Z',
  methodology: 'Comparison to baseline operations',
  baseline: 500000
};

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'financial-exposure-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const filename = join(directory, 'exposure.json');
  return {filename, now: () => new Date(NOW)};
}

test('validateExposureInput accepts valid revenue input', () => {
  const result = validateExposureInput(TEST_EXPOSURE_INPUT);
  assert.equal(result.id, 'input-1');
  assert.equal(result.entityId, 'entity-1');
  assert.equal(result.sector, SECTORS.MANUFACTURING);
  assert.equal(result.type, INPUT_TYPES.REVENUE);
  assert.equal(result.value, 1000000);
});

test('validateExposureInput accepts cost input', () => {
  const input = {...TEST_EXPOSURE_INPUT, id: 'input-2', type: INPUT_TYPES.COST, value: 500000};
  const result = validateExposureInput(input);
  assert.equal(result.type, INPUT_TYPES.COST);
});

test('validateExposureInput accepts volume input', () => {
  const input = {...TEST_EXPOSURE_INPUT, id: 'input-3', type: INPUT_TYPES.VOLUME, value: 10000, unit: 'TONS'};
  const result = validateExposureInput(input);
  assert.equal(result.type, INPUT_TYPES.VOLUME);
});

test('validateExposureInput rejects missing id', () => {
  assert.throws(() => validateExposureInput({...TEST_EXPOSURE_INPUT, id: ''}), {message: /valid id/});
});

test('validateExposureInput rejects invalid sector', () => {
  assert.throws(() => validateExposureInput({...TEST_EXPOSURE_INPUT, sector: 'INVALID'}), {message: /valid sector/});
});

test('validateExposureInput rejects invalid type', () => {
  assert.throws(() => validateExposureInput({...TEST_EXPOSURE_INPUT, type: 'INVALID'}), {message: /valid type/});
});

test('validateExposureInput rejects invalid period', () => {
  assert.throws(() => validateExposureInput({...TEST_EXPOSURE_INPUT, period: {start: '2026-03-31', end: '2026-01-01'}}), {message: /valid period/});
});

test('validateExposureInput rejects non-finite value', () => {
  assert.throws(() => validateExposureInput({...TEST_EXPOSURE_INPUT, value: NaN}), {message: /finite number/});
});

test('validateExposureInput rejects missing source citation', () => {
  assert.throws(() => validateExposureInput({...TEST_EXPOSURE_INPUT, sourceCitation: ''}), {message: /source citation/});
});

test('validateExposureInput rejects missing reportedAt', () => {
  assert.throws(() => validateExposureInput({...TEST_EXPOSURE_INPUT, reportedAt: ''}), {message: /reportedAt timestamp/});
});

test('validateOperatingLeverageInput accepts valid input', () => {
  const result = validateOperatingLeverageInput(TEST_OPERATING_LEVERAGE);
  assert.equal(result.entityId, 'entity-1');
  assert.equal(result.revenue, 1000000);
  assert.equal(result.variableCosts, 600000);
  assert.equal(result.fixedCosts, 200000);
  assert.equal(result.ebit, 200000);
});

test('validateOperatingLeverageInput rejects missing revenue', () => {
  assert.throws(() => validateOperatingLeverageInput({...TEST_OPERATING_LEVERAGE, revenue: undefined}), {message: /requires revenue/});
});

test('validateOperatingLeverageInput rejects non-finite values', () => {
  assert.throws(() => validateOperatingLeverageInput({...TEST_OPERATING_LEVERAGE, variableCosts: NaN}), {message: /finite numbers/});
});

test('validateInsuranceContractInput accepts valid input', () => {
  const result = validateInsuranceContractInput(TEST_INSURANCE_CONTRACT);
  assert.equal(result.contractId, 'policy-1');
  assert.equal(result.coverageType, 'PROPERTY');
  assert.equal(result.limit, 5000000);
  assert.equal(result.deductible, 100000);
  assert.equal(result.premium, 50000);
});

test('validateInsuranceContractInput rejects missing limit', () => {
  assert.throws(() => validateInsuranceContractInput({...TEST_INSURANCE_CONTRACT, limit: undefined}), {message: /requires limit/});
});

test('validateInsuranceContractInput rejects non-finite values', () => {
  assert.throws(() => validateInsuranceContractInput({...TEST_INSURANCE_CONTRACT, deductible: NaN}), {message: /finite numbers/});
});

test('validateRecoveryCostInput accepts valid input with estimated cost', () => {
  const result = validateRecoveryCostInput(TEST_RECOVERY_COST);
  assert.equal(result.eventId, 'event-1');
  assert.equal(result.estimatedCost, 250000);
  assert.equal(result.actualCost, 275000);
});

test('validateRecoveryCostInput accepts input with only actual cost', () => {
  const input = {...TEST_RECOVERY_COST, estimatedCost: undefined};
  const result = validateRecoveryCostInput(input);
  assert.equal(result.estimatedCost, undefined);
  assert.equal(result.actualCost, 275000);
});

test('validateRecoveryCostInput rejects missing both costs', () => {
  assert.throws(() => validateRecoveryCostInput({...TEST_RECOVERY_COST, estimatedCost: undefined, actualCost: undefined}), {message: /requires estimatedCost or actualCost/});
});

test('validateAvoidedExpenseInput accepts valid input', () => {
  const result = validateAvoidedExpenseInput(TEST_AVOIDED_EXPENSE);
  assert.equal(result.eventId, 'event-1');
  assert.equal(result.avoidedAmount, 150000);
  assert.equal(result.baseline, 500000);
});

test('validateAvoidedExpenseInput rejects missing avoidedAmount', () => {
  assert.throws(() => validateAvoidedExpenseInput({...TEST_AVOIDED_EXPENSE, avoidedAmount: undefined}), {message: /requires avoidedAmount/});
});

test('validateAvoidedExpenseInput rejects missing baseline', () => {
  assert.throws(() => validateAvoidedExpenseInput({...TEST_AVOIDED_EXPENSE, baseline: undefined}), {message: /requires baseline/});
});

test('calculateOperatingLeverage returns correct DOL', () => {
  const result = calculateOperatingLeverage(1000000, 600000, 200000, 200000);
  assert.equal(result.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(result.degreeOfOperatingLeverage, 2.0);
  assert.equal(result.fixedCostRatio, 0.2);
  assert.equal(result.variableCostRatio, 0.6);
  assert.equal(result.contributionMargin, 400000);
  assert.equal(result.contributionMarginRatio, 0.4);
});

test('calculateOperatingLeverage returns UNAVAILABLE for zero revenue', () => {
  const result = calculateOperatingLeverage(0, 600000, 200000, 200000);
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('Revenue must be positive'));
});

test('calculateOperatingLeverage returns UNAVAILABLE for negative contribution margin', () => {
  const result = calculateOperatingLeverage(1000000, 1200000, 200000, -200000);
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('Contribution margin must be positive'));
});

test('calculateOperatingLeverage returns UNAVAILABLE for zero EBIT', () => {
  const result = calculateOperatingLeverage(1000000, 600000, 200000, 0);
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('EBIT must be non-zero'));
});

test('calculateRecoveryCostEstimate returns recovery for matching coverage', () => {
  const contracts = [TEST_INSURANCE_CONTRACT];
  const result = calculateRecoveryCostEstimate(contracts, 'PROPERTY', 1000000);
  assert.equal(result.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(result.estimatedRecovery, 900000);
  assert.equal(result.netExposure, 100000);
});

test('calculateRecoveryCostEstimate returns UNAVAILABLE for no matching coverage', () => {
  const contracts = [{...TEST_INSURANCE_CONTRACT, coverageType: 'AUTO'}];
  const result = calculateRecoveryCostEstimate(contracts, 'PROPERTY', 1000000);
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('No applicable insurance coverage'));
});

test('calculateRecoveryCostEstimate returns UNAVAILABLE for no contracts', () => {
  const result = calculateRecoveryCostEstimate([], 'PROPERTY', 1000000);
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('No insurance contracts provided'));
});

test('calculateRecoveryCostEstimate returns UNAVAILABLE for missing damage estimate', () => {
  const result = calculateRecoveryCostEstimate([TEST_INSURANCE_CONTRACT], 'PROPERTY', undefined);
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('Damage estimate required'));
});

test('calculateRecoveryCostEstimate handles ALL_RISK coverage', () => {
  const contracts = [{...TEST_INSURANCE_CONTRACT, coverageType: 'ALL_RISK'}];
  const result = calculateRecoveryCostEstimate(contracts, 'FLOOD', 1000000);
  assert.equal(result.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(result.estimatedRecovery, 900000);
});

test('calculateRecoveryCostEstimate caps recovery at limit', () => {
  const contracts = [{...TEST_INSURANCE_CONTRACT, limit: 500000}];
  const result = calculateRecoveryCostEstimate(contracts, 'PROPERTY', 1000000);
  assert.equal(result.estimatedRecovery, 400000);
  assert.equal(result.netExposure, 600000);
});

test('calculateAvoidedExpenses returns avoided amount', () => {
  const result = calculateAvoidedExpenses(500000, 350000, {start: '2026-03-01', end: '2026-06-30'}, 'Comparison to baseline');
  assert.equal(result.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(result.avoidedAmount, 150000);
});

test('calculateAvoidedExpenses returns zero when no avoided expenses', () => {
  const result = calculateAvoidedExpenses(500000, 500000, {start: '2026-03-01', end: '2026-06-30'}, 'Comparison to baseline');
  assert.equal(result.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(result.avoidedAmount, 0);
  assert.ok(result.note.includes('No avoided expenses'));
});

test('calculateAvoidedExpenses returns UNAVAILABLE for missing baseline', () => {
  const result = calculateAvoidedExpenses(undefined, 350000, {start: '2026-03-01', end: '2026-06-30'}, 'Comparison to baseline');
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('Baseline expenses required'));
});

test('calculateAvoidedExpenses returns UNAVAILABLE for missing actual', () => {
  const result = calculateAvoidedExpenses(500000, undefined, {start: '2026-03-01', end: '2026-06-30'}, 'Comparison to baseline');
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('Actual expenses required'));
});

test('aggregateExposure aggregates inputs by type', () => {
  const inputs = [
    {...TEST_EXPOSURE_INPUT, id: 'input-1', type: INPUT_TYPES.REVENUE, value: 1000000, period: {start: '2026-01-01', end: '2026-03-31'}},
    {...TEST_EXPOSURE_INPUT, id: 'input-2', type: INPUT_TYPES.COST, value: 500000, period: {start: '2026-01-01', end: '2026-03-31'}},
    {...TEST_EXPOSURE_INPUT, id: 'input-3', type: INPUT_TYPES.VOLUME, value: 10000, period: {start: '2026-01-01', end: '2026-03-31'}}
  ];
  const result = aggregateExposure(inputs, 'entity-1', SECTORS.MANUFACTURING, '2026-06-30');
  assert.equal(result.state, EXPOSURE_STATES.AVAILABLE);
  assert.ok(result.aggregated.REVENUE);
  assert.ok(result.aggregated.COST);
  assert.ok(result.aggregated.VOLUME);
  assert.equal(result.aggregated.REVENUE.value, 1000000);
});

test('aggregateExposure returns PARTIAL when required types missing', () => {
  const inputs = [
    {...TEST_EXPOSURE_INPUT, id: 'input-1', type: INPUT_TYPES.REVENUE, value: 1000000, period: {start: '2026-01-01', end: '2026-03-31'}}
  ];
  const result = aggregateExposure(inputs, 'entity-1', SECTORS.MANUFACTURING, '2026-06-30');
  assert.equal(result.state, EXPOSURE_STATES.PARTIAL);
  assert.equal(result.aggregated.COST.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.equal(result.aggregated.VOLUME.state, EXPOSURE_STATES.UNAVAILABLE);
});

test('aggregateExposure returns UNAVAILABLE when no inputs', () => {
  const result = aggregateExposure([], 'entity-1', SECTORS.MANUFACTURING, '2026-06-30');
  assert.equal(result.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.ok(result.reason.includes('No exposure inputs'));
});

test('createFinancialExposureRegistry records and retrieves inputs', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  const added = await registry.addInput(TEST_EXPOSURE_INPUT);
  assert.equal(added.status, 'RECORDED');
  const listed = await registry.listInputs({entityId: 'entity-1'});
  assert.equal(listed.total, 1);
  assert.equal(listed.inputs[0].id, 'input-1');
});

test('createFinancialExposureRegistry records operating leverage', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  const added = await registry.addOperatingLeverage(TEST_OPERATING_LEVERAGE);
  assert.equal(added.status, 'RECORDED');
  const leverage = await registry.getOperatingLeverage('entity-1', SECTORS.MANUFACTURING, '2026-06-30');
  assert.equal(leverage.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(leverage.degreeOfOperatingLeverage, 2.0);
});

test('createFinancialExposureRegistry records insurance contract', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  const added = await registry.addInsuranceContract(TEST_INSURANCE_CONTRACT);
  assert.equal(added.status, 'RECORDED');
  const contracts = await registry.getInsuranceContracts('entity-1', SECTORS.MANUFACTURING, '2026-06-30');
  assert.equal(contracts.length, 1);
  assert.equal(contracts[0].contractId, 'policy-1');
});

test('createFinancialExposureRegistry records recovery cost', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  const added = await registry.addRecoveryCost(TEST_RECOVERY_COST);
  assert.equal(added.status, 'RECORDED');
  const costs = await registry.getRecoveryCosts('entity-1', SECTORS.MANUFACTURING, 'event-1');
  assert.equal(costs.length, 1);
  assert.equal(costs[0].costCategory, 'equipment_repair');
});

test('createFinancialExposureRegistry records avoided expense', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  const added = await registry.addAvoidedExpense(TEST_AVOIDED_EXPENSE);
  assert.equal(added.status, 'RECORDED');
  const expenses = await registry.getAvoidedExpenses('entity-1', SECTORS.MANUFACTURING, 'event-1');
  assert.equal(expenses.length, 1);
  assert.equal(expenses[0].expenseCategory, 'business_interruption');
});

test('createFinancialExposureRegistry getEntityExposure aggregates exposure', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  await registry.addInput(TEST_EXPOSURE_INPUT);
  await registry.addInput({...TEST_EXPOSURE_INPUT, id: 'input-2', type: INPUT_TYPES.COST, value: 500000});
  await registry.addInput({...TEST_EXPOSURE_INPUT, id: 'input-3', type: INPUT_TYPES.VOLUME, value: 10000});
  const exposure = await registry.getEntityExposure('entity-1', SECTORS.MANUFACTURING, '2026-06-30');
  assert.equal(exposure.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(exposure.inputs.length, 3);
});

test('createFinancialExposureRegistry estimateEventExposure calculates net exposure', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  await registry.addOperatingLeverage(TEST_OPERATING_LEVERAGE);
  await registry.addInsuranceContract(TEST_INSURANCE_CONTRACT);
  await registry.addAvoidedExpense(TEST_AVOIDED_EXPENSE);
  const estimate = await registry.estimateEventExposure('entity-1', SECTORS.MANUFACTURING, 'event-1', 'PROPERTY', 1000000, '2026-06-30');
  assert.equal(estimate.entityId, 'entity-1');
  assert.equal(estimate.eventId, 'event-1');
  assert.equal(estimate.insuranceRecovery.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(estimate.insuranceRecovery.estimatedRecovery, 900000);
  assert.equal(estimate.avoidedExpenses.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(estimate.avoidedExpenses.amount, 150000);
  assert.equal(estimate.operatingLeverage.state, EXPOSURE_STATES.AVAILABLE);
  assert.equal(estimate.netExposure.netExposure, 100000);
});

test('createFinancialExposureRegistry estimateEventExposure returns UNAVAILABLE for missing insurance', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 10});
  await registry.addOperatingLeverage(TEST_OPERATING_LEVERAGE);
  const estimate = await registry.estimateEventExposure('entity-1', SECTORS.MANUFACTURING, 'event-1', 'PROPERTY', 1000000, '2026-06-30');
  assert.equal(estimate.insuranceRecovery.state, EXPOSURE_STATES.UNAVAILABLE);
  assert.equal(estimate.netExposure.state, EXPOSURE_STATES.UNAVAILABLE);
});

test('createFinancialExposureRegistry enforces capacity', async t => {
  const {filename, now} = await setup(t);
  const registry = createFinancialExposureRegistry({filename, now, maxInputs: 2});
  await registry.addInput(TEST_EXPOSURE_INPUT);
  await registry.addInput({...TEST_EXPOSURE_INPUT, id: 'input-2'});
  await assert.rejects(registry.addInput({...TEST_EXPOSURE_INPUT, id: 'input-3'}), {message: /capacity reached/});
});

test('SECTORS constants are correct', () => {
  assert.equal(SECTORS.AGRICULTURE, 'AGRICULTURE');
  assert.equal(SECTORS.ENERGY, 'ENERGY');
  assert.equal(SECTORS.AVIATION, 'AVIATION');
  assert.equal(SECTORS.SHIPPING, 'SHIPPING');
  assert.equal(SECTORS.MANUFACTURING, 'MANUFACTURING');
  assert.equal(SECTORS.MINING, 'MINING');
  assert.equal(SECTORS.UTILITIES, 'UTILITIES');
  assert.equal(SECTORS.REAL_ESTATE, 'REAL_ESTATE');
  assert.equal(SECTORS.INSURANCE, 'INSURANCE');
  assert.equal(SECTORS.RETAIL, 'RETAIL');
  assert.equal(SECTORS.TECHNOLOGY, 'TECHNOLOGY');
  assert.equal(SECTORS.HEALTHCARE, 'HEALTHCARE');
  assert.equal(SECTORS.FINANCIAL_SERVICES, 'FINANCIAL_SERVICES');
  assert.equal(SECTORS.TRANSPORTATION, 'TRANSPORTATION');
  assert.equal(SECTORS.CONSTRUCTION, 'CONSTRUCTION');
});

test('EXPOSURE_STATES constants are correct', () => {
  assert.equal(EXPOSURE_STATES.AVAILABLE, 'AVAILABLE');
  assert.equal(EXPOSURE_STATES.UNAVAILABLE, 'UNAVAILABLE');
  assert.equal(EXPOSURE_STATES.PARTIAL, 'PARTIAL');
});

test('INPUT_TYPES constants are correct', () => {
  assert.equal(INPUT_TYPES.REVENUE, 'REVENUE');
  assert.equal(INPUT_TYPES.VOLUME, 'VOLUME');
  assert.equal(INPUT_TYPES.COST, 'COST');
  assert.equal(INPUT_TYPES.INSURANCE_CONTRACT, 'INSURANCE_CONTRACT');
  assert.equal(INPUT_TYPES.OPERATING_LEVERAGE, 'OPERATING_LEVERAGE');
  assert.equal(INPUT_TYPES.RECOVERY_COST, 'RECOVERY_COST');
  assert.equal(INPUT_TYPES.AVOIDED_EXPENSE, 'AVOIDED_EXPENSE');
});