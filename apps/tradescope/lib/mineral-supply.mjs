/**
 * VERT-011: Mineral supply and trade
 * Official mine permits/output/export controls, USGS statistics, HS trade mapping, downstream manufacturing effects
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

const MINERAL_COMMODITIES = Object.freeze([
  'nickel', 'cobalt', 'copper', 'lithium', 'graphite', 'manganese', 'rare_earths',
  'aluminum', 'zinc', 'lead', 'tin', 'tungsten', 'platinum', 'palladium', 'silver', 'gold'
]);

const EXPORT_CONTROL_TYPES = Object.freeze({
  EXPORT_BAN: 'EXPORT_BAN',
  EXPORT_QUOTA: 'EXPORT_QUOTA',
  EXPORT_LICENSE: 'EXPORT_LICENSE',
  EXPORT_TAX: 'EXPORT_TAX',
  DOMESTIC_PROCESSING_REQUIREMENT: 'DOMESTIC_PROCESSING_REQUIREMENT'
});

const PERMIT_TYPES = Object.freeze({
  EXPLORATION: 'EXPLORATION',
  MINING: 'MINING',
  PROCESSING: 'PROCESSING',
  EXPORT: 'EXPORT'
});

const HS_CODE_MAP = Object.freeze({
  nickel: ['7501', '7502', '7503', '7504', '7505', '7506', '7507', '7508'],
  cobalt: ['8105'],
  copper: ['7401', '7402', '7403', '7404', '7405', '7406', '7407', '7408', '7409', '7410', '7411', '7412', '7413', '7415', '7418', '7419'],
  lithium: ['2825', '2836', '2845'],
  graphite: ['2504', '3801'],
  manganese: ['2601', '2602', '2820', '7202'],
  rare_earths: ['2846'],
  aluminum: ['7601', '7602', '7603', '7604', '7605', '7606', '7607', '7608', '7609', '7610', '7611', '7612', '7613', '7614', '7615', '7616'],
  cobalt_oxide: ['2822'],
  nickel_oxide: ['2825'],
  copper_concentrate: ['2603'],
  nickel_concentrate: ['2604']
});

const DOWNSTREAM_SECTORS = Object.freeze({
  BATTERIES: 'BATTERIES',
  ELECTRONICS: 'ELECTRONICS',
  STEEL: 'STEEL',
  ALUMINUM: 'ALUMINUM',
  CHEMICALS: 'CHEMICALS',
  AEROSPACE: 'AEROSPACE',
  AUTOMOTIVE: 'AUTOMOTIVE',
  ENERGY_STORAGE: 'ENERGY_STORAGE'
});

const MINERAL_TO_DOWNSTREAM = Object.freeze({
  nickel: [DOWNSTREAM_SECTORS.BATTERIES, DOWNSTREAM_SECTORS.STEEL, DOWNSTREAM_SECTORS.AEROSPACE],
  cobalt: [DOWNSTREAM_SECTORS.BATTERIES, DOWNSTREAM_SECTORS.AEROSPACE, DOWNSTREAM_SECTORS.CHEMICALS],
  copper: [DOWNSTREAM_SECTORS.ELECTRONICS, DOWNSTREAM_SECTORS.AUTOMOTIVE, DOWNSTREAM_SECTORS.ENERGY_STORAGE],
  lithium: [DOWNSTREAM_SECTORS.BATTERIES, DOWNSTREAM_SECTORS.ENERGY_STORAGE],
  graphite: [DOWNSTREAM_SECTORS.BATTERIES, DOWNSTREAM_SECTORS.ELECTRONICS],
  manganese: [DOWNSTREAM_SECTORS.STEEL, DOWNSTREAM_SECTORS.BATTERIES],
  rare_earths: [DOWNSTREAM_SECTORS.ELECTRONICS, DOWNSTREAM_SECTORS.AEROSPACE, DOWNSTREAM_SECTORS.AUTOMOTIVE],
  aluminum: [DOWNSTREAM_SECTORS.ALUMINUM, DOWNSTREAM_SECTORS.AEROSPACE, DOWNSTREAM_SECTORS.AUTOMOTIVE]
});

const COUNTRY_CODES = Object.freeze({
  ID: 'Indonesia', CL: 'Chile', CD: 'DRC', CN: 'China', AU: 'Australia',
  PE: 'Peru', ZA: 'South Africa', RU: 'Russia', CA: 'Canada', US: 'United States',
  BR: 'Brazil', PH: 'Philippines', ZM: 'Zambia', MW: 'Malawi', MG: 'Madagascar',
  JP: 'Japan', KR: 'South Korea', DE: 'Germany', IN: 'India', MX: 'Mexico'
});

function validateMineralCommodity(commodity) {
  if (!MINERAL_COMMODITIES.includes(commodity)) {
    throw fail(`Unsupported mineral commodity: ${commodity}`);
  }
  return commodity;
}

function validateCountryCode(code) {
  if (!COUNTRY_CODES[code]) {
    throw fail(`Unsupported country code: ${code}`);
  }
  return code;
}

function validateExportControlType(type) {
  if (!Object.values(EXPORT_CONTROL_TYPES).includes(type)) {
    throw fail(`Invalid export control type: ${type}`);
  }
  return type;
}

function validatePermitType(type) {
  if (!Object.values(PERMIT_TYPES).includes(type)) {
    throw fail(`Invalid permit type: ${type}`);
  }
  return type;
}

function validateHsCode(code) {
  if (!/^\d{4,6}$/.test(code)) {
    throw fail(`Invalid HS code format: ${code}`);
  }
  return code;
}

function validateDownstreamSector(sector) {
  if (!Object.values(DOWNSTREAM_SECTORS).includes(sector)) {
    throw fail(`Invalid downstream sector: ${sector}`);
  }
  return sector;
}

function validateMinePermit(permit) {
  if (!object(permit)) throw fail('Mine permit must be an object');
  const id = plain(permit.id, 64);
  if (!id) throw fail('Mine permit requires id');
  const commodity = validateMineralCommodity(permit.commodity);
  const country = validateCountryCode(permit.country);
  const type = validatePermitType(permit.type);
  const status = plain(permit.status, 32);
  if (!status) throw fail('Mine permit requires status');
  const issuedDate = day(permit.issuedDate);
  if (!issuedDate) throw fail('Mine permit requires valid issuedDate');
  const expiryDate = permit.expiryDate ? day(permit.expiryDate) : null;
  if (expiryDate && expiryDate < issuedDate) throw fail('Permit expiryDate must be on or after issuedDate');
  const capacityTonnes = permit.capacityTonnes !== undefined ? boundedNumber(permit.capacityTonnes, 0) : null;
  const operator = plain(permit.operator, 120);
  const sourceUrl = permit.sourceUrl ? safeUrl(permit.sourceUrl) : null;
  const sourceCitation = plain(permit.sourceCitation, 160);
  return {id, commodity, country, type, status, issuedDate, expiryDate, capacityTonnes, operator, sourceUrl, sourceCitation};
}

function validateExportControl(control) {
  if (!object(control)) throw fail('Export control must be an object');
  const id = plain(control.id, 64);
  if (!id) throw fail('Export control requires id');
  const commodity = validateMineralCommodity(control.commodity);
  const country = validateCountryCode(control.country);
  const type = validateExportControlType(control.type);
  const effectiveDate = day(control.effectiveDate);
  if (!effectiveDate) throw fail('Export control requires valid effectiveDate');
  const expiryDate = control.expiryDate ? day(control.expiryDate) : null;
  if (expiryDate && expiryDate < effectiveDate) throw fail('Export control expiryDate must be on or after effectiveDate');
  const description = plain(control.description, 500);
  const sourceUrl = control.sourceUrl ? safeUrl(control.sourceUrl) : null;
  const sourceCitation = plain(control.sourceCitation, 160);
  const quotaTonnes = control.quotaTonnes !== undefined ? boundedNumber(control.quotaTonnes, 0) : null;
  const taxRate = control.taxRate !== undefined ? boundedNumber(control.taxRate, 0, 100) : null;
  return {id, commodity, country, type, effectiveDate, expiryDate, description, sourceUrl, sourceCitation, quotaTonnes, taxRate};
}

function validateUsgsStatistic(stat) {
  if (!object(stat)) throw fail('USGS statistic must be an object');
  if (stat.commodity === undefined) throw fail('USGS statistic requires commodity');
  const commodity = validateMineralCommodity(stat.commodity);
  const country = stat.country ? validateCountryCode(stat.country) : null;
  const attribute = plain(stat.attribute, 64);
  if (!attribute) throw fail('USGS statistic requires attribute');
  const period = day(stat.period);
  if (!period) throw fail('USGS statistic requires valid period (YYYY-MM-DD)');
  const value = stat.value !== undefined ? boundedNumber(stat.value, 0) : null;
  if (value === null) throw fail('USGS statistic requires numeric value');
  const unit = plain(stat.unit, 32);
  if (!unit) throw fail('USGS statistic requires unit');
  const sourceUrl = stat.sourceUrl ? safeUrl(stat.sourceUrl) : null;
  const sourceCitation = plain(stat.sourceCitation, 160);
  const publicationYear = stat.publicationYear ? boundedNumber(stat.publicationYear, 1900, 2100) : null;
  return {commodity, country, attribute, period, value, unit, sourceUrl, sourceCitation, publicationYear};
}

function validateTradeFlow(flow) {
  if (!object(flow)) throw fail('Trade flow must be an object');
  const hsCode = validateHsCode(flow.hsCode);
  const commodity = validateMineralCommodity(flow.commodity);
  const reporter = validateCountryCode(flow.reporter);
  const partner = validateCountryCode(flow.partner);
  const flowDirection = plain(flow.flowDirection, 1);
  if (!['M', 'X'].includes(flowDirection)) throw fail('Trade flow direction must be M (import) or X (export)');
  const period = day(flow.period);
  if (!period) throw fail('Trade flow requires valid period (YYYY-MM-DD)');
  const valueUsd = flow.valueUsd !== undefined ? boundedNumber(flow.valueUsd, 0) : null;
  const quantityTonnes = flow.quantityTonnes !== undefined ? boundedNumber(flow.quantityTonnes, 0) : null;
  const sourceUrl = flow.sourceUrl ? safeUrl(flow.sourceUrl) : null;
  const sourceCitation = plain(flow.sourceCitation, 160);
  return {hsCode, commodity, reporter, partner, flowDirection, period, valueUsd, quantityTonnes, sourceUrl, sourceCitation};
}

function validateDownstreamEffect(effect) {
  if (!object(effect)) throw fail('Downstream effect must be an object');
  const commodity = validateMineralCommodity(effect.commodity);
  const sector = validateDownstreamSector(effect.sector);
  const effectType = plain(effect.effectType, 32);
  if (!['SUPPLY_CONSTRAINT', 'PRICE_INCREASE', 'SUBSTITUTION', 'DEMAND_DESTRUCTION', 'INVENTORY_DRAWDOWN'].includes(effectType)) {
    throw fail(`Invalid effect type: ${effectType}`);
  }
  const severity = boundedNumber(effect.severity, 0, 1);
  if (severity === null) throw fail('Downstream effect requires severity (0-1)');
  const description = plain(effect.description, 500);
  const asOf = day(effect.asOf);
  if (!asOf) throw fail('Downstream effect requires valid asOf date');
  const sourceCitation = plain(effect.sourceCitation, 160);
  return {commodity, sector, effectType, severity, description, asOf, sourceCitation};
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

function createMineralSupplyLedger({filename, now = () => new Date(), maxRecords = 10000} = {}) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new TypeError('Absolute local ledger file required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    let x;
    try { x = JSON.parse(await fs.readFile(filename, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return {version: 1, revision: 0, permits: [], exportControls: [], usgsStatistics: [], tradeFlows: [], downstreamEffects: []}; throw fail('Local mineral supply ledger unreadable', 409); }
    if (x?.version !== 1 || !Number.isSafeInteger(x.revision) || x.revision < 0) {
      throw fail('Local mineral supply ledger schema or capacity mismatch', 409);
    }
    return x;
  }

  async function addPermit(input) {
    const permit = validateMinePermit(input);
    return work(async () => {
      const db = await read();
      if (db.permits.length >= maxRecords) throw fail('Permit registry capacity reached', 409);
      if (db.permits.some(p => p.id === permit.id)) return {status: 'ALREADY_EXISTS', id: permit.id, revision: db.revision};
      const item = {id: permit.id, createdAt: now().toISOString(), evidenceHash: sha(permit), ...permit};
      db.permits.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addExportControl(input) {
    const control = validateExportControl(input);
    return work(async () => {
      const db = await read();
      if (db.exportControls.length >= maxRecords) throw fail('Export control registry capacity reached', 409);
      if (db.exportControls.some(c => c.id === control.id)) return {status: 'ALREADY_EXISTS', id: control.id, revision: db.revision};
      const item = {id: control.id, createdAt: now().toISOString(), evidenceHash: sha(control), ...control};
      db.exportControls.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addUsgsStatistic(input) {
    const stat = validateUsgsStatistic(input);
    return work(async () => {
      const db = await read();
      if (db.usgsStatistics.length >= maxRecords) throw fail('USGS statistics registry capacity reached', 409);
      const id = stat.commodity + ':' + stat.attribute + ':' + stat.period + ':' + (stat.country || 'global');
      if (db.usgsStatistics.some(s => s.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(stat), ...stat};
      db.usgsStatistics.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addTradeFlow(input) {
    const flow = validateTradeFlow(input);
    return work(async () => {
      const db = await read();
      if (db.tradeFlows.length >= maxRecords) throw fail('Trade flow registry capacity reached', 409);
      const id = flow.hsCode + ':' + flow.reporter + ':' + flow.partner + ':' + flow.flowDirection + ':' + flow.period;
      if (db.tradeFlows.some(f => f.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(flow), ...flow};
      db.tradeFlows.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function addDownstreamEffect(input) {
    const effect = validateDownstreamEffect(input);
    return work(async () => {
      const db = await read();
      if (db.downstreamEffects.length >= maxRecords) throw fail('Downstream effect registry capacity reached', 409);
      const id = effect.commodity + ':' + effect.sector + ':' + effect.effectType + ':' + effect.asOf;
      if (db.downstreamEffects.some(e => e.id === id)) return {status: 'ALREADY_EXISTS', id, revision: db.revision};
      const item = {id, createdAt: now().toISOString(), evidenceHash: sha(effect), ...effect};
      db.downstreamEffects.push(item);
      db.revision++;
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      const tmp = filename + '.' + randomUUID() + '.tmp';
      try { await fs.writeFile(tmp, JSON.stringify(db), {encoding: 'utf8', flag: 'wx', mode: 0o600}); await fs.rename(tmp, filename); }
      finally { await fs.rm(tmp, {force: true}).catch(() => {}); }
      return {status: 'RECORDED', id: item.id, revision: db.revision};
    });
  }

  async function getPermits({commodity, country, type, status, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let permits = db.permits;
      if (commodity) permits = permits.filter(p => p.commodity === commodity);
      if (country) permits = permits.filter(p => p.country === country);
      if (type) permits = permits.filter(p => p.type === type);
      if (status) permits = permits.filter(p => p.status === status);
      permits = permits.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? permits.findIndex(p => p.id === cursor) + 1 : 0;
      const page = permits.slice(start, start + limit);
      return {permits: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: permits.length};
    });
  }

  async function getExportControls({commodity, country, type, activeAsOf, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let controls = db.exportControls;
      if (commodity) controls = controls.filter(c => c.commodity === commodity);
      if (country) controls = controls.filter(c => c.country === country);
      if (type) controls = controls.filter(c => c.type === type);
      if (activeAsOf) {
        const target = day(activeAsOf);
        if (!target) throw fail('Invalid activeAsOf date');
        controls = controls.filter(c => c.effectiveDate <= target && (!c.expiryDate || c.expiryDate >= target));
      }
      controls = controls.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? controls.findIndex(c => c.id === cursor) + 1 : 0;
      const page = controls.slice(start, start + limit);
      return {controls: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: controls.length};
    });
  }

  async function getUsgsStatistics({commodity, country, attribute, periodFrom, periodTo, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let stats = db.usgsStatistics;
      if (commodity) stats = stats.filter(s => s.commodity === commodity);
      if (country) stats = stats.filter(s => s.country === country);
      if (attribute) stats = stats.filter(s => s.attribute === attribute);
      if (periodFrom) {
        const from = day(periodFrom);
        if (!from) throw fail('Invalid periodFrom date');
        stats = stats.filter(s => s.period >= from);
      }
      if (periodTo) {
        const to = day(periodTo);
        if (!to) throw fail('Invalid periodTo date');
        stats = stats.filter(s => s.period <= to);
      }
      stats = stats.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? stats.findIndex(s => s.id === cursor) + 1 : 0;
      const page = stats.slice(start, start + limit);
      return {statistics: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: stats.length};
    });
  }

  async function getTradeFlows({commodity, hsCode, reporter, partner, flowDirection, periodFrom, periodTo, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let flows = db.tradeFlows;
      if (commodity) flows = flows.filter(f => f.commodity === commodity);
      if (hsCode) flows = flows.filter(f => f.hsCode === hsCode);
      if (reporter) flows = flows.filter(f => f.reporter === reporter);
      if (partner) flows = flows.filter(f => f.partner === partner);
      if (flowDirection) flows = flows.filter(f => f.flowDirection === flowDirection);
      if (periodFrom) {
        const from = day(periodFrom);
        if (!from) throw fail('Invalid periodFrom date');
        flows = flows.filter(f => f.period >= from);
      }
      if (periodTo) {
        const to = day(periodTo);
        if (!to) throw fail('Invalid periodTo date');
        flows = flows.filter(f => f.period <= to);
      }
      flows = flows.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? flows.findIndex(f => f.id === cursor) + 1 : 0;
      const page = flows.slice(start, start + limit);
      return {flows: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: flows.length};
    });
  }

  async function getDownstreamEffects({commodity, sector, effectType, asOfFrom, asOfTo, limit = 100, cursor = null} = {}) {
    return work(async () => {
      const db = await read();
      let effects = db.downstreamEffects;
      if (commodity) effects = effects.filter(e => e.commodity === commodity);
      if (sector) effects = effects.filter(e => e.sector === sector);
      if (effectType) effects = effects.filter(e => e.effectType === effectType);
      if (asOfFrom) {
        const from = day(asOfFrom);
        if (!from) throw fail('Invalid asOfFrom date');
        effects = effects.filter(e => e.asOf >= from);
      }
      if (asOfTo) {
        const to = day(asOfTo);
        if (!to) throw fail('Invalid asOfTo date');
        effects = effects.filter(e => e.asOf <= to);
      }
      effects = effects.sort((a, b) => a.id.localeCompare(b.id));
      const start = cursor ? effects.findIndex(e => e.id === cursor) + 1 : 0;
      const page = effects.slice(start, start + limit);
      return {effects: page.map(copy), nextCursor: page.length === limit ? page[page.length - 1].id : null, total: effects.length};
    });
  }

  async function getHsCodesForCommodity(commodity) {
    validateMineralCommodity(commodity);
    return copy(HS_CODE_MAP[commodity] || []);
  }

  async function getDownstreamSectorsForCommodity(commodity) {
    validateMineralCommodity(commodity);
    return copy(MINERAL_TO_DOWNSTREAM[commodity] || []);
  }

  async function getActiveExportControlsAsOf(date) {
    const target = day(date);
    if (!target) throw fail('Invalid date');
    return work(async () => {
      const db = await read();
      return db.exportControls
        .filter(c => c.effectiveDate <= target && (!c.expiryDate || c.expiryDate >= target))
        .map(copy);
    });
  }

  async function getPermitUtilization(commodity, country, asOf) {
    validateMineralCommodity(commodity);
    validateCountryCode(country);
    const target = day(asOf);
    if (!target) throw fail('Invalid asOf date');
    return work(async () => {
      const db = await read();
      const permits = db.permits.filter(p =>
        p.commodity === commodity &&
        p.country === country &&
        p.status === 'ACTIVE' &&
        p.issuedDate <= target &&
        (!p.expiryDate || p.expiryDate >= target)
      );
      const totalCapacity = permits.reduce((sum, p) => sum + (p.capacityTonnes || 0), 0);
      const permitCount = permits.length;
      return {commodity, country, asOf: target, activePermits: permitCount, totalCapacityTonnes: totalCapacity, permits: permits.map(copy)};
    });
  }

  async function getTradeBalance(commodity, reporter, periodFrom, periodTo) {
    validateMineralCommodity(commodity);
    validateCountryCode(reporter);
    const from = day(periodFrom);
    const to = day(periodTo);
    if (!from || !to) throw fail('Invalid period dates');
    return work(async () => {
      const db = await read();
      const flows = db.tradeFlows.filter(f =>
        f.commodity === commodity &&
        f.reporter === reporter &&
        f.period >= from &&
        f.period <= to
      );
      const exports = flows.filter(f => f.flowDirection === 'X').reduce((sum, f) => sum + (f.valueUsd || 0), 0);
      const imports = flows.filter(f => f.flowDirection === 'M').reduce((sum, f) => sum + (f.valueUsd || 0), 0);
      const exportQty = flows.filter(f => f.flowDirection === 'X').reduce((sum, f) => sum + (f.quantityTonnes || 0), 0);
      const importQty = flows.filter(f => f.flowDirection === 'M').reduce((sum, f) => sum + (f.quantityTonnes || 0), 0);
      return {commodity, reporter, periodFrom: from, periodTo: to, exportsUsd: exports, importsUsd: imports, tradeBalanceUsd: exports - imports, exportsTonnes: exportQty, importsTonnes: importQty, tradeBalanceTonnes: exportQty - importQty, flowCount: flows.length};
    });
  }

  async function getSupplyRiskIndicators(commodity, asOf) {
    validateMineralCommodity(commodity);
    const target = day(asOf);
    if (!target) throw fail('Invalid asOf date');
    return work(async () => {
      const db = await read();
      const activeControls = db.exportControls.filter(c =>
        c.commodity === commodity &&
        c.effectiveDate <= target &&
        (!c.expiryDate || c.expiryDate >= target)
      );
      const recentStats = db.usgsStatistics.filter(s =>
        s.commodity === commodity &&
        s.period <= target
      ).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 5);
      const downstreamEffects = db.downstreamEffects.filter(e =>
        e.commodity === commodity &&
        e.asOf <= target
      ).sort((a, b) => b.asOf.localeCompare(a.asOf)).slice(0, 10);
      const controlSeverity = activeControls.reduce((sum, c) => {
        if (c.type === EXPORT_CONTROL_TYPES.EXPORT_BAN) return sum + 0.4;
        if (c.type === EXPORT_CONTROL_TYPES.DOMESTIC_PROCESSING_REQUIREMENT) return sum + 0.3;
        if (c.type === EXPORT_CONTROL_TYPES.EXPORT_QUOTA) return sum + 0.25;
        if (c.type === EXPORT_CONTROL_TYPES.EXPORT_TAX) return sum + 0.15;
        if (c.type === EXPORT_CONTROL_TYPES.EXPORT_LICENSE) return sum + 0.1;
        return sum;
      }, 0);
      const maxSeverity = Math.min(controlSeverity, 1);
      const avgDownstreamSeverity = downstreamEffects.length > 0
        ? downstreamEffects.reduce((sum, e) => sum + e.severity, 0) / downstreamEffects.length
        : 0;
      return {
        commodity,
        asOf: target,
        activeExportControls: activeControls.length,
        controlTypes: [...new Set(activeControls.map(c => c.type))],
        exportControlRiskScore: maxSeverity,
        recentUsgsStatisticsCount: recentStats.length,
        downstreamEffectsCount: downstreamEffects.length,
        avgDownstreamSeverity,
        overallSupplyRisk: Math.min((maxSeverity * 0.6) + (avgDownstreamSeverity * 0.4), 1),
        limitations: [
          'Risk scores are heuristic indicators, not calibrated probabilities',
          'Export control data depends on public announcements; undisclosed measures not captured',
          'USGS statistics may have reporting lags and revisions',
          'Downstream effects are modeled estimates, not observed outcomes'
        ]
      };
    });
  }

  async function getLedgerStats() {
    return work(async () => {
      const db = await read();
      return {
        permits: db.permits.length,
        exportControls: db.exportControls.length,
        usgsStatistics: db.usgsStatistics.length,
        tradeFlows: db.tradeFlows.length,
        downstreamEffects: db.downstreamEffects.length,
        revision: db.revision
      };
    });
  }

  return {
    addPermit,
    addExportControl,
    addUsgsStatistic,
    addTradeFlow,
    addDownstreamEffect,
    getPermits,
    getExportControls,
    getUsgsStatistics,
    getTradeFlows,
    getDownstreamEffects,
    getHsCodesForCommodity,
    getDownstreamSectorsForCommodity,
    getActiveExportControlsAsOf,
    getPermitUtilization,
    getTradeBalance,
    getSupplyRiskIndicators,
    getLedgerStats
  };
}

export {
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
};