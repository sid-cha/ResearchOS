import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  MINERAL_COMMODITIES,
  EXPORT_CONTROL_TYPES,
  PERMIT_TYPES,
  HS_CODE_MAP,
  DOWNSTREAM_SECTORS,
  MINERAL_TO_DOWNSTREAM,
  COUNTRY_CODES,
  createMineralSupplyLedger,
  validateMineralCommodity,
  validateCountryCode,
  validateExportControlType,
  validatePermitType,
  validateHsCode,
  validateDownstreamSector,
  validateMinePermit,
  validateExportControl,
  validateUsgsStatistic,
  validateTradeFlow,
  validateDownstreamEffect
} from '../lib/mineral-supply.mjs';

const now = () => new Date('2026-11-13T12:00:00Z');
const temp = async t => {
  const d = await mkdtemp(join(tmpdir(), 'tradescope-mineral-'));
  t.after(() => rm(d, {recursive: true, force: true}));
  return join(d, 'mineral-supply.json');
};

test('MINERAL_COMMODITIES contains expected critical minerals', () => {
  assert.ok(MINERAL_COMMODITIES.includes('nickel'));
  assert.ok(MINERAL_COMMODITIES.includes('cobalt'));
  assert.ok(MINERAL_COMMODITIES.includes('copper'));
  assert.ok(MINERAL_COMMODITIES.includes('lithium'));
  assert.ok(MINERAL_COMMODITIES.includes('graphite'));
  assert.ok(MINERAL_COMMODITIES.includes('rare_earths'));
  assert.equal(MINERAL_COMMODITIES.length, 17);
});

test('EXPORT_CONTROL_TYPES covers major control mechanisms', () => {
  assert.equal(EXPORT_CONTROL_TYPES.EXPORT_BAN, 'EXPORT_BAN');
  assert.equal(EXPORT_CONTROL_TYPES.EXPORT_QUOTA, 'EXPORT_QUOTA');
  assert.equal(EXPORT_CONTROL_TYPES.EXPORT_LICENSE, 'EXPORT_LICENSE');
  assert.equal(EXPORT_CONTROL_TYPES.EXPORT_TAX, 'EXPORT_TAX');
  assert.equal(EXPORT_CONTROL_TYPES.DOMESTIC_PROCESSING_REQUIREMENT, 'DOMESTIC_PROCESSING_REQUIREMENT');
});

test('PERMIT_TYPES covers mining lifecycle', () => {
  assert.equal(PERMIT_TYPES.EXPLORATION, 'EXPLORATION');
  assert.equal(PERMIT_TYPES.MINING, 'MINING');
  assert.equal(PERMIT_TYPES.PROCESSING, 'PROCESSING');
  assert.equal(PERMIT_TYPES.EXPORT, 'EXPORT');
});

test('HS_CODE_MAP provides codes for key minerals', () => {
  assert.ok(HS_CODE_MAP.nickel.includes('7501'));
  assert.ok(HS_CODE_MAP.cobalt.includes('8105'));
  assert.ok(HS_CODE_MAP.copper.includes('7403'));
  assert.ok(HS_CODE_MAP.lithium.includes('2825'));
  assert.ok(HS_CODE_MAP.graphite.includes('2504'));
});

test('DOWNSTREAM_SECTORS covers major manufacturing sectors', () => {
  assert.equal(DOWNSTREAM_SECTORS.BATTERIES, 'BATTERIES');
  assert.equal(DOWNSTREAM_SECTORS.ELECTRONICS, 'ELECTRONICS');
  assert.equal(DOWNSTREAM_SECTORS.STEEL, 'STEEL');
  assert.equal(DOWNSTREAM_SECTORS.AUTOMOTIVE, 'AUTOMOTIVE');
});

test('MINERAL_TO_DOWNSTREAM maps minerals to downstream sectors', () => {
  assert.ok(MINERAL_TO_DOWNSTREAM.nickel.includes('BATTERIES'));
  assert.ok(MINERAL_TO_DOWNSTREAM.nickel.includes('STEEL'));
  assert.ok(MINERAL_TO_DOWNSTREAM.cobalt.includes('BATTERIES'));
  assert.ok(MINERAL_TO_DOWNSTREAM.copper.includes('ELECTRONICS'));
  assert.ok(MINERAL_TO_DOWNSTREAM.lithium.includes('BATTERIES'));
});

