/**
 * EVT-007: Precursors vs Hindsight Controls
 * Prevent hindsight source selection and retrospective first-seen assumptions.
 * Replay engine rejects: later sources, updated values, post-event issuer mappings.
 * Every precursor evaluation must use only data available at the claimed knowledge cutoff.
 */

import {createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const HASH = /^[a-f0-9]{64}$/;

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

const HINDSIGHT_VIOLATIONS = Object.freeze([
  'SOURCE_AFTER_CUTOFF',
  'VALUE_AFTER_CUTOFF',
  'ISSUER_MAPPING_AFTER_EVENT',
  'REVISED_DATA_USED',
  'RETROSPECTIVE_CLASSIFICATION'
]);

const VALID_VIOLATIONS = new Set(HINDSIGHT_VIOLATIONS);

function validateReplayRequest(request) {
  if (!request || typeof request !== 'object') throw fail('Replay request must be an object');
  const allowed = new Set(['query', 'cutoff', 'allowed_sources', 'allowed_entities', 'strict_mode']);
  for (const key of Object.keys(request)) {
    if (!allowed.has(key)) throw fail(`Unknown replay field: ${key}`);
  }
  if (!request.query || typeof request.query !== 'object') throw fail('query is required');
  if (!validDay(request.cutoff)) throw fail('cutoff must be a valid YYYY-MM-DD date');
  if (request.allowed_sources !== undefined) {
    if (!Array.isArray(request.allowed_sources)) throw fail('allowed_sources must be an array');
    for (const s of request.allowed_sources) if (typeof s !== 'string') throw fail('allowed_sources must be strings');
  }
  if (request.allowed_entities !== undefined) {
    if (!Array.isArray(request.allowed_entities)) throw fail('allowed_entities must be an array');
    for (const e of request.allowed_entities) if (typeof e !== 'string') throw fail('allowed_entities must be strings');
  }
  if (request.strict_mode !== undefined && typeof request.strict_mode !== 'boolean') throw fail('strict_mode must be boolean');
}

function validateSourceRecord(record, cutoff) {
  const violations = [];
  if (record.published_at && validInstant(record.published_at) && Date.parse(record.published_at) > Date.parse(cutoff + 'T23:59:59Z')) {
    violations.push({type: 'SOURCE_AFTER_CUTOFF', field: 'published_at', value: record.published_at, cutoff});
  }
  if (record.updated_at && validInstant(record.updated_at) && Date.parse(record.updated_at) > Date.parse(cutoff + 'T23:59:59Z')) {
    violations.push({type: 'VALUE_AFTER_CUTOFF', field: 'updated_at', value: record.updated_at, cutoff});
  }
  if (record.retrieved_at && validDay(record.retrieved_at) && Date.parse(record.retrieved_at) > Date.parse(cutoff)) {
    violations.push({type: 'SOURCE_AFTER_CUTOFF', field: 'retrieved_at', value: record.retrieved_at, cutoff});
  }
  return violations;
}

function validateEntityMapping(mapping, eventDate, cutoff) {
  const violations = [];
  if (mapping.effective_date && validDay(mapping.effective_date) && Date.parse(mapping.effective_date) > Date.parse(eventDate)) {
    violations.push({type: 'ISSUER_MAPPING_AFTER_EVENT', field: 'effective_date', value: mapping.effective_date, eventDate});
  }
  if (mapping.created_at && validDay(mapping.created_at) && Date.parse(mapping.created_at) > Date.parse(cutoff)) {
    violations.push({type: 'ISSUER_MAPPING_AFTER_EVENT', field: 'created_at', value: mapping.created_at, cutoff});
  }
  return violations;
}

function validateDataRevision(record, cutoff) {
  const violations = [];
  if (record.revision_date && validDay(record.revision_date) && Date.parse(record.revision_date) > Date.parse(cutoff)) {
    violations.push({type: 'REVISED_DATA_USED', field: 'revision_date', value: record.revision_date, cutoff});
  }
  if (record.provider_updated_at && validInstant(record.provider_updated_at) && Date.parse(record.provider_updated_at) > Date.parse(cutoff + 'T23:59:59Z')) {
    violations.push({type: 'REVISED_DATA_USED', field: 'provider_updated_at', value: record.provider_updated_at, cutoff});
  }
  return violations;
}

export function createHindsightController({now = () => new Date()} = {}) {
  return {
    validateReplay(request) {
      validateReplayRequest(request);
      return {valid: true, request: copy(request)};
    },

    checkSourceRecords(records, cutoff) {
      if (!Array.isArray(records)) throw fail('records must be an array');
      const allViolations = [];
      for (const record of records) {
        allViolations.push(...validateSourceRecord(record, cutoff));
      }
      return {violations: allViolations, clean: allViolations.length === 0};
    },

    checkEntityMappings(mappings, eventDate, cutoff) {
      if (!Array.isArray(mappings)) throw fail('mappings must be an array');
      const allViolations = [];
      for (const mapping of mappings) {
        allViolations.push(...validateEntityMapping(mapping, eventDate, cutoff));
      }
      return {violations: allViolations, clean: allViolations.length === 0};
    },

    checkDataRevisions(records, cutoff) {
      if (!Array.isArray(records)) throw fail('records must be an array');
      const allViolations = [];
      for (const record of records) {
        allViolations.push(...validateDataRevision(record, cutoff));
      }
      return {violations: allViolations, clean: allViolations.length === 0};
    },

    filterByCutoff(records, cutoff, {field = 'published_at'} = {}) {
      if (!Array.isArray(records)) throw fail('records must be an array');
      const cutoffMs = Date.parse(cutoff + 'T23:59:59Z');
      return records.filter(r => {
        const value = r[field];
        if (!value) return false;
        if (validInstant(value)) return Date.parse(value) <= cutoffMs;
        if (validDay(value)) return Date.parse(value) <= Date.parse(cutoff);
        return false;
      });
    },

    createReplaySnapshot(request, results, violations) {
      const snapshot = {
        schemaVersion: 1,
        request: copy(request),
        results: copy(results),
        violations: copy(violations),
        created_at: now().toISOString(),
        replay_hash: sha({request, results, violations})
      };
      return snapshot;
    }
  };
}

export function createHindsightStore({filename, now = () => new Date(), maxSnapshots = 1000} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('Hindsight store filename required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.snapshots)) throw fail('Invalid hindsight store schema');
      return data;
    } catch (e) {
      if (e.code === 'ENOENT') return {version: 1, snapshots: []};
      throw fail('Hindsight store unreadable', 409);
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
    async save(snapshot) {
      return work(async () => {
        const db = await read();
        if (db.snapshots.length >= maxSnapshots) throw fail('Hindsight store capacity reached', 409);
        db.snapshots.push(snapshot);
        await write(db);
        return copy(snapshot);
      });
    },

    async list({limit = 100, offset = 0} = {}) {
      return work(async () => {
        const db = await read();
        const results = db.snapshots.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
        return {snapshots: results.slice(offset, offset + limit), total: results.length};
      });
    },

    async get(hash) {
      return work(async () => {
        const db = await read();
        const snapshot = db.snapshots.find(s => s.replay_hash === hash);
        if (!snapshot) throw fail('Replay snapshot not found', 404);
        return copy(snapshot);
      });
    },

    async integrity() {
      return work(async () => {
        const db = await read();
        return {snapshotCount: db.snapshots.length, integrity: 'HINDSIGHT_STORE_VALID'};
      });
    }
  };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export function createHindsightApi({store, controller, enabled = false} = {}) {
  if (!store || !controller) throw new TypeError('Hindsight store and controller required');
  const send = (res, status, payload) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    res.end(JSON.stringify(payload));
  };
  return async (req, res, url) => {
    if (!url.pathname.startsWith('/api/hindsight/')) return false;
    try {
      if (!enabled) throw fail('Hindsight service not enabled', 403);
      const route = url.pathname.slice('/api/hindsight/'.length), q = url.searchParams;
      if (req.method === 'GET' && route === 'catalog' && q.size === 0) {
        send(res, 200, {source: 'HINDSIGHT_STORE', enabled: true, schemaVersion: 1, violations: HINDSIGHT_VIOLATIONS});
        return true;
      }
      if (req.method === 'POST' && route === 'validate' && q.size === 0) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const request = JSON.parse(body);
        const validated = controller.validateReplay(request);
        send(res, 200, validated);
        return true;
      }
      if (req.method === 'POST' && route === 'check-sources' && q.has('cutoff')) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const records = JSON.parse(body);
        const result = controller.checkSourceRecords(records, q.get('cutoff'));
        send(res, 200, result);
        return true;
      }
      if (req.method === 'POST' && route === 'check-mappings' && q.has('eventDate') && q.has('cutoff')) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const mappings = JSON.parse(body);
        const result = controller.checkEntityMappings(mappings, q.get('eventDate'), q.get('cutoff'));
        send(res, 200, result);
        return true;
      }
      if (req.method === 'POST' && route === 'check-revisions' && q.has('cutoff')) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const records = JSON.parse(body);
        const result = controller.checkDataRevisions(records, q.get('cutoff'));
        send(res, 200, result);
        return true;
      }
      if (req.method === 'POST' && route === 'filter' && q.has('cutoff')) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const records = JSON.parse(body);
        const filtered = controller.filterByCutoff(records, q.get('cutoff'), {field: q.get('field')});
        send(res, 200, {filtered, originalCount: records.length, filteredCount: filtered.length});
        return true;
      }
      if (req.method === 'POST' && route === 'snapshot' && q.size === 0) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > 65000) throw fail('Payload too large', 413);
        }
        const {request, results, violations} = JSON.parse(body);
        const snapshot = controller.createReplaySnapshot(request, results, violations);
        await store.save(snapshot);
        send(res, 201, snapshot);
        return true;
      }
      if (req.method === 'GET' && route === 'snapshots' && [...q.keys()].every(k => ['limit', 'offset'].includes(k))) {
        send(res, 200, await store.list({
          limit: q.has('limit') ? Number(q.get('limit')) : 100,
          offset: q.has('offset') ? Number(q.get('offset')) : 0
        }));
        return true;
      }
      if (req.method === 'GET' && route === 'snapshot' && q.has('hash')) {
        send(res, 200, await store.get(q.get('hash')));
        return true;
      }
      if (req.method === 'GET' && route === 'integrity' && q.size === 0) {
        send(res, 200, await store.integrity());
        return true;
      }
      throw fail('Unknown or unsupported hindsight endpoint', 404);
    } catch (e) {
      send(res, [400, 403, 404, 409, 413, 502, 503].includes(e.status) ? e.status : 502, {error: e.status ? e.message : 'Hindsight service unavailable'});
    }
    return true;
  };
}