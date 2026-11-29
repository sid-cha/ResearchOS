/**
 * EXP-003: Multi-sector physical assets
 * Expand official facility directories to: fertilizer sites, mines, refineries, power plants, ports, warehouses, airline operating networks
 * Documented owner and coordinates required - not assumed ticker association
 * Sector-specific facility registries with source attribution
 */
import {createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const SECTORS = Object.freeze([
  'FERTILIZER',
  'MINING',
  'REFINING',
  'POWER_GENERATION',
  'PORTS_TERMINALS',
  'WAREHOUSING_LOGISTICS',
  'AIRLINE_OPERATIONS',
  'CHEMICAL_MANUFACTURING',
  'PIPELINE',
  'RAIL_YARDS'
]);

const VALID_SECTORS = new Set(SECTORS);

const REGISTRY_SOURCES = Object.freeze({
  FERTILIZER: ['EPA_FRS', 'EIA_860', 'USGS_MINERALS', 'STATE_PERMITS'],
  MINING: ['USGS_MINERALS', 'MSHA', 'EPA_FRS', 'STATE_PERMITS', 'SEC_EXHIBIT_21'],
  REFINING: ['EPA_FRS', 'EIA_860', 'EIA_REFINERY', 'PHMSA', 'STATE_PERMITS'],
  POWER_GENERATION: ['EIA_860', 'EIA_923', 'EPA_FRS', 'FERC', 'ISO_RTO'],
  PORTS_TERMINALS: ['USACE_PORTS', 'MARAD', 'EPA_FRS', 'STATE_PORTS', 'AAPA'],
  WAREHOUSING_LOGISTICS: ['EPA_FRS', 'CENSUS_CBP', 'STATE_PERMITS', 'FMCSA'],
  AIRLINE_OPERATIONS: ['DOT_BTS', 'FAA_AIRPORTS', 'FAA_OPERATORS', 'SEC_EXHIBIT_21'],
  CHEMICAL_MANUFACTURING: ['EPA_FRS', 'EPA_TRI', 'EPA_RMP', 'OSHA_PSM', 'STATE_PERMITS'],
  PIPELINE: ['PHMSA', 'FERC', 'EPA_FRS', 'STATE_PERMITS'],
  RAIL_YARDS: ['FRA', 'STB', 'EPA_FRS', 'STATE_PERMITS']
});

const FACILITY_STATUS = Object.freeze(['ACTIVE', 'IDLE', 'CLOSED', 'UNDER_CONSTRUCTION', 'PERMITTED', 'UNKNOWN']);
const VALID_FACILITY_STATUS = new Set(FACILITY_STATUS);

const OWNERSHIP_VERIFICATION = Object.freeze(['DOCUMENTED', 'PUBLIC_FILING', 'REGISTRY_LISTED', 'UNVERIFIED', 'CONFLICTING']);
const VALID_OWNERSHIP_VERIFICATION = new Set(OWNERSHIP_VERIFICATION);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^[a-f0-9]{64}$/;
const COORD = /^-?\d+(\.\d+)?$/;

function validDay(x) {
  if (!DAY.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

function validHash(x) {
  return typeof x === 'string' && HASH.test(x);
}

function validLat(x) {
  const n = Number(x);
  return Number.isFinite(n) && n >= -90 && n <= 90;
}

function validLon(x) {
  const n = Number(x);
  return Number.isFinite(n) && n >= -180 && n <= 180;
}

function validateFacilityRecord(record) {
  if (!record || typeof record !== 'object') throw fail('Facility record must be an object');
  const allowed = new Set([
    'facility_id', 'sector', 'registry_source', 'facility_name', 'operator_legal_entity',
    'owner_legal_entity', 'sec_cik', 'latitude', 'longitude', 'coordinate_datum',
    'facility_status', 'ownership_verification', 'effective_date', 'source_documents',
    'evidence_hash', 'created_at', 'updated_at', 'notes'
  ]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw fail(`Unknown facility field: ${key}`);
  }
  if (!record.facility_id || typeof record.facility_id !== 'string' || record.facility_id.length > 180) {
    throw fail('facility_id is required and must be <= 180 chars');
  }
  if (!VALID_SECTORS.has(record.sector)) {
    throw fail(`sector must be one of: ${SECTORS.join(', ')}`);
  }
  if (!record.registry_source || typeof record.registry_source !== 'string') {
    throw fail('registry_source is required');
  }
  const validSources = REGISTRY_SOURCES[record.sector] || [];
  if (validSources.length > 0 && !validSources.includes(record.registry_source)) {
    throw fail(`registry_source ${record.registry_source} not valid for sector ${record.sector}. Valid: ${validSources.join(', ')}`);
  }
  if (!record.facility_name || typeof record.facility_name !== 'string' || record.facility_name.length > 200) {
    throw fail('facility_name is required and must be <= 200 chars');
  }
  if (!record.operator_legal_entity || typeof record.operator_legal_entity !== 'string' || record.operator_legal_entity.length > 200) {
    throw fail('operator_legal_entity is required and must be <= 200 chars');
  }
  if (record.owner_legal_entity !== undefined && record.owner_legal_entity !== null) {
    if (typeof record.owner_legal_entity !== 'string' || record.owner_legal_entity.length > 200) {
      throw fail('owner_legal_entity must be a string <= 200 chars');
    }
  }
  if (record.sec_cik !== undefined && record.sec_cik !== null) {
    if (typeof record.sec_cik !== 'string' || !/^\d{10}$/.test(record.sec_cik)) {
      throw fail('sec_cik must be a 10-digit string or null');
    }
  }
  if (!validLat(record.latitude)) throw fail('latitude must be a valid number between -90 and 90');
  if (!validLon(record.longitude)) throw fail('longitude must be a valid number between -180 and 180');
  if (record.coordinate_datum !== 'WGS84' && record.coordinate_datum !== 'NAD83') {
    throw fail('coordinate_datum must be WGS84 or NAD83');
  }
  if (!VALID_FACILITY_STATUS.has(record.facility_status)) {
    throw fail(`facility_status must be one of: ${FACILITY_STATUS.join(', ')}`);
  }
  if (!VALID_OWNERSHIP_VERIFICATION.has(record.ownership_verification)) {
    throw fail(`ownership_verification must be one of: ${OWNERSHIP_VERIFICATION.join(', ')}`);
  }
  if (!validDay(record.effective_date)) throw fail('effective_date must be a valid YYYY-MM-DD date');
  if (record.source_documents !== undefined) {
    if (!Array.isArray(record.source_documents)) throw fail('source_documents must be an array');
    for (const doc of record.source_documents) {
      if (!doc || typeof doc !== 'object') throw fail('Each source document must be an object');
      if (!doc.url || typeof doc.url !== 'string') throw fail('source_documents[].url is required');
      if (!doc.document_type || typeof doc.document_type !== 'string') throw fail('source_documents[].document_type is required');
      if (!validDay(doc.retrieved_at)) throw fail('source_documents[].retrieved_at must be a valid YYYY-MM-DD date');
      if (!validHash(doc.retrieval_hash)) throw fail('source_documents[].retrieval_hash must be a valid SHA-256 hex digest');
    }
  }
  if (!validHash(record.evidence_hash)) throw fail('evidence_hash must be a valid SHA-256 hex digest');
  if (!validDay(record.created_at)) throw fail('created_at must be a valid YYYY-MM-DD date');
  if (!validDay(record.updated_at)) throw fail('updated_at must be a valid YYYY-MM-DD date');
  if (record.notes !== undefined && (typeof record.notes !== 'string' || record.notes.length > 2000)) {
    throw fail('notes must be a string <= 2000 chars');
  }
}

export function createFacilityRecord(input, {now = () => new Date()} = {}) {
  const evidenceHash = sha({
    facility_id: input.facility_id,
    sector: input.sector,
    registry_source: input.registry_source,
    facility_name: input.facility_name,
    operator_legal_entity: input.operator_legal_entity,
    owner_legal_entity: input.owner_legal_entity,
    sec_cik: input.sec_cik,
    latitude: input.latitude,
    longitude: input.longitude,
    coordinate_datum: input.coordinate_datum,
    facility_status: input.facility_status,
    ownership_verification: input.ownership_verification,
    effective_date: input.effective_date,
    source_documents: (input.source_documents || []).map(d => ({url: d.url, document_type: d.document_type, retrieved_at: d.retrieved_at}))
  });
  const record = {
    facility_id: input.facility_id,
    sector: input.sector,
    registry_source: input.registry_source,
    facility_name: input.facility_name,
    operator_legal_entity: input.operator_legal_entity,
    owner_legal_entity: input.owner_legal_entity || null,
    sec_cik: input.sec_cik || null,
    latitude: input.latitude,
    longitude: input.longitude,
    coordinate_datum: input.coordinate_datum || 'WGS84',
    facility_status: input.facility_status || 'UNKNOWN',
    ownership_verification: input.ownership_verification || 'UNVERIFIED',
    effective_date: input.effective_date,
    source_documents: (input.source_documents || []).map(d => ({
      url: d.url,
      document_type: d.document_type,
      retrieved_at: d.retrieved_at,
      retrieval_hash: d.retrieval_hash || sha({url: d.url, document_type: d.document_type, retrieved_at: d.retrieved_at})
    })),
    evidence_hash: evidenceHash,
    created_at: now().toISOString().slice(0, 10),
    updated_at: now().toISOString().slice(0, 10),
    notes: input.notes || ''
  };
  validateFacilityRecord(record);
  return record;
}

export function updateFacilityRecord(existing, updates, {now = () => new Date()} = {}) {
  const merged = {...existing, ...updates, updated_at: now().toISOString().slice(0, 10)};
  if (updates.facility_id || updates.sector || updates.registry_source || updates.facility_name ||
      updates.operator_legal_entity || updates.owner_legal_entity || updates.sec_cik ||
      updates.latitude || updates.longitude || updates.coordinate_datum ||
      updates.facility_status || updates.ownership_verification || updates.effective_date ||
      updates.source_documents) {
    merged.evidence_hash = sha({
      facility_id: merged.facility_id,
      sector: merged.sector,
      registry_source: merged.registry_source,
      facility_name: merged.facility_name,
      operator_legal_entity: merged.operator_legal_entity,
      owner_legal_entity: merged.owner_legal_entity,
      sec_cik: merged.sec_cik,
      latitude: merged.latitude,
      longitude: merged.longitude,
      coordinate_datum: merged.coordinate_datum,
      facility_status: merged.facility_status,
      ownership_verification: merged.ownership_verification,
      effective_date: merged.effective_date,
      source_documents: (merged.source_documents || []).map(d => ({url: d.url, document_type: d.document_type, retrieved_at: d.retrieved_at}))
    });
  }
  validateFacilityRecord(merged);
  return merged;
}

export function createFacilityRegistry({filename, now = () => new Date(), maxRecords = 10000} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('Facility registry filename required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.records)) throw fail('Invalid facility registry schema');
      for (const r of data.records) validateFacilityRecord(r);
      return data;
    } catch (e) {
      if (e.code === 'ENOENT') return {version: 1, records: []};
      throw fail('Facility registry unreadable', 409);
    }
  }

  async function write(data) {
    const tmp = filename + '.' + randomUUID() + '.tmp';
    try {
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      await fs.writeFile(tmp, JSON.stringify(data, null, 2), {encoding: 'utf8', flag: 'wx', mode: 0o600});
      await fs.rename(tmp, filename);
    } finally {
      await fs.rm(tmp, {force: true}).catch(() => {});
    }
  }

  return {
    async list({sector, registry_source, facility_status, ownership_verification, sec_cik, operator_legal_entity, limit = 100, offset = 0} = {}) {
      return work(async () => {
        const db = await read();
        let results = db.records;
        if (sector) results = results.filter(r => r.sector === sector);
        if (registry_source) results = results.filter(r => r.registry_source === registry_source);
        if (facility_status) results = results.filter(r => r.facility_status === facility_status);
        if (ownership_verification) results = results.filter(r => r.ownership_verification === ownership_verification);
        if (sec_cik) results = results.filter(r => r.sec_cik === sec_cik);
        if (operator_legal_entity) results = results.filter(r => r.operator_legal_entity.toLowerCase().includes(operator_legal_entity.toLowerCase()));
        results = results.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return {records: results.slice(offset, offset + limit), total: results.length};
      });
    },

    async get(facility_id) {
      return work(async () => {
        const db = await read();
        const record = db.records.find(r => r.facility_id === facility_id);
        if (!record) throw fail('Facility record not found', 404);
        return copy(record);
      });
    },

    async upsert(record) {
      return work(async () => {
        validateFacilityRecord(record);
        const db = await read();
        if (db.records.length >= maxRecords) throw fail('Facility registry capacity reached', 409);
        const idx = db.records.findIndex(r => r.facility_id === record.facility_id);
        if (idx >= 0) {
          db.records[idx] = record;
        } else {
          db.records.push(record);
        }
        await write(db);
        return copy(record);
      });
    },

    async bulkUpsert(records) {
      return work(async () => {
        if (!Array.isArray(records) || records.length === 0) throw fail('Records array required');
        if (records.length > 500) throw fail('Bulk upsert limited to 500 records');
        const db = await read();
        if (db.records.length + records.length > maxRecords) throw fail('Facility registry capacity would be exceeded', 409);
        for (const record of records) {
          validateFacilityRecord(record);
          const idx = db.records.findIndex(r => r.facility_id === record.facility_id);
          if (idx >= 0) db.records[idx] = record;
          else db.records.push(record);
        }
        await write(db);
        return {inserted: records.length};
      });
    },

    async bySector(sector) {
      return work(async () => {
        if (!VALID_SECTORS.has(sector)) throw fail(`Invalid sector: ${sector}`);
        const db = await read();
        return {sector, records: db.records.filter(r => r.sector === sector), count: db.records.filter(r => r.sector === sector).length};
      });
    },

    async bySecCik(sec_cik) {
      return work(async () => {
        if (!/^\d{10}$/.test(sec_cik)) throw fail('Invalid SEC CIK');
        const db = await read();
        return {sec_cik, records: db.records.filter(r => r.sec_cik === sec_cik), count: db.records.filter(r => r.sec_cik === sec_cik).length};
      });
    },

    async nearby(latitude, longitude, radiusKm = 50, {sector} = {}) {
      return work(async () => {
        if (!validLat(latitude) || !validLon(longitude)) throw fail('Valid coordinates required');
        if (![10, 25, 50, 100, 250].includes(radiusKm)) throw fail('Radius must be one of: 10, 25, 50, 100, 250');
        const db = await read();
        const results = [];
        for (const record of db.records) {
          if (sector && record.sector !== sector) continue;
          const dist = greatCircleKm(latitude, longitude, record.latitude, record.longitude);
          if (dist <= radiusKm) {
            results.push({...record, distance_km: dist});
          }
        }
        results.sort((a, b) => a.distance_km - b.distance_km);
        return {center: {latitude, longitude}, radius_km: radiusKm, records: results.slice(0, 100), total: results.length};
      });
    },

    async integrity() {
      return work(async () => {
        const db = await read();
        return {recordCount: db.records.length, integrity: 'FACILITY_REGISTRY_VALID'};
      });
    }
  };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

function greatCircleKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088;
  const rad = v => v * Math.PI / 180;
  const dlat = rad(lat2 - lat1), dlon = rad(lon2 - lon1);
  const a = Math.sin(dlat/2)**2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dlon/2)**2;
  return Math.round(R * 2 * Math.asin(Math.sqrt(Math.min(1, a))) * 10) / 10;
}

const SEED_REGISTRIES = {
  FERTILIZER: [
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'US facilities with environmental permits'},
    {source: 'EIA_860', name: 'EIA Form 860 Power Plant Data', url: 'https://www.eia.gov/electricity/data/eia860/', coverage: 'Power plants including cogeneration at fertilizer facilities'},
    {source: 'USGS_MINERALS', name: 'USGS Mineral Resources Data System', url: 'https://mrdata.usgs.gov/mrds/', coverage: 'Phosphate and potash mining operations'},
    {source: 'STATE_PERMITS', name: 'State Environmental Permit Databases', url: 'Various', coverage: 'State-level NPDES, air, and hazardous waste permits'}
  ],
  MINING: [
    {source: 'USGS_MINERALS', name: 'USGS Mineral Resources Data System', url: 'https://mrdata.usgs.gov/mrds/', coverage: 'Metal and non-metal mining operations'},
    {source: 'MSHA', name: 'Mine Safety and Health Administration', url: 'https://www.msha.gov/data-reports', coverage: 'Active and historical mine IDs, operators, status'},
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Mining facilities with environmental permits'},
    {source: 'STATE_PERMITS', name: 'State Mining Permit Databases', url: 'Various', coverage: 'State-level mining permits and reclamation bonds'},
    {source: 'SEC_EXHIBIT_21', name: 'SEC Exhibit 21 Subsidiary Lists', url: 'https://www.sec.gov/edgar', coverage: 'Public company mining subsidiaries and properties'}
  ],
  REFINING: [
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Refineries with environmental permits'},
    {source: 'EIA_860', name: 'EIA Form 860', url: 'https://www.eia.gov/electricity/data/eia860/', coverage: 'Refinery cogeneration units'},
    {source: 'EIA_REFINERY', name: 'EIA Refinery Capacity Report', url: 'https://www.eia.gov/petroleum/refinerycapacity/', coverage: 'Operating refineries, capacity, ownership'},
    {source: 'PHMSA', name: 'Pipeline and Hazardous Materials Safety Administration', url: 'https://www.phmsa.dot.gov/data', coverage: 'Refinery pipeline connections and breakout tanks'},
    {source: 'STATE_PERMITS', name: 'State Environmental Permits', url: 'Various', coverage: 'State air, water, and hazardous waste permits'}
  ],
  POWER_GENERATION: [
    {source: 'EIA_860', name: 'EIA Form 860 Annual Generator Report', url: 'https://www.eia.gov/electricity/data/eia860/', coverage: 'All US power plants, generators, ownership'},
    {source: 'EIA_923', name: 'EIA Form 923 Power Plant Operations', url: 'https://www.eia.gov/electricity/data/eia923/', coverage: 'Generation, fuel consumption, emissions'},
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Power plants with environmental permits'},
    {source: 'FERC', name: 'Federal Energy Regulatory Commission', url: 'https://www.ferc.gov/industries-data', coverage: 'Hydroelectric licenses, qualifying facilities'},
    {source: 'ISO_RTO', name: 'ISO/RTO Interconnection Queues', url: 'Various', coverage: 'Proposed and active generation interconnection requests'}
  ],
  PORTS_TERMINALS: [
    {source: 'USACE_PORTS', name: 'US Army Corps of Engineers Port Data', url: 'https://www.iwr.usace.army.mil/Missions/Navigation/Port-Data/', coverage: 'US port facilities, tonnage, infrastructure'},
    {source: 'MARAD', name: 'Maritime Administration', url: 'https://www.maritime.dot.gov/data-reports', coverage: 'Port infrastructure, vessel calls, maritime facilities'},
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Port facilities with environmental permits'},
    {source: 'STATE_PORTS', name: 'State Port Authorities', url: 'Various', coverage: 'State-level port facility directories'},
    {source: 'AAPA', name: 'American Association of Port Authorities', url: 'https://www.aapa-ports.org/', coverage: 'Member port profiles and statistics'}
  ],
  WAREHOUSING_LOGISTICS: [
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Warehouses with environmental permits'},
    {source: 'CENSUS_CBP', name: 'Census County Business Patterns', url: 'https://www.census.gov/programs-surveys/cbp.html', coverage: 'Warehousing establishments by county'},
    {source: 'STATE_PERMITS', name: 'State Fire/Building Permits', url: 'Various', coverage: 'Large warehouse permits and inspections'},
    {source: 'FMCSA', name: 'FMCSA Carrier/Shipper Data', url: 'https://www.fmcsa.dot.gov/safety/data', coverage: 'Motor carrier facilities and terminals'}
  ],
  AIRLINE_OPERATIONS: [
    {source: 'DOT_BTS', name: 'DOT Bureau of Transportation Statistics', url: 'https://www.bts.gov/', coverage: 'Airline operations, airports, routes'},
    {source: 'FAA_AIRPORTS', name: 'FAA Airport Data', url: 'https://www.faa.gov/airports/airport_safety/airportdata_5010/', coverage: 'Airport facilities, runways, ownership'},
    {source: 'FAA_OPERATORS', name: 'FAA Air Carrier Certificates', url: 'https://www.faa.gov/licenses_certificates/airline_certification/', coverage: 'Certificated air carriers and operating authorities'},
    {source: 'SEC_EXHIBIT_21', name: 'SEC Exhibit 21 Subsidiary Lists', url: 'https://www.sec.gov/edgar', coverage: 'Airline subsidiaries and regional affiliates'}
  ],
  CHEMICAL_MANUFACTURING: [
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Chemical plants with environmental permits'},
    {source: 'EPA_TRI', name: 'EPA Toxics Release Inventory', url: 'https://www.epa.gov/toxics-release-inventory-tri-program', coverage: 'Chemical releases and waste management'},
    {source: 'EPA_RMP', name: 'EPA Risk Management Plan', url: 'https://www.epa.gov/rmp', coverage: 'Facilities with regulated substances above thresholds'},
    {source: 'OSHA_PSM', name: 'OSHA Process Safety Management', url: 'https://www.osha.gov/process-safety-management', coverage: 'Covered chemical processes'},
    {source: 'STATE_PERMITS', name: 'State Chemical Permits', url: 'Various', coverage: 'State-level chemical facility permits'}
  ],
  PIPELINE: [
    {source: 'PHMSA', name: 'PHMSA Pipeline Data', url: 'https://www.phmsa.dot.gov/data', coverage: 'Gas and hazardous liquid pipeline operators, mileage'},
    {source: 'FERC', name: 'FERC Pipeline Certificates', url: 'https://www.ferc.gov/industries-data', coverage: 'Interstate pipeline certificates and maps'},
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Pipeline facilities with environmental permits'},
    {source: 'STATE_PERMITS', name: 'State Pipeline Permits', url: 'Various', coverage: 'Intrastate pipeline permits and safety'}
  ],
  RAIL_YARDS: [
    {source: 'FRA', name: 'Federal Railroad Administration', url: 'https://railroads.dot.gov/', coverage: 'Rail yard locations, safety data'},
    {source: 'STB', name: 'Surface Transportation Board', url: 'https://www.stb.gov/', coverage: 'Rail line ownership, abandonments, construction'},
    {source: 'EPA_FRS', name: 'EPA Facility Registry Service', url: 'https://www.epa.gov/frs', coverage: 'Rail yards with environmental permits'},
    {source: 'STATE_PERMITS', name: 'State Rail Permits', url: 'Various', coverage: 'State-level rail facility permits'}
  ]
};