test('COUNTRY_CODES includes major mineral producers', () => {
  assert.equal(COUNTRY_CODES.ID, 'Indonesia');
  assert.equal(COUNTRY_CODES.CL, 'Chile');
  assert.equal(COUNTRY_CODES.CD, 'DRC');
  assert.equal(COUNTRY_CODES.CN, 'China');
  assert.equal(COUNTRY_CODES.AU, 'Australia');
});

test('validateMineralCommodity accepts valid commodities and rejects invalid', () => {
  assert.equal(validateMineralCommodity('nickel'), 'nickel');
  assert.equal(validateMineralCommodity('copper'), 'copper');
  assert.throws(() => validateMineralCommodity('uranium'), /Unsupported mineral commodity/);
  assert.throws(() => validateMineralCommodity(''), /Unsupported mineral commodity/);
});

test('validateCountryCode accepts valid codes and rejects invalid', () => {
  assert.equal(validateCountryCode('ID'), 'ID');
  assert.equal(validateCountryCode('CL'), 'CL');
  assert.throws(() => validateCountryCode('XX'), /Unsupported country code/);
  assert.throws(() => validateCountryCode(''), /Unsupported country code/);
});

test('validateExportControlType accepts valid types and rejects invalid', () => {
  assert.equal(validateExportControlType('EXPORT_BAN'), 'EXPORT_BAN');
  assert.equal(validateExportControlType('EXPORT_QUOTA'), 'EXPORT_QUOTA');
  assert.throws(() => validateExportControlType('INVALID'), /Invalid export control type/);
});

test('validatePermitType accepts valid types and rejects invalid', () => {
  assert.equal(validatePermitType('MINING'), 'MINING');
  assert.equal(validatePermitType('EXPLORATION'), 'EXPLORATION');
  assert.throws(() => validatePermitType('INVALID'), /Invalid permit type/);
});

test('validateHsCode accepts valid codes and rejects invalid', () => {
  assert.equal(validateHsCode('7501'), '7501');
  assert.equal(validateHsCode('740310'), '740310');
  assert.throws(() => validateHsCode('abc'), /Invalid HS code format/);
  assert.throws(() => validateHsCode('123'), /Invalid HS code format/);
});

test('validateDownstreamSector accepts valid sectors and rejects invalid', () => {
  assert.equal(validateDownstreamSector('BATTERIES'), 'BATTERIES');
  assert.equal(validateDownstreamSector('ELECTRONICS'), 'ELECTRONICS');
  assert.throws(() => validateDownstreamSector('INVALID'), /Invalid downstream sector/);
});

test('validateMinePermit validates complete permit structure', () => {
  const permit = {
    id: 'permit-001',
    commodity: 'nickel',
    country: 'ID',
    type: 'MINING',
    status: 'ACTIVE',
    issuedDate: '2024-01-15',
    expiryDate: '2034-01-15',
    capacityTonnes: 50000,
    operator: 'PT Nickel Indonesia',
    sourceUrl: 'https://example.gov/permit-001',
    sourceCitation: 'Ministry of Energy and Mineral Resources Decree 2024-001'
  };
  const validated = validateMinePermit(permit);
  assert.equal(validated.id, 'permit-001');
  assert.equal(validated.commodity, 'nickel');
  assert.equal(validated.country, 'ID');
  assert.equal(validated.type, 'MINING');
  assert.equal(validated.status, 'ACTIVE');
  assert.equal(validated.issuedDate, '2024-01-15');
  assert.equal(validated.expiryDate, '2034-01-15');
  assert.equal(validated.capacityTonnes, 50000);
  assert.equal(validated.operator, 'PT Nickel Indonesia');
});

