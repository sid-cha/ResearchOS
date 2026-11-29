/**
 * EVT-011: Event impact and consequence persistence
 * Track realized disruptions, response/resolution timing, outcome revisions, quantifiable sector metrics by event
 * Outcome provenance distinct from early-warning input data
 * Immutable outcome records with revision history
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID, createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const HASH = /^[a-f0-9]{64}$/;
const VERSION = /^IMP-[a-f0-9-]{36}$/;
const EVENT_ID = /^(?:usgs|sec|alpaca|eonet|gdelt|faa):[A-Za-z0-9][A-Za-z0-9_.:-]{0,179}$/;

const DISRUPTION_TYPES = Object.freeze([
  'OPERATIONAL_HALT',
  'SUPPLY_CHAIN_BREAK',
  'INFRASTRUCTURE_DAMAGE',
  'REGULATORY_ACTION',
  'CYBER_INCIDENT',
  'WORKFORCE_DISRUPTION',
  'DEMAND_SHOCK',
  'LOGISTICS_FAILURE',
  'FINANCIAL_STRESS',
  'OTHER'
]);

const OUTCOME_STATUSES = Object.freeze([
  'ONGOING',
  'RESOLVED',
  'PARTIALLY_RESOLVED',
  'ESCALATED',
  'UNKNOWN'
]);

const PROVENANCE_TYPES = Object.freeze([
  'EARLY_WARNING_INPUT',
  'REALIZED_OUTCOME',
  'ANALYST_ASSESSMENT',
  'OFFICIAL_REPORT',
  'FINANCIAL_DISCLOSURE',
  'OPERATIONAL_METRIC',
  'THIRD_PARTY_VERIFICATION'
]);

function validInstant(x) {
  if (!ISO_INSTANT.test(x)) return false;
  return Number.isFinite(Date.parse(x));
}

function validHash(x) {
  return typeof x === 'string' && HASH.test(x);
}

function validEventId(x) {
  return typeof x === 'string' && EVENT_ID.test(x);
}

function boundedString(x, max = 200) {
  return typeof x === 'string' && x.trim().length > 0 && x.trim().length <= max && !/[\u0000-\u001f<>]/.test(x) ? x.trim() : null;
}

function finiteNumber(x, min = -1e12, max = 1e12) {
  return typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : null;
}

function positiveInteger(x, max = 1000000) {
  return Number.isSafeInteger(x) && x >= 0 && x <= max ? x : null;
}

function validateDisruptionType(value) {
  if (!DISRUPTION_TYPES.includes(value)) {
    throw fail(`Invalid disruption type. Must be one of: ${DISRUPTION_TYPES.join(', ')}`);
  }
  return value;
}

function validateOutcomeStatus(value) {
  if (!OUTCOME_STATUSES.includes(value)) {
    throw fail(`Invalid outcome status. Must be one of: ${OUTCOME_STATUSES.join(', ')}`);
  }
  return value;
}

function validateProvenanceType(value) {
  if (!PROVENANCE_TYPES.includes(value)) {
    throw fail(`Invalid provenance type. Must be one of: ${PROVENANCE_TYPES.join(', ')}`);
  }
  return value;
}

function validateSectorMetrics(metrics) {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) {
    throw fail('Sector metrics must be an object');
  }
  const allowedKeys = new Set([
    'revenue_impact_usd',
    'ebitda_impact_usd',
    'production_loss_units',
    'capacity_utilization_pct',
    'shipment_delay_days',
    'order_backlog_usd',
    'workforce_affected_count',
    'facility_downtime_hours',
    'inventory_days_change',
    'customer_count_impact',
    'market_share_change_bps',
    'credit_spread_change_bps'
  ]);
  const result = {};
  for (const [key, value] of Object.entries(metrics)) {
    if (!allowedKeys.has(key)) {
      throw fail(`Unknown sector metric: ${key}`);
    }
    const num = finiteNumber(value);
    if (num === null) {
      throw fail(`Sector metric ${key} must be a finite number`);
    }
    result[key] = num;
  }
  return result;
}

function validateOutcomeRevision(revision) {
  if (!revision || typeof revision !== 'object' || Array.isArray(revision)) {
    throw fail('Outcome revision must be an object');
  }
  const {timestamp, status, sector_metrics, notes, provenance} = revision;
  if (!validInstant(timestamp)) {
    throw fail('Outcome revision timestamp must be a valid ISO instant');
  }
  validateOutcomeStatus(status);
  if (sector_metrics !== undefined) {
    validateSectorMetrics(sector_metrics);
  }
  if (notes !== undefined) {
    const note = boundedString(notes, 500);
    if (note === null) throw fail('Outcome revision notes must be a bounded string');
  }
  if (provenance !== undefined) {
    validateProvenanceType(provenance);
  }
  return {
    timestamp,
    status,
    sector_metrics: sector_metrics ?? null,
    notes: notes ?? null,
    provenance: provenance ?? 'ANALYST_ASSESSMENT'
  };
}

function normalizeImpactRecord(input, {eventId, now} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw fail('Impact record must be a structured object');
  }
  const allowedKeys = new Set([
    'disruption_type',
    'response_time',
    'resolution_time',
    'outcome_status',
    'initial_sector_metrics',
    'outcome_revisions',
    'provenance',
    'source_urls',
    'analyst_notes',
    'confidence_level'
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) {
      throw fail(`Unknown impact record field: ${key}`);
    }
  }

  const disruption_type = validateDisruptionType(input.disruption_type);
  const response_time = input.response_time !== undefined ? finiteNumber(input.response_time, 0, 87600) : null;
  const resolution_time = input.resolution_time !== undefined ? finiteNumber(input.resolution_time, 0, 87600) : null;
  const outcome_status = validateOutcomeStatus(input.outcome_status ?? 'ONGOING');
  const initial_sector_metrics = input.initial_sector_metrics ? validateSectorMetrics(input.initial_sector_metrics) : {};
  const outcome_revisions = Array.isArray(input.outcome_revisions)
    ? input.outcome_revisions.slice(0, 50).map(validateOutcomeRevision)
    : [];
  const provenance = validateProvenanceType(input.provenance ?? 'REALIZED_OUTCOME');
  const source_urls = Array.isArray(input.source_urls)
    ? input.source_urls.slice(0, 10).map(u => {
        try {
          const url = new URL(u);
          if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
          return url.href;
        } catch { return null; }
      }).filter(Boolean)
    : [];
  const analyst_notes = input.analyst_notes ? boundedString(input.analyst_notes, 1000) : null;
  const confidence_level = input.confidence_level !== undefined
    ? (['LOW', 'MEDIUM', 'HIGH'].includes(input.confidence_level) ? input.confidence_level : (() => { throw fail('Confidence level must be LOW, MEDIUM, or HIGH'); })())
    : 'MEDIUM';

  const capturedAt = now().toISOString();
  const record = {
    schemaVersion: 1,
    eventId,
    disruption_type,
    response_time: response_time,
    resolution_time: resolution_time,
    outcome_status,
    initial_sector_metrics,
    outcome_revisions,
    provenance,
    source_urls,
    analyst_notes,
    confidence_level,
    capturedAt,
    firstCapturedAt: capturedAt,
    revisionCount: 1
  };

  return record;
}

export function createEventImpactStore({filename, now = () => new Date(), maxEvents = 500, maxRevisions = 5000, maxBytes = 33554432} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('An event-impact filename is required');
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1 || maxEvents > 500) throw fail('Invalid maxEvents');
  if (!Number.isSafeInteger(maxRevisions) || maxRevisions < 1 || maxRevisions > 5000) throw fail('Invalid maxRevisions');
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 33554432) throw fail('Invalid maxBytes');

  let state = null;
  let loading = null;
  let serial = Promise.resolve();

  const clock = () => {
    const value = Number(now());
    if (!Number.isFinite(value)) throw fail('Event impact store clock is invalid', 500);
    return value;
  };

  const timestamp = () => new Date(clock()).toISOString();

  const find = (document, id) => {
    if (!validEventId(id)) throw fail('Choose a valid archived event identifier');
    const result = document.events.find(item => item.id === id);
    if (!result) throw fail('Archived event not found', 404);
    return result;
  };

  function checkDocument(input) {
    if (!input || typeof input !== 'object' || input.schema !== 1 || !Array.isArray(input.events) || input.events.length > maxEvents ||
        !Number.isSafeInteger(input.lastSequence) || input.lastSequence < 0 ||
        input.lastCapturedAt !== null && !validInstant(input.lastCapturedAt)) {
      throw fail('Event impact store has an invalid schema', 500);
    }
    if (input.lastSequence !== input.events.length || Boolean(input.events.length) !== Boolean(input.lastCapturedAt)) {
      throw fail('Event impact store capture history is invalid', 500);
    }
    let total = 0;
    const ids = new Set();
    const sequences = new Set();
    const revisionIds = new Set();

    const events = input.events.map(entry => {
      if (!entry || typeof entry !== 'object' || !validEventId(entry.id) || ids.has(entry.id) ||
          !Number.isSafeInteger(entry.sequence) || entry.sequence < 1 || entry.sequence > input.lastSequence ||
          sequences.has(entry.sequence) || !validInstant(entry.firstCapturedAt) ||
          !validInstant(entry.lastCapturedAt) || !Array.isArray(entry.revisions) || !entry.revisions.length) {
        throw fail('Event impact store record has an invalid schema', 500);
      }
      ids.add(entry.id);
      sequences.add(entry.sequence);
      let previous = null;
      const revisions = entry.revisions.map((revision, index) => {
        if (!revision || typeof revision !== 'object' || !VERSION.test(revision.id) || revisionIds.has(revision.id) ||
            revision.eventId !== entry.id || revision.version !== index + 1 ||
            !validInstant(revision.capturedAt) || !validHash(revision.contentHash) ||
            typeof revision.provenance !== 'string' || !PROVENANCE_TYPES.includes(revision.provenance)) {
          throw fail('Event impact store revision has an invalid schema', 500);
        }
        const event = revision.event;
        if (event.eventId !== entry.id || sha(event) !== revision.contentHash ||
            previous && Date.parse(revision.capturedAt) < Date.parse(previous.capturedAt) ||
            previous?.contentHash === revision.contentHash) {
          throw fail('Event impact store revision evidence is invalid', 500);
        }
        revisionIds.add(revision.id);
        previous = {
          id: revision.id,
          eventId: entry.id,
          version: index + 1,
          contentHash: revision.contentHash,
          capturedAt: revision.capturedAt,
          event,
          provenance: revision.provenance,
          changeKind: index === 0 ? 'first_capture' : 'outcome_revised',
          changedFields: previous ? Object.keys(event).filter(key => JSON.stringify(previous.event[key]) !== JSON.stringify(event[key])) : Object.keys(event)
        };
        return previous;
      });
      if (entry.firstCapturedAt !== revisions[0].capturedAt ||
          Date.parse(entry.lastCapturedAt) < Date.parse(revisions.at(-1).capturedAt) ||
          Date.parse(entry.lastCapturedAt) > Date.parse(input.lastCapturedAt)) {
        throw fail('Event impact store observation times are invalid', 500);
      }
      total += revisions.length;
      return {id: entry.id, sequence: entry.sequence, firstCapturedAt: entry.firstCapturedAt, lastCapturedAt: entry.lastCapturedAt, revisions};
    });
    if (total > maxRevisions || input.revisionCount !== total || events.length === 0 && input.lastSequence !== 0) {
      throw fail('Event impact store capacity or revision count is invalid', 500);
    }
    return {schema: 1, lastSequence: input.lastSequence, lastCapturedAt: input.lastCapturedAt, revisionCount: total, events};
  }

  async function load() {
    if (state) return state;
    if (!loading) loading = (async () => {
      try {
        const information = await fs.stat(filename);
        if (information.size > maxBytes) throw fail('Event impact store exceeds its configured byte limit', 500);
        state = checkDocument(JSON.parse(await fs.readFile(filename, 'utf8')));
      } catch (error) {
        if (error.code === 'ENOENT') state = {schema: 1, lastSequence: 0, lastCapturedAt: null, revisionCount: 0, events: []};
        else if (error.status === 500) throw error;
        else throw fail('Event impact store could not be read safely', 500);
      }
      return state;
    })().catch(error => { loading = null; throw error; });
    return loading;
  }

  async function save(document) {
    const contents = JSON.stringify(document, null, 2) + '\n';
    if (Buffer.byteLength(contents) > maxBytes) throw fail('Event impact store is full; export or migrate it before capturing more evidence', 409);
    const temporary = `${filename}.${randomUUID()}.tmp`;
    try {
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      await fs.writeFile(temporary, contents, {encoding: 'utf8', flag: 'wx', mode: 0o600});
      await fs.rename(temporary, filename);
    } catch {
      throw fail('Event impact store could not be saved safely', 500);
    } finally {
      await fs.rm(temporary, {force: true}).catch(() => {});
    }
  }

  const write = operation => {
    const pending = serial.then(async () => {
      await load();
      const candidate = copy(state);
      const result = operation(candidate);
      await save(candidate);
      state = candidate;
      return copy(result);
    });
    serial = pending.catch(() => {});
    return pending;
  };

  const read = async operation => {
    await serial;
    await load();
    return copy(operation(state));
  };

  function append(document, input, capturedAt) {
    if (!input || typeof input !== 'object' || !input.eventId) throw fail('Send an impact record with eventId');
    const eventId = input.eventId;
    if (!validEventId(eventId)) throw fail('Choose a valid archived event identifier');
    const record = normalizeImpactRecord(input, {eventId, now});
    const digest = sha(record);
    let entry = document.events.find(item => item.id === eventId);
    let action = 'revised';
    if (!entry) {
      if (document.events.length >= maxEvents) throw fail('Event impact store event capacity reached; export or migrate before adding events', 409);
      entry = {id: eventId, sequence: ++document.lastSequence, firstCapturedAt: capturedAt, lastCapturedAt: capturedAt, revisions: []};
      document.events.push(entry);
      action = 'created';
    }
    entry.lastCapturedAt = capturedAt;
    const latest = entry.revisions.at(-1);
    if (latest?.contentHash === digest) return {action: 'observed', eventId, revision: latest};
    if (document.revisionCount >= maxRevisions) throw fail('Event impact store revision capacity reached; export or migrate before adding revisions', 409);
    const revision = {
      id: `IMP-${randomUUID()}`,
      eventId,
      version: entry.revisions.length + 1,
      contentHash: digest,
      capturedAt,
      event: record,
      provenance: record.provenance,
      changeKind: latest ? 'outcome_revised' : 'first_capture',
      changedFields: latest ? Object.keys(record).filter(key => JSON.stringify(latest.event[key]) !== JSON.stringify(record[key])) : Object.keys(record)
    };
    entry.revisions.push(revision);
    document.revisionCount++;
    return {action, eventId, revision};
  }

  function capture(inputs) {
    return write(document => {
      const capturedAt = timestamp();
      if (document.lastCapturedAt && Date.parse(capturedAt) < Date.parse(document.lastCapturedAt)) {
        throw fail('Archive clock moved backwards; correct it before capturing more evidence', 409);
      }
      const outcomes = inputs.map(input => append(document, input, capturedAt));
      document.lastCapturedAt = capturedAt;
      return outcomes;
    });
  }

  return {
    async ingest(input) {
      return (await capture([input]))[0];
    },
    ingestBatch(inputs) {
      if (!Array.isArray(inputs) || !inputs.length || inputs.length > 200) return Promise.reject(fail('Capture between one and two hundred impact records'));
      return capture(inputs);
    },
    list({provenance, disruption_type, limit = 50, cursor} = {}) {
      if (provenance !== undefined) validateProvenanceType(provenance);
      if (disruption_type !== undefined) validateDisruptionType(disruption_type);
      limit = Math.min(Math.max(1, limit), 100);
      const scope = sha([provenance ?? null, disruption_type ?? null]);
      const before = cursor ? (() => {
        try { return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')).position; } catch { throw fail('Invalid impact store cursor'); }
      })() : null;
      return read(document => {
        const all = document.events
          .filter(entry => (provenance === undefined || entry.revisions.at(-1).event.provenance === provenance) &&
                           (disruption_type === undefined || entry.revisions.at(-1).event.disruption_type === disruption_type))
          .sort((left, right) => right.sequence - left.sequence);
        const page = all.filter(entry => before === null || entry.sequence < before);
        const selected = page.slice(0, limit);
        return {
          events: selected.map(entry => ({
            id: entry.id,
            firstCapturedAt: entry.firstCapturedAt,
            lastCapturedAt: entry.lastCapturedAt,
            revisionCount: entry.revisions.length,
            latestRevisionId: entry.revisions.at(-1).id,
            latest: entry.revisions.at(-1).event,
            ordering: 'latest_observed',
            provenanceCoverage: 'impact_observed_only'
          })),
          nextCursor: page.length > limit ? Buffer.from(JSON.stringify({kind: 'events', scope, position: selected.at(-1).sequence})).toString('base64url') : null,
          total: all.length,
          coverage: {events: document.events.length, revisions: document.revisionCount, maxEvents, maxRevisions, maxBytes, retention: 'bounded_append_only_no_silent_eviction'}
        };
      });
    },
    get(id) {
      return read(document => {
        const entry = find(document, id);
        return {
          id: entry.id,
          firstCapturedAt: entry.firstCapturedAt,
          lastCapturedAt: entry.lastCapturedAt,
          revisionCount: entry.revisions.length,
          latestRevisionId: entry.revisions.at(-1).id,
          latest: entry.revisions.at(-1).event,
          ordering: 'latest_observed',
          provenanceCoverage: 'impact_observed_only'
        };
      });
    },
    getRevision(id, revisionId) {
      if (typeof revisionId !== 'string' || !VERSION.test(revisionId)) return Promise.reject(fail('Choose an exact archived revision identifier'));
      return read(document => {
        const entry = find(document, id);
        const revision = entry.revisions.find(item => item.id === revisionId);
        if (!revision) throw fail('Archived revision was not captured', 404);
        return {eventId: entry.id, firstCapturedAt: entry.firstCapturedAt, revision};
      });
    },
    findRevision(id, {contentHash} = {}) {
      if (typeof contentHash !== 'string' || !validHash(contentHash)) return Promise.reject(fail('Choose a valid archived content hash'));
      return read(document => {
        const entry = find(document, id);
        const revision = entry.revisions.filter(item => item.contentHash === contentHash).at(-1);
        if (!revision) throw fail('Archived content revision not found', 404);
        return revision;
      });
    },
    revisions(id, {limit = 100, cursor} = {}) {
      limit = Math.min(Math.max(1, limit), 100);
      const scope = sha(id);
      const after = cursor ? (() => {
        try { return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')).position; } catch { throw fail('Invalid impact store cursor'); }
      })() : null;
      return read(document => {
        const entry = find(document, id);
        const page = entry.revisions.filter(revision => after === null || revision.version > after);
        const selected = page.slice(0, limit);
        return {
          eventId: id,
          revisions: selected,
          nextCursor: page.length > limit ? Buffer.from(JSON.stringify({kind: 'revisions', scope, position: selected.at(-1).version})).toString('base64url') : null,
          total: entry.revisions.length,
          ordering: 'capture_then_version_ascending'
        };
      });
    },
    atCutoff(id, cutoff) {
      if (!validInstant(cutoff)) return Promise.reject(fail('Choose a full ISO archive knowledge cutoff'));
      if (Date.parse(cutoff) > clock()) return Promise.reject(fail('Archive knowledge cutoff cannot be in the future'));
      return read(document => {
        const entry = find(document, id);
        const revision = entry.revisions.filter(item => Date.parse(item.capturedAt) <= Date.parse(cutoff)).at(-1) ?? null;
        return {eventId: id, cutoff, status: revision ? 'observed' : 'not_observed', revision, firstCapturedAt: entry.firstCapturedAt, provenanceCoverage: 'impact_observed_only'};
      });
    },
    addOutcomeRevision(id, revisionInput) {
      return write(document => {
        const entry = find(document, id);
        const latest = entry.revisions.at(-1);
        const validatedRevision = validateOutcomeRevision(revisionInput);
        const newEvent = {...latest.event, ...validatedRevision, outcome_revisions: [...latest.event.outcome_revisions, validatedRevision]};
        const digest = sha(newEvent);
        if (latest.contentHash === digest) return {action: 'observed', eventId: id, revision: latest};
        if (document.revisionCount >= maxRevisions) throw fail('Event impact store revision capacity reached', 409);
        const capturedAt = timestamp();
        const revision = {
          id: `IMP-${randomUUID()}`,
          eventId: id,
          version: entry.revisions.length + 1,
          contentHash: digest,
          capturedAt,
          event: newEvent,
          provenance: validatedRevision.provenance,
          changeKind: 'outcome_revised',
          changedFields: Object.keys(newEvent).filter(key => JSON.stringify(latest.event[key]) !== JSON.stringify(newEvent[key]))
        };
        entry.revisions.push(revision);
        entry.lastCapturedAt = capturedAt;
        document.revisionCount++;
        document.lastCapturedAt = capturedAt;
        return {action: 'revised', eventId: id, revision};
      });
    }
  };
}

export const EVENT_IMPACT_SCHEMA = Object.freeze({
  disruptionTypes: DISRUPTION_TYPES,
  outcomeStatuses: OUTCOME_STATUSES,
  provenanceTypes: PROVENANCE_TYPES,
  sectorMetricKeys: [
    'revenue_impact_usd',
    'ebitda_impact_usd',
    'production_loss_units',
    'capacity_utilization_pct',
    'shipment_delay_days',
    'order_backlog_usd',
    'workforce_affected_count',
    'facility_downtime_hours',
    'inventory_days_change',
    'customer_count_impact',
    'market_share_change_bps',
    'credit_spread_change_bps'
  ]
});