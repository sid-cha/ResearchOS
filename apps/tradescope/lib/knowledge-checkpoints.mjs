/**
 * EVT-008: Reproducible Historical Knowledge Checkpoints
 * Persist: originally seen source bytes/hash, timezone, issue/revision clock,
 * eligible dataset versions and parameterized cutoff.
 * Identical repeatable as-of replay with archived evidence (not just document-day filtering).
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

const CHECKPOINT_SCHEMA_VERSION = 1;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024; // 10MB per source artifact
const MAX_CHECKPOINT_BYTES = 50 * 1024 * 1024; // 50MB per checkpoint

function validateCheckpoint(checkpoint) {
  if (!checkpoint || typeof checkpoint !== 'object') throw fail('Checkpoint must be an object');
  if (checkpoint.schemaVersion !== CHECKPOINT_SCHEMA_VERSION) throw fail('Invalid checkpoint schema version');
  if (!checkpoint.id || typeof checkpoint.id !== 'string') throw fail('Checkpoint id required');
  if (!validDay(checkpoint.cutoff_date)) throw fail('cutoff_date must be a valid YYYY-MM-DD date');
  if (!validInstant(checkpoint.created_at)) throw fail('created_at must be a valid ISO instant');
  if (!Array.isArray(checkpoint.sources)) throw fail('sources must be an array');
  if (!Array.isArray(checkpoint.dataset_versions)) throw fail('dataset_versions must be an array');
  if (!checkpoint.parameters || typeof checkpoint.parameters !== 'object') throw fail('parameters must be an object');
  if (!validHash(checkpoint.content_hash)) throw fail('content_hash must be a valid SHA-256 hex digest');

  for (const source of checkpoint.sources) {
    if (!source || typeof source !== 'object') throw fail('Each source must be an object');
    if (!source.id || typeof source.id !== 'string') throw fail('source.id required');
    if (!source.type || !['OFFICIAL_DOCUMENT', 'API_RESPONSE', 'WEB_PAGE', 'DATA_FEED'].includes(source.type)) {
      throw fail('source.type must be one of: OFFICIAL_DOCUMENT, API_RESPONSE, WEB_PAGE, DATA_FEED');
    }
    if (!validHash(source.content_hash)) throw fail('source.content_hash must be a valid SHA-256 hex digest');
    if (!validInstant(source.retrieved_at)) throw fail('source.retrieved_at must be a valid ISO instant');
    if (source.issue_date && !validDay(source.issue_date)) throw fail('source.issue_date must be a valid YYYY-MM-DD date');
    if (source.revision_date && !validDay(source.revision_date)) throw fail('source.revision_date must be a valid YYYY-MM-DD date');
    if (source.timezone && typeof source.timezone !== 'string') throw fail('source.timezone must be a string');
    if (source.size_bytes !== undefined && (!Number.isInteger(source.size_bytes) || source.size_bytes < 0 || source.size_bytes > MAX_SOURCE_BYTES)) {
      throw fail('source.size_bytes must be an integer 0-10MB');
    }
  }

  for (const dv of checkpoint.dataset_versions) {
    if (!dv || typeof dv !== 'object') throw fail('Each dataset version must be an object');
    if (!dv.name || typeof dv.name !== 'string') throw fail('dataset_versions[].name required');
    if (!dv.version || typeof dv.version !== 'string') throw fail('dataset_versions[].version required');
    if (dv.retrieved_at && !validInstant(dv.retrieved_at)) throw fail('dataset_versions[].retrieved_at must be a valid ISO instant');
  }

  const allowedParams = new Set(['timezone', 'dedupe_window_ms', 'clustering_config', 'corroboration_config', 'precursor_config']);
  for (const key of Object.keys(checkpoint.parameters)) {
    if (!allowedParams.has(key)) throw fail(`Unknown parameter: ${key}`);
  }
}

export function createCheckpoint(input, {now = () => new Date()} = {}) {
  const sources = (input.sources || []).map(s => ({
    id: s.id,
    type: s.type,
    content_hash: s.content_hash,
    retrieved_at: s.retrieved_at,
    issue_date: s.issue_date || null,
    revision_date: s.revision_date || null,
    timezone: s.timezone || 'UTC',
    size_bytes: s.size_bytes || 0,
    url: s.url || null
  }));

  const datasetVersions = (input.dataset_versions || []).map(dv => ({
    name: dv.name,
    version: dv.version,
    retrieved_at: dv.retrieved_at || now().toISOString()
  }));

  const parameters = {
    timezone: input.parameters?.timezone || 'UTC',
    dedupe_window_ms: input.parameters?.dedupe_window_ms || 86400000,
    clustering_config: input.parameters?.clustering_config || {},
    corroboration_config: input.parameters?.corroboration_config || {},
    precursor_config: input.parameters?.precursor_config || {}
  };

  const contentHash = sha({
    cutoff_date: input.cutoff_date,
    sources: sources.map(s => ({id: s.id, content_hash: s.content_hash, retrieved_at: s.retrieved_at})),
    dataset_versions: datasetVersions.map(dv => ({name: dv.name, version: dv.version})),
    parameters
  });

  const checkpoint = {
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    id: input.id || `checkpoint-${contentHash.slice(0, 16)}`,
    cutoff_date: input.cutoff_date,
    sources,
    dataset_versions: datasetVersions,
    parameters,
    content_hash: contentHash,
    created_at: now().toISOString(),
    notes: input.notes || ''
  };

  validateCheckpoint(checkpoint);
  return checkpoint;
}

export function verifyCheckpointIntegrity(checkpoint, sourceArtifacts) {
  if (!Array.isArray(sourceArtifacts)) throw fail('sourceArtifacts must be an array');
  const issues = [];

  for (const source of checkpoint.sources) {
    const artifact = sourceArtifacts.find(a => a.id === source.id);
    if (!artifact) {
      issues.push({type: 'MISSING_ARTIFACT', source_id: source.id, severity: 'CRITICAL'});
      continue;
    }
    const computedHash = createHash('sha256').update(artifact.content, 'utf8').digest('hex');
    if (computedHash !== source.content_hash) {
      issues.push({type: 'HASH_MISMATCH', source_id: source.id, expected: source.content_hash, actual: computedHash, severity: 'CRITICAL'});
    }
    if (artifact.size_bytes !== source.size_bytes) {
      issues.push({type: 'SIZE_MISMATCH', source_id: source.id, expected: source.size_bytes, actual: artifact.size_bytes, severity: 'HIGH'});
    }
  }

  const computedContentHash = sha({
    cutoff_date: checkpoint.cutoff_date,
    sources: checkpoint.sources.map(s => ({id: s.id, content_hash: s.content_hash, retrieved_at: s.retrieved_at})),
    dataset_versions: checkpoint.dataset_versions.map(dv => ({name: dv.name, version: dv.version})),
    parameters: checkpoint.parameters
  });

  if (computedContentHash !== checkpoint.content_hash) {
    issues.push({type: 'CONTENT_HASH_MISMATCH', expected: checkpoint.content_hash, actual: computedContentHash, severity: 'CRITICAL'});
  }

  return {
    valid: issues.filter(i => i.severity === 'CRITICAL').length === 0,
    issues,
    verified_at: new Date().toISOString()
  };
}

export function createCheckpointStore({filename, now = () => new Date(), maxCheckpoints = 500} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('Checkpoint store filename required');
  let serial = Promise.resolve();
  const work = fn => { const t = serial.then(fn); serial = t.catch(() => {}); return t; };

  async function read() {
    try {
      const data = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.checkpoints)) throw fail('Invalid checkpoint store schema');
      for (const c of data.checkpoints) validateCheckpoint(c);
      return data;
    } catch (e) {
      if (e.code === 'ENOENT') return {version: 1, checkpoints: []};
      throw fail('Checkpoint store unreadable', 409);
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
    async list({limit = 100, offset = 0} = {}) {
      return work(async () => {
        const db = await read();
        const results = db.checkpoints.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
        return {checkpoints: results.slice(offset, offset + limit), total: results.length};
      });
    },

    async get(id) {
      return work(async () => {
        const db = await read();
        const checkpoint = db.checkpoints.find(c => c.id === id);
        if (!checkpoint) throw fail('Checkpoint not found', 404);
        return copy(checkpoint);
      });
    },

    async save(checkpoint) {
      return work(async () => {
        validateCheckpoint(checkpoint);
        const db = await read();
        if (db.checkpoints.length >= maxCheckpoints) throw fail('Checkpoint store capacity reached', 409);
        const idx = db.checkpoints.findIndex(c => c.id === checkpoint.id);
        if (idx >= 0) db.checkpoints[idx] = checkpoint;
        else db.checkpoints.push(checkpoint);
        await write(db);
        return copy(checkpoint);
      });
    },

    async verify(id, sourceArtifacts) {
      return work(async () => {
        const db = await read();
        const checkpoint = db.checkpoints.find(c => c.id === id);
        if (!checkpoint) throw fail('Checkpoint not found', 404);
        return verifyCheckpointIntegrity(checkpoint, sourceArtifacts);
      });
    },

    async replay(id, queryFn) {
      return work(async () => {
        const db = await read();
        const checkpoint = db.checkpoints.find(c => c.id === id);
        if (!checkpoint) throw fail('Checkpoint not found', 404);
        if (typeof queryFn !== 'function') throw fail('queryFn must be a function');
        return await queryFn(checkpoint);
      });
    },

    async integrity() {
      return work(async () => {
        const db = await read();
        return {checkpointCount: db.checkpoints.length, integrity: 'CHECKPOINT_STORE_VALID'};
      });
    }
  };
}

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export function createCheckpointApi({store, enabled = false} = {}) {
  if (!store) throw new TypeError('Checkpoint store required');
  const send = (res, status, payload) => {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
    res.end(JSON.stringify(payload));
  };
  return async (req, res, url) => {
    if (!url.pathname.startsWith('/api/knowledge-checkpoint/')) return false;
    try {
      if (!enabled) throw fail('Checkpoint service not enabled', 403);
      const route = url.pathname.slice('/api/knowledge-checkpoint/'.length), q = url.searchParams;
      if (req.method === 'GET' && route === 'catalog' && q.size === 0) {
        send(res, 200, {source: 'KNOWLEDGE_CHECKPOINT_STORE', enabled: true, schemaVersion: CHECKPOINT_SCHEMA_VERSION});
        return true;
      }
      if (req.method === 'GET' && route === 'checkpoints' && [...q.keys()].every(k => ['limit', 'offset'].includes(k))) {
        send(res, 200, await store.list({
          limit: q.has('limit') ? Number(q.get('limit')) : 100,
          offset: q.has('offset') ? Number(q.get('offset')) : 0
        }));
        return true;
      }
      if (req.method === 'GET' && route === 'checkpoint' && q.has('id')) {
        send(res, 200, await store.get(q.get('id')));
        return true;
      }
      if (req.method === 'POST' && route === 'save' && q.size === 0) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > MAX_CHECKPOINT_BYTES) throw fail('Payload too large', 413);
        }
        const checkpoint = JSON.parse(body);
        send(res, 201, await store.save(checkpoint));
        return true;
      }
      if (req.method === 'POST' && route === 'verify' && q.has('id')) {
        let body = '';
        for await (const chunk of req) {
          body += chunk.toString('utf8');
          if (Buffer.byteLength(body) > MAX_CHECKPOINT_BYTES) throw fail('Payload too large', 413);
        }
        const artifacts = JSON.parse(body);
        send(res, 200, await store.verify(q.get('id'), artifacts));
        return true;
      }
      if (req.method === 'GET' && route === 'integrity' && q.size === 0) {
        send(res, 200, await store.integrity());
        return true;
      }
      throw fail('Unknown or unsupported checkpoint endpoint', 404);
    } catch (e) {
      send(res, [400, 403, 404, 409, 413, 502, 503].includes(e.status) ? e.status : 502, {error: e.status ? e.message : 'Checkpoint service unavailable'});
    }
    return true;
  };
}