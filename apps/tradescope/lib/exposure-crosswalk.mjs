/**
 * EXP-001: Verified legal-entity/issuer/facility crosswalk
 * Independently reconcile: official facility IDs (EPA FRS), permits, operator/subsidiary legal entity,
 * SEC CIK, effective ownership dates, reviewed excerpts.
 * Name similarity alone NEVER verifies ownership - require documented evidence.
 * Crosswalk schema: facility_id, operator_legal_entity, sec_cik, ownership_effective_date,
 * evidence_hash, verification_status
 */
import {createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const VERIFICATION_STATUS = Object.freeze([
  'VERIFIED',
  'UNVERIFIED',
  'CONFLICTING',
  'INSUFFICIENT_EVIDENCE'
]);

const VALID_STATUS = new Set(VERIFICATION_STATUS);

const FACILITY_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{1,179}$/;
const LEGAL_ENTITY = /^[A-Za-z0-9][A-Za-z0-9 .,'()&/_-]{1,200}$/;
const CIK = /^\d{10}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^[a-f0-9]{64}$/;

function validDay(x) {
  if (!DAY.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

function validFacilityId(x) {
  return typeof x === 'string' && FACILITY_ID.test(x);
}

function validLegalEntity(x) {
  return typeof x === 'string' && LEGAL_ENTITY.test(x);
}

function validCik(x) {
  return typeof x === 'string' && CIK.test(x);
}

function validStatus(x) {
  return VALID_STATUS.has(x);
}

function validHash(x) {
  return typeof x === 'string' && HASH.test(x);
}

function validateCrosswalkRecord(record) {
  if (!record || typeof record !== 'object') throw fail('Crosswalk record must be an object');
  const allowed = new Set([
    'facility_id', 'operator_legal_entity', 'sec_cik', 'ownership_effective_date',
    'evidence_hash', 'verification_status', 'evidence_excerpts', 'source_documents',
    'created_at', 'updated_at', 'notes'
  ]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw fail(`Unknown crosswalk field: ${key}`);
  }
  if (!validFacilityId(record.facility_id)) throw fail('facility_id must be a valid facility identifier');
  if (!validLegalEntity(record.operator_legal_entity)) throw fail('operator_legal_entity must be a valid legal entity name');
  if (!validCik(record.sec_cik)) throw fail('sec_cik must be a 10-digit SEC CIK');
  if (!validDay(record.ownership_effective_date)) throw fail('ownership_effective_date must be a valid YYYY-MM-DD date');
  if (!validHash(record.evidence_hash)) throw fail('evidence_hash must be a valid SHA-256 hex digest');
  if (!validStatus(record.verification_status)) throw fail(`verification_status must be one of: ${VERIFICATION_STATUS.join(', ')}`);
  if (record.evidence_excerpts !== undefined) {
    if (!Array.isArray(record.evidence_excerpts)) throw fail('evidence_excerpts must be an array');
    for (const excerpt of record.evidence_excerpts) {
      if (typeof excerpt !== 'string' || excerpt.length > 5000) throw fail('Each evidence excerpt must be a string <= 5000 chars');
    }
  }
  if (record.source_documents !== undefined) {
    if (!Array.isArray(record.source_documents)) throw fail('source_documents must be an array');
    for (const doc of record.source_documents) {
      if (!doc || typeof doc !== 'object') throw fail('Each source document must be an object');
      if (!doc.url || typeof doc.url !== 'string') throw fail('source_documents[].url is required');
      if (!doc.document_type || !['EPA_FRS', 'SEC_EXHIBIT_21', 'STATE_PERMIT', 'SEC_FILING', 'OTHER_OFFICIAL'].includes(doc.document_type)) {
        throw fail('source_documents[].document_type must be one of: EPA_FRS, SEC_EXHIBIT_21, STATE_PERMIT, SEC_FILING, OTHER_OFFICIAL');
      }
      if (!validDay(doc.retrieved_at)) throw fail('source_documents[].retrieved_at must be a valid YYYY-MM-DD date');
      if (!validHash(doc.retrieval_hash)) throw fail('source_documents[].retrieval_hash must be a valid SHA-256 hex digest');
    }
  }
  if (record.created_at && !validDay(record.created_at)) throw fail('created_at must be a valid YYYY-MM-DD date');
  if (record.updated_at && !validDay(record.updated_at)) throw fail('updated_at must be a valid YYYY-MM-DD date');
  if (record.notes !== undefined && (typeof record.notes !== 'string' || record.notes.length > 2000)) {
    throw fail('notes must be a string <= 2000 chars');
  }
}

export function createCrosswalkRecord(input, {now = () => new Date()} = {}) {
  const evidenceHash = sha({
    facility_id: input.facility_id,
    operator_legal_entity: input.operator_legal_entity,
    sec_cik: input.sec_cik,
    ownership_effective_date: input.ownership_effective_date,
    evidence_excerpts: input.evidence_excerpts || [],
    source_documents: (input.source_documents || []).map(d => ({url: d.url, document_type: d.document_type, retrieved_at: d.retrieved_at}))
  });
  const record = {
    facility_id: input.facility_id,
    operator_legal_entity: input.operator_legal_entity,
    sec_cik: input.sec_cik,
    ownership_effective_date: input.ownership_effective_date,
    evidence_hash: evidenceHash,
    verification_status: input.verification_status || 'UNVERIFIED',
    evidence_excerpts: input.evidence_excerpts || [],
    source_documents: (input.source_documents || []).map(d => ({
      url: d.url,
      document_type: d.document_type,
      retrieved_at: d.retrieved_at,
      retrieval_hash: d.retrieval_hash || sha({url: d.url, document_type: d.document_type, retrieved_at: d.retrieved_at})
    })),
    created_at: now().toISOString().slice(0, 10),
    updated_at: now().toISOString().slice(0, 10),
    notes: input.notes || ''
  };
  validateCrosswalkRecord(record);
  return record;
}

export function updateCrosswalkRecord(existing, updates, {now = () => new Date()} = {}) {
  const merged = {...existing, ...updates, updated_at: now().toISOString().slice(0, 10)};
  if (updates.facility_id || updates.operator_legal_entity || updates.sec_cik ||
      updates.ownership_effective_date || updates.evidence_excerpts || updates.source_documents) {
    merged.evidence_hash = sha({
      facility_id: merged.facility_id,
      operator_legal_entity: merged.operator_legal_entity,
      sec_cik: merged.sec_cik,
      ownership_effective_date: merged.ownership_effective_date,
      evidence_excerpts: merged.evidence_excerpts || [],
      source_documents: (merged.source_documents || []).map(d => ({url: d.url, document_type: d.document_type, retrieved_at: d.retrieved_at}))
    });
  }
  validateCrosswalkRecord(merged);
  return merged;
}

export function verifyCrosswalkEvidence(record, {epaRecord, secRecord, statePermits} = {}) {
  const issues = [];
  const addIssue = (id, severity, message) => issues.push({id, severity, message});

  if (!epaRecord || epaRecord.status !== 'FOUND') {
    addIssue('EPA_FACILITY_NOT_FOUND', 'CRITICAL', 'EPA FRS facility record not found or not matched');
  } else {
    if (epaRecord.record && epaRecord.record.facilityName) {
      const epaName = epaRecord.record.facilityName.toLowerCase().replace(/[^a-z0-9]/g, '');
      const crosswalkName = record.operator_legal_entity.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (epaName !== crosswalkName) {
        addIssue('OPERATOR_NAME_MISMATCH', 'HIGH', `EPA facility name "${epaRecord.record.facilityName}" differs from crosswalk operator "${record.operator_legal_entity}"`);
      }
    }
  }

  if (!secRecord || secRecord.identityScope !== 'CURRENT_SEC_REGISTRANT_ONLY') {
    addIssue('SEC_CIK_NOT_VERIFIED', 'CRITICAL', 'SEC registrant record not available or not current');
  } else {
    if (secRecord.cik !== record.sec_cik) {
      addIssue('SEC_CIK_MISMATCH', 'CRITICAL', `SEC CIK ${secRecord.cik} does not match crosswalk CIK ${record.sec_cik}`);
    }
  }

  if (!record.evidence_excerpts || record.evidence_excerpts.length === 0) {
    addIssue('NO_EVIDENCE_EXCERPTS', 'HIGH', 'No source excerpts provided to support the crosswalk');
  }

  if (!record.source_documents || record.source_documents.length === 0) {
    addIssue('NO_SOURCE_DOCUMENTS', 'HIGH', 'No source documents cited for verification');
  } else {
    const hasEpa = record.source_documents.some(d => d.document_type === 'EPA_FRS');
    const hasSec = record.source_documents.some(d => d.document_type === 'SEC_EXHIBIT_21' || d.document_type === 'SEC_FILING');
    if (!hasEpa) addIssue('MISSING_EPA_SOURCE', 'MEDIUM', 'No EPA FRS source document cited');
    if (!hasSec) addIssue('MISSING_SEC_SOURCE', 'MEDIUM', 'No SEC subsidiary/ownership source document cited');
  }

  const criticalCount = issues.filter(i => i.severity === 'CRITICAL').length;
  const highCount = issues.filter(i => i.severity === 'HIGH').length;

  let verificationStatus;
  if (criticalCount > 0) verificationStatus = 'CONFLICTING';
  else if (highCount > 0) verificationStatus = 'INSUFFICIENT_EVIDENCE';
  else verificationStatus = 'VERIFIED';

  return {
    verification_status: verificationStatus,
    issues,
    evidence_complete: criticalCount === 0 && highCount === 0,
    verified_at: new Date().toISOString()
  };
}

export function createCrosswalkStore({filename, now = () => new Date(), maxRecords = 1000} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('Crosswalk store filename required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.records)) throw fail('Invalid crosswalk store schema');
      for (const r of data.records) validateCrosswalkRecord(r);
      return data;
    } catch (e) {
      if (e.code === 'ENOENT') return {version: 1, records: []};
      throw fail('Crosswalk store unreadable', 409);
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
    async list({facility_id, sec_cik, verification_status, limit = 100, offset = 0} = {}) {
      return work(async () => {
        const db = await read();
        let results = db.records;
        if (facility_id) results = results.filter(r => r.facility_id === facility_id);
        if (sec_cik) results = results.filter(r => r.sec_cik === sec_cik);
        if (verification_status) results = results.filter(r => r.verification_status === verification_status);
        results = results.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        return {records: results.slice(offset, offset + limit), total: results.length};
      });
    },

    async get(facility_id, sec_cik) {
      return work(async () => {
        const db = await read();
        const record = db.records.find(r => r.facility_id === facility_id && r.sec_cik === sec_cik);
        if (!record) throw fail('Crosswalk record not found', 404);
        return copy(record);
      });
    },

    async upsert(record) {
      return work(async () => {
        validateCrosswalkRecord(record);
        const db = await read();
        if (db.records.length >= maxRecords) throw fail('Crosswalk store capacity reached', 409);
        const idx = db.records.findIndex(r => r.facility_id === record.facility_id && r.sec_cik === record.sec_cik);
        if (idx >= 0) {
          db.records[idx] = record;
        } else {
          db.records.push(record);
        }
        await write(db);
        return copy(record);
      });
    },

    async verify(facility_id, sec_cik, {epaRecord, secRecord, statePermits} = {}) {
      return work(async () => {
        const db = await read();
        const idx = db.records.findIndex(r => r.facility_id === facility_id && r.sec_cik === sec_cik);
        if (idx < 0) throw fail('Crosswalk record not found', 404);
        const verification = verifyCrosswalkEvidence(db.records[idx], {epaRecord, secRecord, statePermits});
        const updated = updateCrosswalkRecord(db.records[idx], {verification_status: verification.verification_status}, {now});
        db.records[idx] = updated;
        await write(db);
        return {record: updated, verification};
      });
    },

    async integrity() {
      return work(async () => {
        const db = await read();
        return {recordCount: db.records.length, integrity: 'CROSSWALK_STORE_VALID'};
      });
    }
  };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export function createCrosswalkApi({store, enabled = false} = {}) {
  if (!store) throw new TypeError('Crosswalk store required');
  const send = (res, status, payload) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    res.end(JSON.stringify(payload));
  };
  return async (req, res, url) => {
    if (!url.pathname.startsWith('/api/exposure-crosswalk/')) return false;
    try {
      if (!enabled) throw fail('Crosswalk service not enabled', 403);
      const route = url.pathname.slice('/api/exposure-crosswalk/'.length), q = url.searchParams;
      if (req.method === 'GET' && route === 'catalog' && q.size === 0) {
        send(res, 200, {source: 'EXPOSURE_CROSSWALK_STORE', enabled: true, schemaVersion: 1});
        return true;
      }
      if (req.method === 'GET' && route === 'records' && [...q.keys()].every(k => ['facility_id', 'sec_cik', 'verification_status', 'limit', 'offset'].includes(k))) {
        send(res, 200, await store.list({
          facility_id: q.get('facility_id'),
          sec_cik: q.get('sec_cik'),
          verification_status: q.get('verification_status'),
          limit: q.has('limit') ? Number(q.get('limit')) : 100,
          offset: q.has('offset') ? Number(q.get('offset')) : 0
        }));
        return true;
      }
      if (req.method === 'GET' && route === 'record' && q.has('facility_id') && q.has('sec_cik')) {
        send(res, 200, await store.get(q.get('facility_id'), q.get('sec_cik')));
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
      if (req.method === 'POST' && route === 'verify' && q.has('facility_id') && q.has('sec_cik')) {
        send(res, 200, await store.verify(q.get('facility_id'), q.get('sec_cik'), {}));
        return true;
      }
      if (req.method === 'GET' && route === 'integrity' && q.size === 0) {
        send(res, 200, await store.integrity());
        return true;
      }
      throw fail('Unknown or unsupported crosswalk endpoint', 404);
    } catch (e) {
      send(res, [400, 403, 404, 409, 413, 502, 503].includes(e.status) ? e.status : 502, {error: e.status ? e.message : 'Crosswalk service unavailable'});
    }
    return true;
  };
}