export function getSectorRegistries(sector) {
  if (!VALID_SECTORS.has(sector)) throw fail(`Invalid sector: ${sector}`);
  return copy(SEED_REGISTRIES[sector] || []);
}

export function getAllRegistries() {
  const all = {};
  for (const sector of SECTORS) all[sector] = getSectorRegistries(sector);
  return all;
}

export {REGISTRY_SOURCES};

export function createFacilityApi({registry, enabled = false} = {}) {
  if (!registry) throw new TypeError('Facility registry required');
  const send = (res, status, payload) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    res.end(JSON.stringify(payload));
  };
  return async (req, res, url) => {
    if (!url.pathname.startsWith('/api/facility-registries/')) return false;
    try {
      if (!enabled) throw fail('Facility registry service not enabled', 403);
      const route = url.pathname.slice('/api/facility-registries/'.length), q = url.searchParams;
      if (req.method === 'GET' && route === 'catalog' && q.size === 0) {
        send(res, 200, {source: 'FACILITY_REGISTRIES', enabled: true, sectors: SECTORS, registries: getAllRegistries()});
        return true;
      }
      if (req.method === 'GET' && route === 'sectors' && q.size === 0) {
        send(res, 200, {sectors: SECTORS, registrySources: REGISTRY_SOURCES});
        return true;
      }
      if (req.method === 'GET' && route === 'sector' && q.has('sector')) {
        send(res, 200, {sector: q.get('sector'), registries: getSectorRegistries(q.get('sector'))});
        return true;
      }
      if (req.method === 'GET' && route === 'records' && [...q.keys()].every(k => ['sector', 'registry_source', 'facility_status', 'ownership_verification', 'sec_cik', 'operator_legal_entity', 'limit', 'offset'].includes(k))) {
        send(res, 200, await registry.list({
          sector: q.get('sector'),
          registry_source: q.get('registry_source'),
          facility_status: q.get('facility_status'),
          ownership_verification: q.get('ownership_verification'),
          sec_cik: q.get('sec_cik'),
          operator_legal_entity: q.get('operator_legal_entity'),
          limit: q.has('limit') ? Number(q.get('limit')) : 100,
          offset: q.has('offset') ? Number(q.get('offset')) : 0
        }));
        return true;
      }
      if (req.method === 'GET' && route === 'record' && q.has('facility_id')) {
        send(res, 200, await registry.get(q.get('facility_id')));
        return true;
      }
      if (req.method === 'GET' && route === 'by-sector' && q.has('sector')) {
        send(res, 200, await registry.bySector(q.get('sector')));
        return true;
      }
      if (req.method === 'GET' && route === 'by-cik' && q.has('sec_cik')) {
        send(res, 200, await registry.bySecCik(q.get('sec_cik')));
        return true;
      }
      if (req.method === 'GET' && route === 'nearby' && q.has('latitude') && q.has('longitude')) {
        send(res, 200, await registry.nearby(
          Number(q.get('latitude')),
          Number(q.get('longitude')),
          q.has('radiusKm') ? Number(q.get('radiusKm')) : 50,
          {sector: q.get('sector')}
        ));
        return true;
      }
      if (req.method === 'POST' && route === 'upsert' && q.size === 0) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const record = JSON.parse(body);
        send(res, 201, await registry.upsert(record));
        return true;
      }
      if (req.method === 'POST' && route === 'bulk-upsert' && q.size === 0) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 500000) throw fail('Payload too large', 413);
        }
        const {records} = JSON.parse(body);
        send(res, 201, await registry.bulkUpsert(records));
        return true;
      }
      if (req.method === 'GET' && route === 'integrity' && q.size === 0) {
        send(res, 200, await registry.integrity());
        return true;
      }
      throw fail('Unknown or unsupported facility registry endpoint', 404);
    } catch (e) {
      send(res, [400, 403, 404, 409, 413, 502, 503].includes(e.status) ? e.status : 502, {error: e.status ? e.message : 'Facility registry service unavailable'});
    }
    return true;
  };
}