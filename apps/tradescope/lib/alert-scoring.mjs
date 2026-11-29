/**
 * EVT-012: Pre-event alert scoring and feedback
 * Store alert rule version, threshold, first fired time, analyst disposition, missed events, false alarms
 * Prospective replay and no fabricated probability
 * Alert rule versioning and threshold tracking
 * Analyst disposition workflow (ACKNOWLEDGED, INVESTIGATING, RESOLVED, FALSE_POSITIVE)
 * Missed event detection and false alarm tracking
 * Prospective replay engine (no hindsight)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID, createHash} from 'node:crypto';

const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const copy = x => structuredClone(x);
const sha = x => createHash('sha256').update(JSON.stringify(x), 'utf8').digest('hex');

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const HASH = /^[a-f0-9]{64}$/;
const VERSION = /^ALR-[a-f0-9-]{36}$/;
const RULE_VERSION = /^v\d+\.\d+\.\d+$/;
const EVENT_ID = /^(?:usgs|sec|alpaca|eonet|gdelt|faa):[A-Za-z0-9][A-Za-z0-9_.:-]{0,179}$/;

const DISPOSITIONS = Object.freeze([
  'ACKNOWLEDGED',
  'INVESTIGATING',
  'RESOLVED',
  'FALSE_POSITIVE'
]);

const ALERT_SEVERITIES = Object.freeze([
  'INFO',
  'WATCH',
  'WARNING',
  'CRITICAL'
]);

const REPLAY_MODES = Object.freeze([
  'PROSPECTIVE',
  'RETROSPECTIVE_ANALYSIS_ONLY'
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

function validRuleVersion(x) {
  return typeof x === 'string' && RULE_VERSION.test(x);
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

function validateDisposition(value) {
  if (!DISPOSITIONS.includes(value)) {
    throw fail(`Invalid disposition. Must be one of: ${DISPOSITIONS.join(', ')}`);
  }
  return value;
}

function validateSeverity(value) {
  if (!ALERT_SEVERITIES.includes(value)) {
    throw fail(`Invalid severity. Must be one of: ${ALERT_SEVERITIES.join(', ')}`);
  }
  return value;
}

function validateReplayMode(value) {
  if (!REPLAY_MODES.includes(value)) {
    throw fail(`Invalid replay mode. Must be one of: ${REPLAY_MODES.join(', ')}`);
  }
  return value;
}

function validateRuleDefinition(rule) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
    throw fail('Alert rule must be a structured object');
  }
  const {id, version, name, description, threshold, conditions, severity, enabled} = rule;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9_-]{1,63}$/.test(id)) {
    throw fail('Rule id must be a valid identifier');
  }
  if (!validRuleVersion(version)) {
    throw fail('Rule version must follow semantic versioning (vX.Y.Z)');
  }
  if (!boundedString(name, 100)) throw fail('Rule name is required');
  if (description !== undefined && !boundedString(description, 500)) throw fail('Rule description must be a bounded string');
  if (threshold === undefined || !finiteNumber(threshold)) throw fail('Rule threshold must be a finite number');
  if (!Array.isArray(conditions) || conditions.length === 0 || conditions.length > 20) {
    throw fail('Rule must have 1-20 conditions');
  }
  for (const condition of conditions) {
    if (!condition || typeof condition !== 'object' || Array.isArray(condition)) throw fail('Each condition must be an object');
    if (!boundedString(condition.field, 50)) throw fail('Condition field is required');
    if (!['>', '>=', '<', '<=', '==', '!=', 'in', 'not_in'].includes(condition.operator)) {
      throw fail('Condition operator must be one of: >, >=, <, <=, ==, !=, in, not_in');
    }
    if (condition.value === undefined) throw fail('Condition value is required');
  }
  validateSeverity(severity ?? 'WATCH');
  if (enabled !== undefined && typeof enabled !== 'boolean') throw fail('Rule enabled must be boolean');
  return {
    id,
    version,
    name: name.trim(),
    description: description?.trim() ?? null,
    threshold: Number(threshold),
    conditions: conditions.map(c => ({field: c.field.trim(), operator: c.operator, value: c.value})),
    severity: severity ?? 'WATCH',
    enabled: enabled ?? true
  };
}

function normalizeAlertRecord(input, {ruleId, ruleVersion, now} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw fail('Alert record must be a structured object');
  }
  const allowedKeys = new Set([
    'event_id',
    'triggered_at',
    'trigger_value',
    'threshold',
    'severity',
    'disposition',
    'disposition_at',
    'disposition_notes',
    'analyst_id',
    'source_data_hash',
      'related_alert_ids',
      'rule_id',
      'rule_version'
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) {
      throw fail(`Unknown alert record field: ${key}`);
    }
  }

  const event_id = input.event_id ? (validEventId(input.event_id) ? input.event_id : (() => { throw fail('Invalid event_id format'); })()) : null;
  const triggered_at = validInstant(input.triggered_at) ? input.triggered_at : (() => { throw fail('triggered_at must be a valid ISO instant'); })();
  const trigger_value = finiteNumber(input.trigger_value) ?? (() => { throw fail('trigger_value must be a finite number'); })();
  const threshold = finiteNumber(input.threshold) ?? (() => { throw fail('threshold must be a finite number'); })();
  const severity = validateSeverity(input.severity ?? 'WATCH');
  const disposition = input.disposition ? validateDisposition(input.disposition) : null;
  const disposition_at = input.disposition_at ? (validInstant(input.disposition_at) ? input.disposition_at : (() => { throw fail('disposition_at must be a valid ISO instant'); })()) : null;
  const disposition_notes = input.disposition_notes ? boundedString(input.disposition_notes, 500) : null;
  const analyst_id = input.analyst_id ? boundedString(input.analyst_id, 50) : null;
  const source_data_hash = input.source_data_hash ? (validHash(input.source_data_hash) ? input.source_data_hash : (() => { throw fail('source_data_hash must be a valid SHA-256 hash'); })()) : null;
  const related_alert_ids = Array.isArray(input.related_alert_ids)
    ? input.related_alert_ids.slice(0, 10).filter(id => typeof id === 'string' && VERSION.test(id))
    : [];

  const capturedAt = now().toISOString();
  const record = {
    schemaVersion: 1,
    ruleId,
    ruleVersion,
    event_id,
    triggered_at,
    trigger_value,
    threshold,
    severity,
    disposition,
    disposition_at,
    disposition_notes,
    analyst_id,
    source_data_hash,
    related_alert_ids,
    capturedAt,
    firstCapturedAt: capturedAt,
    revisionCount: 1
  };

  return record;
}

function normalizeMissedEventRecord(input, {now} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw fail('Missed event record must be a structured object');
  }
  const allowedKeys = new Set([
    'event_id',
    'event_type',
    'event_time',
    'detection_gap_hours',
    'relevant_rules',
    'analyst_notes',
    'confidence_level'
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) {
      throw fail(`Unknown missed event record field: ${key}`);
    }
  }

  const event_id = validEventId(input.event_id) ? input.event_id : (() => { throw fail('Invalid event_id format'); })();
  const event_type = boundedString(input.event_type, 50) ?? (() => { throw fail('event_type is required'); })();
  const event_time = validInstant(input.event_time) ? input.event_time : (() => { throw fail('event_time must be a valid ISO instant'); })();
  const detection_gap_hours = finiteNumber(input.detection_gap_hours, 0, 8760) ?? (() => { throw fail('detection_gap_hours must be a finite number'); })();
  const relevant_rules = Array.isArray(input.relevant_rules)
    ? input.relevant_rules.slice(0, 20).filter(r => typeof r === 'string' && /^[a-z][a-z0-9_-]{1,63}$/.test(r))
    : [];
  const analyst_notes = input.analyst_notes ? boundedString(input.analyst_notes, 1000) : null;
  const confidence_level = input.confidence_level !== undefined
    ? (['LOW', 'MEDIUM', 'HIGH'].includes(input.confidence_level) ? input.confidence_level : (() => { throw fail('Confidence level must be LOW, MEDIUM, or HIGH'); })())
    : 'MEDIUM';

  const capturedAt = now().toISOString();
  const record = {
    schemaVersion: 1,
    event_id,
    event_type,
    event_time,
    detection_gap_hours,
    relevant_rules,
    analyst_notes,
    confidence_level,
    capturedAt,
    firstCapturedAt: capturedAt,
    revisionCount: 1
  };

  return record;
}

function normalizeFalseAlarmRecord(input, {now} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw fail('False alarm record must be a structured object');
  }
  const allowedKeys = new Set([
    'alert_id',
    'rule_id',
    'rule_version',
    'triggered_at',
    'trigger_value',
    'threshold',
    'disposition_at',
    'analyst_id',
    'reason',
    'confidence_level'
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) {
      throw fail(`Unknown false alarm record field: ${key}`);
    }
  }

  const alert_id = typeof input.alert_id === 'string' && VERSION.test(input.alert_id) ? input.alert_id : (() => { throw fail('Invalid alert_id format'); })();
  const rule_id = boundedString(input.rule_id, 63) ?? (() => { throw fail('rule_id is required'); })();
  const rule_version = validRuleVersion(input.rule_version) ? input.rule_version : (() => { throw fail('rule_version must follow semantic versioning'); })();
  const triggered_at = validInstant(input.triggered_at) ? input.triggered_at : (() => { throw fail('triggered_at must be a valid ISO instant'); })();
    const trigger_value = finiteNumber(input.trigger_value) ?? (() => { throw fail('trigger_value must be a finite number'); })();
    const threshold = finiteNumber(input.threshold) ?? (() => { throw fail('threshold must be a finite number'); })();
    const disposition_at = validInstant(input.disposition_at) ? input.disposition_at : (() => { throw fail('disposition_at must be a valid ISO instant'); })();
  const analyst_id = input.analyst_id ? boundedString(input.analyst_id, 50) : null;
    const reason = boundedString(input.reason, 500) ?? (() => { throw fail('reason is required'); })();
  const confidence_level = input.confidence_level !== undefined
    ? (['LOW', 'MEDIUM', 'HIGH'].includes(input.confidence_level) ? input.confidence_level : (() => { throw fail('Confidence level must be LOW, MEDIUM, or HIGH'); })())
    : 'MEDIUM';

  const capturedAt = now().toISOString();
  const record = {
    schemaVersion: 1,
    alert_id,
    rule_id,
    rule_version,
    triggered_at,
    trigger_value,
    threshold,
    disposition_at,
    analyst_id,
    reason,
    confidence_level,
    capturedAt,
    firstCapturedAt: capturedAt,
    revisionCount: 1
  };

  return record;
}

export function createAlertScoringStore({filename, now = () => new Date(), maxRules = 100, maxAlerts = 5000, maxMissedEvents = 1000, maxFalseAlarms = 1000, maxBytes = 33554432} = {}) {
  if (typeof filename !== 'string' || !filename) throw fail('An alert-scoring filename is required');
  if (!Number.isSafeInteger(maxRules) || maxRules < 1 || maxRules > 100) throw fail('Invalid maxRules');
  if (!Number.isSafeInteger(maxAlerts) || maxAlerts < 1 || maxAlerts > 5000) throw fail('Invalid maxAlerts');
  if (!Number.isSafeInteger(maxMissedEvents) || maxMissedEvents < 1 || maxMissedEvents > 1000) throw fail('Invalid maxMissedEvents');
  if (!Number.isSafeInteger(maxFalseAlarms) || maxFalseAlarms < 1 || maxFalseAlarms > 1000) throw fail('Invalid maxFalseAlarms');
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 33554432) throw fail('Invalid maxBytes');

  let state = null;
  let loading = null;
  let serial = Promise.resolve();

  const clock = () => {
    const value = Number(now());
    if (!Number.isFinite(value)) throw fail('Alert scoring store clock is invalid', 500);
    return value;
  };

  const timestamp = () => new Date(clock()).toISOString();

  function checkDocument(input) {
    if (!input || typeof input !== 'object' || input.schema !== 1 ||
        !Array.isArray(input.rules) || input.rules.length > maxRules ||
        !Array.isArray(input.alerts) || input.alerts.length > maxAlerts ||
        !Array.isArray(input.missedEvents) || input.missedEvents.length > maxMissedEvents ||
        !Array.isArray(input.falseAlarms) || input.falseAlarms.length > maxFalseAlarms ||
        !Number.isSafeInteger(input.lastSequence) || input.lastSequence < 0 ||
        input.lastCapturedAt !== null && !validInstant(input.lastCapturedAt)) {
      throw fail('Alert scoring store has an invalid schema', 500);
    }
    const ruleIds = new Set();
    const alertIds = new Set();
    const missedEventIds = new Set();
    const falseAlarmIds = new Set();

    const rules = input.rules.map(rule => {
      if (!rule || typeof rule !== 'object' || !rule.id || !validRuleVersion(rule.version) || ruleIds.has(rule.id + '@' + rule.version)) {
        throw fail('Alert rule has an invalid schema', 500);
      }
      ruleIds.add(rule.id + '@' + rule.version);
      return validateRuleDefinition(rule);
    });

    const alerts = input.alerts.map(alert => {
      if (!alert || typeof alert !== 'object' || !VERSION.test(alert.id) || alertIds.has(alert.id) ||
          !validInstant(alert.capturedAt) || !validHash(alert.contentHash)) {
        throw fail('Alert record has an invalid schema', 500);
      }
      alertIds.add(alert.id);
      return alert;
    });

    const missedEvents = input.missedEvents.map(me => {
      if (!me || typeof me !== 'object' || !validEventId(me.event_id) || missedEventIds.has(me.event_id) ||
          !validInstant(me.capturedAt) || !validHash(me.contentHash)) {
        throw fail('Missed event record has an invalid schema', 500);
      }
      missedEventIds.add(me.event_id);
      return me;
    });

    const falseAlarms = input.falseAlarms.map(fa => {
      if (!fa || typeof fa !== 'object' || !VERSION.test(fa.id) || falseAlarmIds.has(fa.id) ||
          !validInstant(fa.capturedAt) || !validHash(fa.contentHash)) {
        throw fail('False alarm record has an invalid schema', 500);
      }
      falseAlarmIds.add(fa.id);
      return fa;
    });

    if (input.lastSequence !== alerts.length + missedEvents.length + falseAlarms.length) {
      throw fail('Alert scoring store capture history is invalid', 500);
    }
    return {schema: 1, lastSequence: input.lastSequence, lastCapturedAt: input.lastCapturedAt, rules, alerts, missedEvents, falseAlarms};
  }

  async function load() {
    if (state) return state;
    if (!loading) loading = (async () => {
      try {
        const information = await fs.stat(filename);
        if (information.size > maxBytes) throw fail('Alert scoring store exceeds its configured byte limit', 500);
        state = checkDocument(JSON.parse(await fs.readFile(filename, 'utf8')));
      } catch (error) {
        if (error.code === 'ENOENT') state = {schema: 1, lastSequence: 0, lastCapturedAt: null, rules: [], alerts: [], missedEvents: [], falseAlarms: []};
        else if (error.status === 500) throw error;
        else throw fail('Alert scoring store could not be read safely', 500);
      }
      return state;
    })().catch(error => { loading = null; throw error; });
    return loading;
  }

  async function save(document) {
    const contents = JSON.stringify(document, null, 2) + '\n';
    if (Buffer.byteLength(contents) > maxBytes) throw fail('Alert scoring store is full; export or migrate it before capturing more evidence', 409);
    const temporary = `${filename}.${randomUUID()}.tmp`;
    try {
      await fs.mkdir(path.dirname(filename), {recursive: true, mode: 0o700});
      await fs.writeFile(temporary, contents, {encoding: 'utf8', flag: 'wx', mode: 0o600});
      await fs.rename(temporary, filename);
    } catch {
      throw fail('Alert scoring store could not be saved safely', 500);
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

  function upsertRule(document, rule) {
    const validated = validateRuleDefinition(rule);
    const existingIndex = document.rules.findIndex(r => r.id === validated.id && r.version === validated.version);
    if (existingIndex >= 0) {
      document.rules[existingIndex] = validated;
      return {action: 'updated', rule: validated};
    }
    if (document.rules.length >= maxRules) throw fail('Alert rule capacity reached', 409);
    document.rules.push(validated);
    return {action: 'created', rule: validated};
  }

  function appendAlert(document, input, capturedAt) {
    const {ruleId, ruleVersion} = input;
    if (!ruleId || !validRuleVersion(ruleVersion)) throw fail('Rule id and version required');
    const rule = document.rules.find(r => r.id === ruleId && r.version === ruleVersion);
    if (!rule) throw fail('Alert rule not found', 404);
    if (!rule.enabled) throw fail('Alert rule is disabled', 409);
    const record = normalizeAlertRecord(input, {ruleId, ruleVersion, now});
    const digest = sha(record);
    const alert = {
      id: `ALR-${randomUUID()}`,
      ruleId,
      ruleVersion,
      version: 1,
      contentHash: digest,
      capturedAt,
      event: record,
      provenance: 'ALERT_FIRED',
      changeKind: 'first_capture',
      changedFields: Object.keys(record)
    };
    document.alerts.push(alert);
    document.lastSequence++;
    return {action: 'created', alertId: alert.id, alert};
  }

  function appendMissedEvent(document, input, capturedAt) {
    const record = normalizeMissedEventRecord(input, {now});
    const digest = sha(record);
    const missedEvent = {
      id: `MIS-${randomUUID()}`,
      version: 1,
      contentHash: digest,
      capturedAt,
      event: record,
      provenance: 'MISSED_EVENT_DETECTED',
      changeKind: 'first_capture',
      changedFields: Object.keys(record)
    };
    document.missedEvents.push(missedEvent);
    document.lastSequence++;
    return {action: 'created', missedEventId: missedEvent.id, missedEvent};
  }

  function appendFalseAlarm(document, input, capturedAt) {
    const record = normalizeFalseAlarmRecord(input, {now});
    const digest = sha(record);
    const falseAlarm = {
      id: `FAL-${randomUUID()}`,
      version: 1,
      contentHash: digest,
      capturedAt,
      event: record,
      provenance: 'FALSE_ALARM_RECORDED',
      changeKind: 'first_capture',
      changedFields: Object.keys(record)
    };
    document.falseAlarms.push(falseAlarm);
    document.lastSequence++;
    return {action: 'created', falseAlarmId: falseAlarm.id, falseAlarm};
  }

  function updateAlertDisposition(document, alertId, dispositionInput) {
    const alertIndex = document.alerts.findIndex(a => a.id === alertId);
    if (alertIndex < 0) throw fail('Alert not found', 404);
    const alert = document.alerts[alertIndex];
    const {disposition, disposition_at, disposition_notes, analyst_id} = dispositionInput;
    validateDisposition(disposition);
    const dispositionAt = disposition_at ? (validInstant(disposition_at) ? disposition_at : (() => { throw fail('disposition_at must be a valid ISO instant'); })()) : timestamp();
    const notes = disposition_notes ? boundedString(disposition_notes, 500) : null;
    const analyst = analyst_id ? boundedString(analyst_id, 50) : null;
    const newEvent = {...alert.event, disposition, disposition_at: dispositionAt, disposition_notes: notes, analyst_id: analyst};
    const digest = sha(newEvent);
    if (alert.contentHash === digest) return {action: 'observed', alertId, alert};
    const capturedAt = timestamp();
    const newAlert = {
      id: `ALR-${randomUUID()}`,
      ruleId: alert.ruleId,
      ruleVersion: alert.ruleVersion,
      version: alert.version + 1,
      contentHash: digest,
      capturedAt,
      event: newEvent,
      provenance: 'DISPOSITION_UPDATED',
      changeKind: 'disposition_updated',
      changedFields: Object.keys(newEvent).filter(key => JSON.stringify(alert.event[key]) !== JSON.stringify(newEvent[key]))
    };
    document.alerts.push(newAlert);
    document.lastSequence++;
    document.lastCapturedAt = capturedAt;
    return {action: 'revised', alertId: newAlert.id, alert: newAlert};
  }

  return {
    async upsertRule(rule) {
      return write(document => upsertRule(document, rule));
    },
    async getRule(id, version) {
      return read(document => {
        const rule = document.rules.find(r => r.id === id && r.version === version);
        if (!rule) throw fail('Alert rule not found', 404);
        return rule;
      });
    },
    async listRules({enabled} = {}) {
      return read(document => {
        let rules = document.rules;
        if (enabled !== undefined) rules = rules.filter(r => r.enabled === enabled);
        return {rules: rules.sort((a, b) => a.id.localeCompare(b.id) || b.version.localeCompare(a.version))};
      });
    },
    async fireAlert(input) {
      return write(document => {
        const capturedAt = timestamp();
        if (document.lastCapturedAt && Date.parse(capturedAt) < Date.parse(document.lastCapturedAt)) {
          throw fail('Archive clock moved backwards', 409);
        }
        const result = appendAlert(document, input, capturedAt);
        document.lastCapturedAt = capturedAt;
        return result;
      });
    },
    async updateDisposition(alertId, dispositionInput) {
      return write(document => {
        const result = updateAlertDisposition(document, alertId, dispositionInput);
        document.lastCapturedAt = timestamp();
        return result;
      });
    },
    async recordMissedEvent(input) {
      return write(document => {
        const capturedAt = timestamp();
        if (document.lastCapturedAt && Date.parse(capturedAt) < Date.parse(document.lastCapturedAt)) {
          throw fail('Archive clock moved backwards', 409);
        }
        const result = appendMissedEvent(document, input, capturedAt);
        document.lastCapturedAt = capturedAt;
        return result;
      });
    },
    async recordFalseAlarm(input) {
      return write(document => {
        const capturedAt = timestamp();
        if (document.lastCapturedAt && Date.parse(capturedAt) < Date.parse(document.lastCapturedAt)) {
          throw fail('Archive clock moved backwards', 409);
        }
        const result = appendFalseAlarm(document, input, capturedAt);
        document.lastCapturedAt = capturedAt;
        return result;
      });
    },
    async listAlerts({ruleId, ruleVersion, disposition, severity, limit = 50, cursor} = {}) {
      if (ruleId !== undefined && !boundedString(ruleId, 63)) throw fail('Invalid ruleId');
      if (ruleVersion !== undefined && !validRuleVersion(ruleVersion)) throw fail('Invalid ruleVersion');
      if (disposition !== undefined) validateDisposition(disposition);
      if (severity !== undefined) validateSeverity(severity);
      limit = Math.min(Math.max(1, limit), 100);
      const scope = sha([ruleId ?? null, ruleVersion ?? null, disposition ?? null, severity ?? null]);
      const before = cursor ? (() => {
        try { return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')).position; } catch { throw fail('Invalid alert store cursor'); }
      })() : null;
      return read(document => {
        let alerts = document.alerts
          .filter(a => (ruleId === undefined || a.ruleId === ruleId) &&
                       (ruleVersion === undefined || a.ruleVersion === ruleVersion) &&
                       (disposition === undefined || a.event.disposition === disposition) &&
                       (severity === undefined || a.event.severity === severity))
          .sort((left, right) => Date.parse(right.event.triggered_at) - Date.parse(left.event.triggered_at));
        const page = alerts.filter((_, index) => before === null || index < before);
        const selected = page.slice(0, limit);
        return {
          alerts: selected.map(a => ({id: a.id, ruleId: a.ruleId, ruleVersion: a.ruleVersion, event: a.event})),
          nextCursor: page.length > limit ? Buffer.from(JSON.stringify({kind: 'alerts', scope, position: selected.length})).toString('base64url') : null,
          total: alerts.length
        };
      });
    },
    async getAlert(alertId) {
      return read(document => {
        const alert = document.alerts.find(a => a.id === alertId);
        if (!alert) throw fail('Alert not found', 404);
        return {id: alert.id, ruleId: alert.ruleId, ruleVersion: alert.ruleVersion, event: alert.event};
      });
    },
    async listMissedEvents({eventType, limit = 50, cursor} = {}) {
      if (eventType !== undefined && !boundedString(eventType, 50)) throw fail('Invalid eventType');
      limit = Math.min(Math.max(1, limit), 100);
      const scope = sha([eventType ?? null]);
      const before = cursor ? (() => {
        try { return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')).position; } catch { throw fail('Invalid missed event store cursor'); }
      })() : null;
      return read(document => {
        let events = document.missedEvents
          .filter(e => eventType === undefined || e.event.event_type === eventType)
          .sort((left, right) => Date.parse(right.event.event_time) - Date.parse(left.event.event_time));
        const page = events.filter((_, index) => before === null || index < before);
        const selected = page.slice(0, limit);
        return {
          missedEvents: selected.map(e => ({id: e.id, event: e.event})),
          nextCursor: page.length > limit ? Buffer.from(JSON.stringify({kind: 'missedEvents', scope, position: selected.length})).toString('base64url') : null,
          total: events.length
        };
      });
    },
    async listFalseAlarms({ruleId, limit = 50, cursor} = {}) {
      if (ruleId !== undefined && !boundedString(ruleId, 63)) throw fail('Invalid ruleId');
      limit = Math.min(Math.max(1, limit), 100);
      const scope = sha([ruleId ?? null]);
      const before = cursor ? (() => {
        try { return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')).position; } catch { throw fail('Invalid false alarm store cursor'); }
      })() : null;
      return read(document => {
        let alarms = document.falseAlarms
          .filter(f => ruleId === undefined || f.event.rule_id === ruleId)
          .sort((left, right) => Date.parse(right.event.triggered_at) - Date.parse(left.event.triggered_at));
        const page = alarms.filter((_, index) => before === null || index < before);
        const selected = page.slice(0, limit);
        return {
          falseAlarms: selected.map(f => ({id: f.id, event: f.event})),
          nextCursor: page.length > limit ? Buffer.from(JSON.stringify({kind: 'falseAlarms', scope, position: selected.length})).toString('base64url') : null,
          total: alarms.length
        };
      });
    },
    async prospectiveReplay({ruleId, ruleVersion, cutoff, mode = 'PROSPECTIVE', dataProvider} = {}) {
      validateReplayMode(mode);
      if (!ruleId || !validRuleVersion(ruleVersion)) throw fail('Rule id and version required');
      if (!validInstant(cutoff)) throw fail('Cutoff must be a valid ISO instant');
      if (mode === 'PROSPECTIVE' && Date.parse(cutoff) > clock()) throw fail('Prospective replay cutoff cannot be in the future');
      if (!dataProvider || typeof dataProvider !== 'function') throw fail('Data provider function required for replay');

      return write(async document => {
        const rule = document.rules.find(r => r.id === ruleId && r.version === ruleVersion);
        if (!rule) throw fail('Alert rule not found', 404);

        const capturedAt = timestamp();
        const data = await dataProvider(cutoff);
        if (!Array.isArray(data)) throw fail('Data provider must return an array');

        const firedAlerts = [];
        const missedEvents = [];

        for (const point of data) {
          if (!point || typeof point !== 'object') continue;
          const timestamp = point.timestamp;
          if (!validInstant(timestamp)) continue;
          if (Date.parse(timestamp) > Date.parse(cutoff)) continue;

          let triggered = false;
          for (const condition of rule.conditions) {
            const value = point[condition.field];
            if (value === undefined) continue;
            let match = false;
            switch (condition.operator) {
              case '>': match = value > condition.value; break;
              case '>=': match = value >= condition.value; break;
              case '<': match = value < condition.value; break;
              case '<=': match = value <= condition.value; break;
              case '==': match = value === condition.value; break;
              case '!=': match = value !== condition.value; break;
              case 'in': match = Array.isArray(condition.value) && condition.value.includes(value); break;
              case 'not_in': match = Array.isArray(condition.value) && !condition.value.includes(value); break;
            }
            if (match) { triggered = true; break; }
          }

          if (triggered) {
            const alertInput = {
              ruleId,
              ruleVersion,
              event_id: point.event_id ?? null,
              triggered_at: timestamp,
              trigger_value: point.value ?? point[rule.conditions[0]?.field] ?? 0,
              threshold: rule.threshold,
              severity: rule.severity,
              source_data_hash: point.data_hash ?? null
            };
            const result = appendAlert(document, alertInput, capturedAt);
            firedAlerts.push(result.alert);
          }
        }

        document.lastCapturedAt = capturedAt;
        return {
          mode,
          ruleId,
          ruleVersion,
          cutoff,
          replayedAt: capturedAt,
          dataPointsEvaluated: data.length,
          alertsFired: firedAlerts.length,
          alerts: firedAlerts.map(a => ({id: a.id, triggered_at: a.event.triggered_at, trigger_value: a.event.trigger_value}))
        };
      });
    },
    async computeMetrics({ruleId, ruleVersion, from, to} = {}) {
      if (!ruleId || !validRuleVersion(ruleVersion)) throw fail('Rule id and version required');
      if (!validInstant(from) || !validInstant(to)) throw fail('From and to must be valid ISO instants');
      if (Date.parse(from) >= Date.parse(to)) throw fail('From must be before to');

      return read(document => {
        const rule = document.rules.find(r => r.id === ruleId && r.version === ruleVersion);
        if (!rule) throw fail('Alert rule not found', 404);

        const alerts = document.alerts.filter(a =>
          a.ruleId === ruleId && a.ruleVersion === ruleVersion &&
          Date.parse(a.event.triggered_at) >= Date.parse(from) &&
          Date.parse(a.event.triggered_at) <= Date.parse(to)
        );

        const totalAlerts = alerts.length;
        const byDisposition = {};
        for (const d of DISPOSITIONS) byDisposition[d] = 0;
        for (const a of alerts) if (a.event.disposition) byDisposition[a.event.disposition]++;

        const falseAlarms = document.falseAlarms.filter(f =>
          f.event.rule_id === ruleId && f.event.rule_version === ruleVersion &&
          Date.parse(f.event.triggered_at) >= Date.parse(from) &&
          Date.parse(f.event.triggered_at) <= Date.parse(to)
        ).length;

        const missedEvents = document.missedEvents.filter(m =>
          m.event.relevant_rules.includes(ruleId) &&
          Date.parse(m.event.event_time) >= Date.parse(from) &&
          Date.parse(m.event.event_time) <= Date.parse(to)
        ).length;

        const acknowledged = alerts.filter(a => a.event.disposition === 'ACKNOWLEDGED').length;
        const investigating = alerts.filter(a => a.event.disposition === 'INVESTIGATING').length;
        const resolved = alerts.filter(a => a.event.disposition === 'RESOLVED').length;
        const falsePositive = alerts.filter(a => a.event.disposition === 'FALSE_POSITIVE').length;
        const undisposed = alerts.filter(a => !a.event.disposition).length;

        let avgResponseTimeHours = null;
        const withResponse = alerts.filter(a => a.event.disposition_at && a.event.disposition !== 'FALSE_POSITIVE');
        if (withResponse.length > 0) {
          const sum = withResponse.reduce((acc, a) => acc + (Date.parse(a.event.disposition_at) - Date.parse(a.event.triggered_at)), 0);
          avgResponseTimeHours = Number((sum / withResponse.length / 3600000).toFixed(2));
        }

        return {
          ruleId,
          ruleVersion,
          period: {from, to},
          totalAlerts,
          falseAlarms,
          missedEvents,
          dispositionBreakdown: byDisposition,
          undisposedAlerts: undisposed,
          avgResponseTimeHours,
          precision: totalAlerts > 0 ? Number(((totalAlerts - falseAlarms) / totalAlerts).toFixed(4)) : null,
          recall: (totalAlerts + missedEvents) > 0 ? Number((totalAlerts / (totalAlerts + missedEvents)).toFixed(4)) : null
        };
      });
    }
  };
}

export const ALERT_SCORING_SCHEMA = Object.freeze({
  dispositions: DISPOSITIONS,
  severities: ALERT_SEVERITIES,
  replayModes: REPLAY_MODES
});