test('validateMinePermit rejects invalid permits', () => {
  assert.throws(() => validateMinePermit({}), /Mine permit must be an object/);
  assert.throws(() => validateMinePermit({id: 'p1', commodity: 'uranium', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15'}), /Unsupported mineral commodity/);
  assert.throws(() => validateMinePermit({id: 'p1', commodity: 'nickel', country: 'XX', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15'}), /Unsupported country code/);
  assert.throws(() => validateMinePermit({id: 'p1', commodity: 'nickel', country: 'ID', type: 'INVALID', status: 'ACTIVE', issuedDate: '2024-01-15'}), /Invalid permit type/);
  assert.throws(() => validateMinePermit({id: 'p1', commodity: 'nickel', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15', expiryDate: '2023-01-15'}), /expiryDate must be on or after issuedDate/);
  assert.throws(() => validateMinePermit({commodity: 'nickel', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15'}), /Mine permit requires id/);
});

test('validateExportControl validates complete control structure', () => {
  const control = {
    id: 'control-001',
    commodity: 'nickel',
    country: 'ID',
    type: 'EXPORT_BAN',
    effectiveDate: '2024-01-01',
    expiryDate: '2025-12-31',
    description: 'Ban on raw nickel ore exports to promote domestic processing',
    sourceUrl: 'https://example.gov/regulation-001',
    sourceCitation: 'Ministry of Trade Regulation 2024-001'
  };
  const validated = validateExportControl(control);
  assert.equal(validated.id, 'control-001');
  assert.equal(validated.commodity, 'nickel');
  assert.equal(validated.country, 'ID');
  assert.equal(validated.type, 'EXPORT_BAN');
  assert.equal(validated.effectiveDate, '2024-01-01');
  assert.equal(validated.expiryDate, '2025-12-31');
});

test('validateExportControl handles quota and tax types', () => {
  const quota = {
    id: 'control-002',
    commodity: 'cobalt',
    country: 'CD',
    type: 'EXPORT_QUOTA',
    effectiveDate: '2024-01-01',
    quotaTonnes: 10000,
    description: 'Annual cobalt export quota'
  };
  const validated = validateExportControl(quota);
  assert.equal(validated.quotaTonnes, 10000);
  assert.equal(validated.taxRate, null);

  const tax = {
    id: 'control-003',
    commodity: 'copper',
    country: 'CL',
    type: 'EXPORT_TAX',
    effectiveDate: '2024-01-01',
    taxRate: 5.5,
    description: 'Copper export tax'
  };
  const validatedTax = validateExportControl(tax);
  assert.equal(validatedTax.taxRate, 5.5);
  assert.equal(validatedTax.quotaTonnes, null);
});

test('validateUsgsStatistic validates statistic structure', () => {
  const stat = {
    commodity: 'nickel',
    country: 'ID',
    attribute: 'Mine production',
    period: '2024-12-31',
    value: 1800000,
    unit: 'metric tonnes',
    sourceUrl: 'https://pubs.usgs.gov/mcs2025/mcs2025-nickel.pdf',
    sourceCitation: 'USGS Mineral Commodity Summaries 2025',
    publicationYear: 2025
  };
  const validated = validateUsgsStatistic(stat);
  assert.equal(validated.commodity, 'nickel');
  assert.equal(validated.country, 'ID');
  assert.equal(validated.attribute, 'Mine production');
  assert.equal(validated.period, '2024-12-31');
  assert.equal(validated.value, 1800000);
  assert.equal(validated.unit, 'metric tonnes');
  assert.equal(validated.publicationYear, 2025);
});

test('validateUsgsStatistic rejects invalid statistics', () => {
  assert.throws(() => validateUsgsStatistic({}), /USGS statistic must be an object/);
  assert.throws(() => validateUsgsStatistic({commodity: 'nickel', attribute: 'Production', period: '2024-12-31', value: NaN, unit: 't'}), /USGS statistic requires numeric value/);
  assert.throws(() => validateUsgsStatistic({commodity: 'nickel', attribute: 'Production', period: '2024-12-31', value: -100, unit: 't'}), /USGS statistic requires numeric value/);
});

test('validateTradeFlow validates trade flow structure', () => {
  const flow = {
    hsCode: '7501',
    commodity: 'nickel',
    reporter: 'ID',
    partner: 'CN',
    flowDirection: 'X',
    period: '2024-12-31',
    valueUsd: 5000000000,
    quantityTonnes: 100000,
    sourceUrl: 'https://comtrade.un.org/data',
    sourceCitation: 'UN Comtrade'
  };
  const validated = validateTradeFlow(flow);
  assert.equal(validated.hsCode, '7501');
  assert.equal(validated.commodity, 'nickel');
  assert.equal(validated.reporter, 'ID');
  assert.equal(validated.partner, 'CN');
  assert.equal(validated.flowDirection, 'X');
  assert.equal(validated.period, '2024-12-31');
  assert.equal(validated.valueUsd, 5000000000);
  assert.equal(validated.quantityTonnes, 100000);
});

test('validateTradeFlow rejects invalid flow direction', () => {
  assert.throws(() => validateTradeFlow({
    hsCode: '7501', commodity: 'nickel', reporter: 'ID', partner: 'CN',
    flowDirection: 'Z', period: '2024-12-31'
  }), /Trade flow direction must be M \(import\) or X \(export\)/);
});

test('validateDownstreamEffect validates effect structure', () => {
  const effect = {
    commodity: 'nickel',
    sector: 'BATTERIES',
    effectType: 'SUPPLY_CONSTRAINT',
    severity: 0.7,
    description: 'Indonesian export ban reduces nickel sulfate availability for battery cathodes',
    asOf: '2024-06-15',
    sourceCitation: 'Industry analyst report 2024'
  };
  const validated = validateDownstreamEffect(effect);
  assert.equal(validated.commodity, 'nickel');
  assert.equal(validated.sector, 'BATTERIES');
  assert.equal(validated.effectType, 'SUPPLY_CONSTRAINT');
  assert.equal(validated.severity, 0.7);
  assert.equal(validated.asOf, '2024-06-15');
});

test('validateDownstreamEffect rejects invalid effect types', () => {
  assert.throws(() => validateDownstreamEffect({
    commodity: 'nickel', sector: 'BATTERIES', effectType: 'INVALID', severity: 0.5, asOf: '2024-06-15'
  }), /Invalid effect type/);
  assert.throws(() => validateDownstreamEffect({
    commodity: 'nickel', sector: 'BATTERIES', effectType: 'SUPPLY_CONSTRAINT', severity: 1.5, asOf: '2024-06-15'
  }), /Downstream effect requires severity \(0-1\)/);
});

test('createMineralSupplyLedger persists permits and export controls', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  const permitResult = await ledger.addPermit({
    id: 'permit-001',
    commodity: 'nickel',
    country: 'ID',
    type: 'MINING',
    status: 'ACTIVE',
    issuedDate: '2024-01-15',
    expiryDate: '2034-01-15',
    capacityTonnes: 50000,
    operator: 'PT Nickel Indonesia',
    sourceCitation: 'Ministry Decree 2024-001'
  });
  assert.equal(permitResult.status, 'RECORDED');
  assert.equal(permitResult.id, 'permit-001');

  const controlResult = await ledger.addExportControl({
    id: 'control-001',
    commodity: 'nickel',
    country: 'ID',
    type: 'EXPORT_BAN',
    effectiveDate: '2024-01-01',
    description: 'Raw nickel ore export ban',
    sourceCitation: 'Ministry Regulation 2024-001'
  });
  assert.equal(controlResult.status, 'RECORDED');
  assert.equal(controlResult.id, 'control-001');
});

test('createMineralSupplyLedger prevents duplicate permits and controls', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addPermit({
    id: 'permit-001', commodity: 'nickel', country: 'ID', type: 'MINING',
    status: 'ACTIVE', issuedDate: '2024-01-15'
  });
  const duplicate = await ledger.addPermit({
    id: 'permit-001', commodity: 'nickel', country: 'ID', type: 'MINING',
    status: 'ACTIVE', issuedDate: '2024-01-15'
  });
  assert.equal(duplicate.status, 'ALREADY_EXISTS');
});

test('createMineralSupplyLedger queries permits with filters', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addPermit({id: 'p1', commodity: 'nickel', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15'});
  await ledger.addPermit({id: 'p2', commodity: 'cobalt', country: 'CD', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15'});
  await ledger.addPermit({id: 'p3', commodity: 'nickel', country: 'ID', type: 'EXPLORATION', status: 'PENDING', issuedDate: '2024-06-01'});

  const nickelPermits = await ledger.getPermits({commodity: 'nickel'});
  assert.equal(nickelPermits.total, 2);
  assert.ok(nickelPermits.permits.every(p => p.commodity === 'nickel'));

  const activePermits = await ledger.getPermits({status: 'ACTIVE'});
  assert.equal(activePermits.total, 2);

  const miningPermits = await ledger.getPermits({type: 'MINING'});
  assert.equal(miningPermits.total, 2);
});

test('createMineralSupplyLedger queries export controls with activeAsOf filter', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addExportControl({id: 'c1', commodity: 'nickel', country: 'ID', type: 'EXPORT_BAN', effectiveDate: '2024-01-01', expiryDate: '2024-12-31'});
  await ledger.addExportControl({id: 'c2', commodity: 'nickel', country: 'ID', type: 'EXPORT_QUOTA', effectiveDate: '2025-01-01', expiryDate: '2025-12-31'});
  await ledger.addExportControl({id: 'c3', commodity: 'cobalt', country: 'CD', type: 'EXPORT_TAX', effectiveDate: '2024-01-01'});

  const active2024 = await ledger.getExportControls({activeAsOf: '2024-06-15'});
  assert.equal(active2024.total, 2);
  assert.ok(active2024.controls.every(c => c.effectiveDate <= '2024-06-15' && (!c.expiryDate || c.expiryDate >= '2024-06-15')));

  const active2025 = await ledger.getExportControls({activeAsOf: '2025-06-15'});
  assert.equal(active2025.total, 2);
});

test('createMineralSupplyLedger manages USGS statistics', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addUsgsStatistic({
    commodity: 'nickel', country: 'ID', attribute: 'Mine production',
    period: '2023-12-31', value: 1600000, unit: 'metric tonnes',
    sourceCitation: 'USGS MCS 2024', publicationYear: 2024
  });
  await ledger.addUsgsStatistic({
    commodity: 'nickel', country: 'ID', attribute: 'Mine production',
    period: '2024-12-31', value: 1800000, unit: 'metric tonnes',
    sourceCitation: 'USGS MCS 2025', publicationYear: 2025
  });
  await ledger.addUsgsStatistic({
    commodity: 'cobalt', country: 'CD', attribute: 'Mine production',
    period: '2024-12-31', value: 170000, unit: 'metric tonnes',
    sourceCitation: 'USGS MCS 2025', publicationYear: 2025
  });

  const nickelStats = await ledger.getUsgsStatistics({commodity: 'nickel'});
  assert.equal(nickelStats.total, 2);

  const recentStats = await ledger.getUsgsStatistics({commodity: 'nickel', periodFrom: '2024-01-01'});
  assert.equal(recentStats.total, 1);
  assert.equal(recentStats.statistics[0].value, 1800000);
});

test('createMineralSupplyLedger manages trade flows', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addTradeFlow({hsCode: '7501', commodity: 'nickel', reporter: 'ID', partner: 'CN', flowDirection: 'X', period: '2024-12-31', valueUsd: 5000000000, quantityTonnes: 100000});
  await ledger.addTradeFlow({hsCode: '7501', commodity: 'nickel', reporter: 'ID', partner: 'KR', flowDirection: 'X', period: '2024-12-31', valueUsd: 2000000000, quantityTonnes: 40000});
  await ledger.addTradeFlow({hsCode: '7501', commodity: 'nickel', reporter: 'CN', partner: 'ID', flowDirection: 'M', period: '2024-12-31', valueUsd: 5000000000, quantityTonnes: 100000});

  const exports = await ledger.getTradeFlows({commodity: 'nickel', flowDirection: 'X'});
  assert.equal(exports.total, 2);

  const idExports = await ledger.getTradeFlows({commodity: 'nickel', reporter: 'ID', flowDirection: 'X'});
  assert.equal(idExports.total, 2);
});

test('createMineralSupplyLedger manages downstream effects', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addDownstreamEffect({commodity: 'nickel', sector: 'BATTERIES', effectType: 'SUPPLY_CONSTRAINT', severity: 0.7, description: 'Nickel sulfate shortage', asOf: '2024-06-15'});
  await ledger.addDownstreamEffect({commodity: 'nickel', sector: 'STEEL', effectType: 'PRICE_INCREASE', severity: 0.4, description: 'Stainless steel cost increase', asOf: '2024-06-15'});
  await ledger.addDownstreamEffect({commodity: 'cobalt', sector: 'BATTERIES', effectType: 'SUBSTITUTION', severity: 0.5, description: 'LFP adoption accelerating', asOf: '2024-06-15'});

  const nickelEffects = await ledger.getDownstreamEffects({commodity: 'nickel'});
  assert.equal(nickelEffects.total, 2);

  const batteryEffects = await ledger.getDownstreamEffects({sector: 'BATTERIES'});
  assert.equal(batteryEffects.total, 2);
});

test('getHsCodesForCommodity returns correct HS codes', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  const nickelCodes = await ledger.getHsCodesForCommodity('nickel');
  assert.ok(nickelCodes.includes('7501'));
  assert.ok(nickelCodes.includes('7502'));

  const copperCodes = await ledger.getHsCodesForCommodity('copper');
  assert.ok(copperCodes.includes('7403'));
  assert.ok(copperCodes.length > 5);
});

test('getDownstreamSectorsForCommodity returns correct sectors', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  const nickelSectors = await ledger.getDownstreamSectorsForCommodity('nickel');
  assert.ok(nickelSectors.includes('BATTERIES'));
  assert.ok(nickelSectors.includes('STEEL'));
  assert.ok(nickelSectors.includes('AEROSPACE'));

  const lithiumSectors = await ledger.getDownstreamSectorsForCommodity('lithium');
  assert.ok(lithiumSectors.includes('BATTERIES'));
  assert.ok(lithiumSectors.includes('ENERGY_STORAGE'));
});

test('getActiveExportControlsAsOf returns active controls', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addExportControl({id: 'c1', commodity: 'nickel', country: 'ID', type: 'EXPORT_BAN', effectiveDate: '2024-01-01', expiryDate: '2024-12-31'});
  await ledger.addExportControl({id: 'c2', commodity: 'nickel', country: 'ID', type: 'EXPORT_QUOTA', effectiveDate: '2025-01-01'});

  const active2024 = await ledger.getActiveExportControlsAsOf('2024-06-15');
  assert.equal(active2024.length, 1);
  assert.equal(active2024[0].id, 'c1');

  const active2025 = await ledger.getActiveExportControlsAsOf('2025-06-15');
  assert.equal(active2025.length, 1);
  assert.equal(active2025[0].id, 'c2');
});

test('getPermitUtilization calculates active capacity', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addPermit({id: 'p1', commodity: 'nickel', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15', capacityTonnes: 50000});
  await ledger.addPermit({id: 'p2', commodity: 'nickel', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-06-01', capacityTonnes: 30000});
  await ledger.addPermit({id: 'p3', commodity: 'nickel', country: 'ID', type: 'MINING', status: 'EXPIRED', issuedDate: '2023-01-01', expiryDate: '2023-12-31', capacityTonnes: 20000});
  await ledger.addPermit({id: 'p4', commodity: 'cobalt', country: 'CD', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15', capacityTonnes: 10000});

  const utilization = await ledger.getPermitUtilization('nickel', 'ID', '2024-12-31');
  assert.equal(utilization.activePermits, 2);
  assert.equal(utilization.totalCapacityTonnes, 80000);
  assert.equal(utilization.permits.length, 2);
});

test('getTradeBalance calculates trade balance correctly', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addTradeFlow({hsCode: '7501', commodity: 'nickel', reporter: 'ID', partner: 'CN', flowDirection: 'X', period: '2024-12-31', valueUsd: 5000000000, quantityTonnes: 100000});
  await ledger.addTradeFlow({hsCode: '7501', commodity: 'nickel', reporter: 'ID', partner: 'KR', flowDirection: 'X', period: '2024-12-31', valueUsd: 2000000000, quantityTonnes: 40000});
  await ledger.addTradeFlow({hsCode: '7501', commodity: 'nickel', reporter: 'ID', partner: 'US', flowDirection: 'M', period: '2024-12-31', valueUsd: 1000000000, quantityTonnes: 20000});

  const balance = await ledger.getTradeBalance('nickel', 'ID', '2024-01-01', '2024-12-31');
  assert.equal(balance.exportsUsd, 7000000000);
  assert.equal(balance.importsUsd, 1000000000);
  assert.equal(balance.tradeBalanceUsd, 6000000000);
  assert.equal(balance.exportsTonnes, 140000);
  assert.equal(balance.importsTonnes, 20000);
  assert.equal(balance.tradeBalanceTonnes, 120000);
});

test('getSupplyRiskIndicators computes risk scores', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addExportControl({id: 'c1', commodity: 'nickel', country: 'ID', type: 'EXPORT_BAN', effectiveDate: '2024-01-01', expiryDate: '2024-12-31'});
  await ledger.addExportControl({id: 'c2', commodity: 'nickel', country: 'ID', type: 'DOMESTIC_PROCESSING_REQUIREMENT', effectiveDate: '2024-01-01'});
  await ledger.addUsgsStatistic({commodity: 'nickel', country: 'ID', attribute: 'Mine production', period: '2023-12-31', value: 1800000, unit: 'metric tonnes', sourceCitation: 'USGS MCS 2024', publicationYear: 2024});
  await ledger.addDownstreamEffect({commodity: 'nickel', sector: 'BATTERIES', effectType: 'SUPPLY_CONSTRAINT', severity: 0.7, description: 'Shortage', asOf: '2024-06-15'});
  await ledger.addDownstreamEffect({commodity: 'nickel', sector: 'STEEL', effectType: 'PRICE_INCREASE', severity: 0.4, description: 'Cost increase', asOf: '2024-06-15'});

  const risk = await ledger.getSupplyRiskIndicators('nickel', '2024-06-15');
  assert.equal(risk.commodity, 'nickel');
  assert.equal(risk.activeExportControls, 2);
  assert.ok(risk.controlTypes.includes('EXPORT_BAN'));
  assert.ok(risk.controlTypes.includes('DOMESTIC_PROCESSING_REQUIREMENT'));
  assert.ok(risk.exportControlRiskScore > 0);
  assert.equal(risk.recentUsgsStatisticsCount, 1);
  assert.equal(risk.downstreamEffectsCount, 2);
  assert.ok(risk.avgDownstreamSeverity > 0);
  assert.ok(risk.overallSupplyRisk >= 0 && risk.overallSupplyRisk <= 1);
  assert.ok(risk.limitations.length > 0);
});

test('getLedgerStats returns correct counts', async t => {
  const file = await temp(t);
  const ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addPermit({id: 'p1', commodity: 'nickel', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15'});
  await ledger.addExportControl({id: 'c1', commodity: 'nickel', country: 'ID', type: 'EXPORT_BAN', effectiveDate: '2024-01-01'});
  await ledger.addUsgsStatistic({commodity: 'nickel', country: 'ID', attribute: 'Production', period: '2024-12-31', value: 100, unit: 't', sourceCitation: 'USGS'});
  await ledger.addTradeFlow({hsCode: '7501', commodity: 'nickel', reporter: 'ID', partner: 'CN', flowDirection: 'X', period: '2024-12-31', valueUsd: 1000, quantityTonnes: 10});
  await ledger.addDownstreamEffect({commodity: 'nickel', sector: 'BATTERIES', effectType: 'SUPPLY_CONSTRAINT', severity: 0.5, description: 'Test', asOf: '2024-06-15'});

  const stats = await ledger.getLedgerStats();
  assert.equal(stats.permits, 1);
  assert.equal(stats.exportControls, 1);
  assert.equal(stats.usgsStatistics, 1);
  assert.equal(stats.tradeFlows, 1);
  assert.equal(stats.downstreamEffects, 1);
  assert.equal(stats.revision, 5);
});

test('ledger persists across restarts', async t => {
  const file = await temp(t);
  let ledger = createMineralSupplyLedger({filename: file, now});

  await ledger.addPermit({id: 'p1', commodity: 'nickel', country: 'ID', type: 'MINING', status: 'ACTIVE', issuedDate: '2024-01-15', capacityTonnes: 50000});
  await ledger.addExportControl({id: 'c1', commodity: 'nickel', country: 'ID', type: 'EXPORT_BAN', effectiveDate: '2024-01-01'});

  ledger = createMineralSupplyLedger({filename: file, now});

  const permits = await ledger.getPermits({commodity: 'nickel'});
  assert.equal(permits.total, 1);
  assert.equal(permits.permits[0].capacityTonnes, 50000);

  const controls = await ledger.getExportControls({commodity: 'nickel'});
  assert.equal(controls.total, 1);
  assert.equal(controls.controls[0].type, 'EXPORT_BAN');
});