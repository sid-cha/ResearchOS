/**
 * EVT-006: Precursor Intelligence Engine
 * Mine dated infrastructure audits, agency risk reports, recurring outages,
 * climate anomalies and financial stress warnings.
 * Each precursor must have: explicit lead time, hypothesis, falsifiable trigger,
 * publication provenance, false positive risk.
 */

import {createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const PRECURSOR_SOURCES = Object.freeze([
  'FAA_SAFETY_AUDIT',
  'NTSB_REPORT',
  'USGS_HAZARD_ASSESSMENT',
  'NOAA_CLIMATE_OUTLOOK',
  'SEC_RISK_FACTORS',
  'EPA_INSPECTION',
  'FERC_FILING',
  'PHMSA_INCIDENT',
  'CISA_ADVISORY',
  'OTHER_OFFICIAL'
]);

const PRECURSOR_CATEGORIES = Object.freeze([
  'INFRASTRUCTURE_DEGRADATION',
  'REGULATORY_NONCOMPLIANCE',
  'RECURRING_OUTAGE_PATTERN',
  'CLIMATE_ANOMALY',
  'FINANCIAL_STRESS',
  'CYBER_VULNERABILITY',
  'SUPPLY_CHAIN_STRESS',
  'WORKFORCE_SHORTAGE'
]);

const VALID_SOURCES = new Set(PRECURSOR_SOURCES);
const VALID_CATEGORIES = new Set(PRECURSOR_CATEGORIES);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{1,179}$/;

function validDay(x) {
  if (!DAY.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

function validInstant(x) {
  if (!ISO_INSTANT.test(x)) return false;
  return Number.isFinite(Date.parse(x));
}

function validHash(x) {
  return typeof x === 'string' && HASH.test(x);
}

function validId(x) {
  return typeof x === 'string' && ID.test(x);
}

function validatePrecursor(record) {
  if (!record || typeof record !== 'object') throw fail('Precursor record must be an object');
  const allowed = new Set([
    'id', 'source', 'category', 'title', 'description', 'publication_date',
    'knowledge_cutoff', 'lead_time_days', 'hypothesis', 'falsifiable_trigger',
    'false_positive_risk', 'affected_entities', 'evidence_hash',
    'source_document_url', 'source_document_hash', 'retrieval_date',
    'created_at', 'updated_at', 'notes'
  ]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw fail(`Unknown precursor field: ${key}`);
  }
  if (!validId(record.id)) throw fail('id must be a valid identifier');
  if (!VALID_SOURCES.has(record.source)) throw fail(`source must be one of: ${PRECURSOR_SOURCES.join(', ')}`);
  if (!VALID_CATEGORIES.has(record.category)) throw fail(`category must be one of: ${PRECURSOR_CATEGORIES.join(', ')}`);
  if (!record.title || typeof record.title !== 'string' || record.title.length > 500) throw fail('title must be a string <= 500 chars');
  if (!record.description || typeof record.description !== 'string' || record.description.length > 5000) throw fail('description must be a string <= 5000 chars');
  if (!validDay(record.publication_date)) throw fail('publication_date must be a valid YYYY-MM-DD date');
  if (!validDay(record.knowledge_cutoff)) throw fail('knowledge_cutoff must be a valid YYYY-MM-DD date');
  if (Date.parse(record.knowledge_cutoff) < Date.parse(record.publication_date)) throw fail('knowledge_cutoff cannot be before publication_date');
  if (!Number.isInteger(record.lead_time_days) || record.lead_time_days < 0 || record.lead_time_days > 3650) throw fail('lead_time_days must be an integer 0-3650');
  if (!record.hypothesis || typeof record.hypothesis !== 'string' || record.hypothesis.length > 2000) throw fail('hypothesis must be a string <= 2000 chars');
  if (!record.falsifiable_trigger || typeof record.falsifiable_trigger !== 'string' || record.falsifiable_trigger.length > 2000) throw fail('falsifiable_trigger must be a string <= 2000 chars');
  if (typeof record.false_positive_risk !== 'number' || record.false_positive_risk < 0 || record.false_positive_risk > 1) throw fail('false_positive_risk must be a number 0-1');
  if (!Array.isArray(record.affected_entities) || record.affected_entities.length > 100) throw fail('affected_entities must be an array of at most 100 entities');
  for (const entity of record.affected_entities) {
    if (!entity || typeof entity !== 'object') throw fail('Each affected entity must be an object');
    if (!entity.type || !['FACILITY', 'ISSUER', 'SECTOR', 'REGION', 'COMMODITY'].includes(entity.type)) throw fail('entity.type must be one of: FACILITY, ISSUER, SECTOR, REGION, COMMODITY');
    if (!entity.identifier || typeof entity.identifier !== 'string' || entity.identifier.length > 100) throw fail('entity.identifier must be a string <= 100 chars');
  }
  if (!validHash(record.evidence_hash)) throw fail('evidence_hash must be a valid SHA-256 hex digest');
  if (!record.source_document_url || typeof record.source_document_url !== 'string') throw fail('source_document_url is required');
  if (!validHash(record.source_document_hash)) throw fail('source_document_hash must be a valid SHA-256 hex digest');
  if (!validDay(record.retrieval_date)) throw fail('retrieval_date must be a valid YYYY-MM-DD date');
  if (record.created_at && !validDay(record.created_at)) throw fail('created_at must be a valid YYYY-MM-DD date');
  if (record.updated_at && !validDay(record.updated_at)) throw fail('updated_at must be a valid YYYY-MM-DD date');
  if (record.notes !== undefined && (typeof record.notes !== 'string' || record.notes.length > 2000)) throw fail('notes must be a string <= 2000 chars');
}

export function createPrecursor(input, {now = () => new Date()} = {}) {
  const evidenceHash = sha({
    source: input.source,
    category: input.category,
    title: input.title,
    description: input.description,
    publication_date: input.publication_date,
    knowledge_cutoff: input.knowledge_cutoff,
    lead_time_days: input.lead_time_days,
    hypothesis: input.hypothesis,
    falsifiable_trigger: input.falsifiable_trigger,
    false_positive_risk: input.false_positive_risk,
    affected_entities: input.affected_entities || [],
    source_document_url: input.source_document_url,
    source_document_hash: input.source_document_hash
  });
  const record = {
    id: input.id || `precursor-${sha(input).slice(0, 16)}`,
    source: input.source,
    category: input.category,
    title: input.title,
    description: input.description,
    publication_date: input.publication_date,
    knowledge_cutoff: input.knowledge_cutoff,
    lead_time_days: input.lead_time_days,
    hypothesis: input.hypothesis,
    falsifiable_trigger: input.falsifiable_trigger,
    false_positive_risk: input.false_positive_risk,
    affected_entities: input.affected_entities || [],
    evidence_hash: evidenceHash,
    source_document_url: input.source_document_url,
    source_document_hash: input.source_document_hash,
    retrieval_date: input.retrieval_date || now().toISOString().slice(0, 10),
    created_at: now().toISOString().slice(0, 10),
    updated_at: now().toISOString().slice(0, 10),
    notes: input.notes || ''
  };
  validatePrecursor(record);
  return record;
}

export function evaluatePrecursorAtCutoff(precursor, cutoffDate) {
  if (!validDay(cutoffDate)) throw fail('cutoffDate must be a valid YYYY-MM-DD date');
  const cutoff = Date.parse(cutoffDate);
  const pub = Date.parse(precursor.publication_date);
  const kc = Date.parse(precursor.knowledge_cutoff);
  if (cutoff < pub) return {eligible: false, reason: 'Publication date is after cutoff'};
  if (cutoff < kc) return {eligible: false, reason: 'Knowledge cutoff is after cutoff'};
  return {eligible: true, leadTimeRemaining: Math.max(0, precursor.lead_time_days - Math.floor((cutoff - kc) / 86400000))};
}

export function createPrecursorStore({filename, now = () => new Date(), maxRecords = 5000} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('Precursor store filename required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.records)) throw fail('Invalid precursor store schema');
      for (const r of data.records) validatePrecursor(r);
      return data;
    } catch (e) {
      if (e.code === 'ENOENT') return {version: 1, records: []};
      throw fail('Precursor store unreadable', 409);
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
    async list({source, category, eligibleAt, limit = 100, offset = 0} = {}) {
      return work(async () => {
        const db = await read();
        let results = db.records;
        if (source) results = results.filter(r => r.source === source);
        if (category) results = results.filter(r => r.category === category);
        if (eligibleAt) {
          results = results.filter(r => evaluatePrecursorAtCutoff(r, eligibleAt).eligible);
        }
        results = results.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return {records: results.slice(offset, offset + limit), total: results.length};
      });
    },

    async get(id) {
      return work(async () => {
        const db = await read();
        const record = db.records.find(r => r.id === id);
        if (!record) throw fail('Precursor not found', 404);
        return copy(record);
      });
    },

    async upsert(record) {
      return work(async () => {
        validatePrecursor(record);
        const db = await read();
        if (db.records.length >= maxRecords) throw fail('Precursor store capacity reached', 409);
        const idx = db.records.findIndex(r => r.id === record.id);
        if (idx >= 0) db.records[idx] = record;
        else db.records.push(record);
        await write(db);
        return copy(record);
      });
    },

    async evaluateAtCutoff(id, cutoffDate) {
      return work(async () => {
        const db = await read();
        const record = db.records.find(r => r.id === id);
        if (!record) throw fail('Precursor not found', 404);
        return evaluatePrecursorAtCutoff(record, cutoffDate);
      });
    },

    async integrity() {
      return work(async () => {
        const db = await read();
        return {recordCount: db.records.length, integrity: 'PRECURSOR_STORE_VALID'};
      });
    }
  };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export function createPrecursorApi({store, enabled = false} = {}) {
  if (!store) throw new TypeError('Precursor store required');
  const send = (res, status, payload) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    res.end(JSON.stringify(payload));
  };
  return async (req, res, url) => {
    if (!url.pathname.startsWith('/api/precursor/')) return false;
    try {
      if (!enabled) throw fail('Precursor service not enabled', 403);
      const route = url.pathname.slice('/api/precursor/'.length), q = url.searchParams;
      if (req.method === 'GET' && route === 'catalog' && q.size === 0) {
        send(res, 200, {source: 'PRECURSOR_STORE', enabled: true, schemaVersion: 1, sources: PRECURSOR_SOURCES, categories: PRECURSOR_CATEGORIES});
        return true;
      }
      if (req.method === 'GET' && route === 'records' && [...q.keys()].every(k => ['source', 'category', 'eligibleAt', 'limit', 'offset'].includes(k))) {
        send(res, 200, await store.list({
          source: q.get('source'),
          category: q.get('category'),
          eligibleAt: q.get('eligibleAt'),
          limit: q.has('limit') ? Number(q.get('limit')) : 100,
          offset: q.has('offset') ? Number(q.get('offset')) : 0
        }));
        return true;
      }
      if (req.method === 'GET' && route === 'record' && q.has('id')) {
        send(res, 200, await store.get(q.get('id')));
        return true;
      }
      if (req.method === 'POST' && route === 'upsert' && q.size === 0) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const record = JSON.parse(body);
        send(res, 201, await store.upsert(record));
        return true;
      }
      if (req.method === 'POST' && route === 'evaluate' && q.has('id') && q.has('cutoffDate')) {
        send(res, 200, await store.evaluateAtCutoff(q.get('id'), q.get('cutoffDate')));
        return true;
      }
      if (req.method === 'GET' && route === 'integrity' && q.size === 0) {
        send(res, 200, await store.integrity());
        return true;
      }
      throw fail('Unknown or unsupported precursor endpoint', 404);
    } catch (e) {
      send(res, [400, 403, 404, 409, 413, 502, 503].includes(e.status) ? e.status : 502, {error: e.status ? e.message : 'Precursor service unavailable'});
    }
    return true;
  };
}