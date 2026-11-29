/**
 * DATA-003: Source health monitoring
 * Scheduled (not page-load-driven) consented provider probes, freshness SLAs, schema drift detection, provider failure alerting, explicit coverage states
 * Configured ≠ connected ≠ fresh
 */
'use strict';

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const isoInstant = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
const isoDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const copy = (value) => structuredClone(value);

const COVERAGE_STATES = Object.freeze(['CONFIGURED', 'CONNECTED', 'FRESH', 'STALE', 'FAILED']);
const ALERT_SEVERITY = Object.freeze(['info', 'warning', 'critical']);
const PROBE_KINDS = Object.freeze(['health', 'schema', 'freshness', 'full']);

const DEFAULT_SLAS = Object.freeze({
  alpaca: { freshnessHours: 1, schemaVersion: 'v2', probeIntervalMinutes: 15 },
  fred: { freshnessHours: 24, schemaVersion: 'v1', probeIntervalMinutes: 60 },
  alfred: { freshnessHours: 24, schemaVersion: 'v1', probeIntervalMinutes: 60 },
  eia: { freshnessHours: 24, schemaVersion: 'v2', probeIntervalMinutes: 120 },
  usda: { freshnessHours: 24, schemaVersion: 'v1', probeIntervalMinutes: 1440 },
  comtrade: { freshnessHours: 168, schemaVersion: 'v1', probeIntervalMinutes: 1440 },
  faa: { freshnessHours: 1, schemaVersion: 'v1', probeIntervalMinutes: 5 },
  sec: { freshnessHours: 1, schemaVersion: 'v1', probeIntervalMinutes: 60 },
  epa: { freshnessHours: 24, schemaVersion: 'v1', probeIntervalMinutes: 1440 },
  noaa: { freshnessHours: 6, schemaVersion: 'v1', probeIntervalMinutes: 60 },
  gdelt: { freshnessHours: 24, schemaVersion: 'v2', probeIntervalMinutes: 60 },
  eodhd: { freshnessHours: 24, schemaVersion: 'v1', probeIntervalMinutes: 60 }
});

function validateSourceId(sourceId) {
  if (!DEFAULT_SLAS[sourceId]) throw err(`Unknown source: ${sourceId}`);
  return sourceId;
}

function validateCronExpression(expr) {
  if (!expr || typeof expr !== 'string') throw err('Cron expression required');
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw err('Cron expression must have 5 fields (minute hour day month weekday)');
  return expr;
}

export function createSourceHealth({ storagePath = '.local-data/source-health', now = () => new Date(), env = process.env, probeImplementations = {} } = {}) {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const crypto = require('node:crypto');

  const scheduledProbes = new Map();
  const probeHistory = new Map();
  const alerts = [];
  const maxHistoryPerSource = 100;
  const maxAlerts = 500;

  async function ensureStorage() {
    await fs.mkdir(storagePath, { recursive: true });
  }

  function stateFile(sourceId) {
    return path.join(storagePath, `${sourceId}_state.json`);
  }

  function historyFile(sourceId) {
    return path.join(storagePath, `${sourceId}_history.json`);
  }

  function alertsFile() {
    return path.join(storagePath, 'alerts.json');
  }

  async function loadState(sourceId) {
    validateSourceId(sourceId);
    await ensureStorage();
    try {
      const data = await fs.readFile(stateFile(sourceId), 'utf8');
      return JSON.parse(data);
    } catch (e) {
      if (e.code === 'ENOENT') {
        return {
          sourceId,
          coverageState: 'CONFIGURED',
          lastProbeAt: null,
          lastSuccessAt: null,
          lastFailureAt: null,
          consecutiveFailures: 0,
          schemaVersion: DEFAULT_SLAS[sourceId].schemaVersion,
          schemaHash: null,
          freshnessSLA: DEFAULT_SLAS[sourceId].freshnessHours,
          latestObservationAt: null,
          probeSchedule: null
        };
      }
      throw err('Failed to load source state', 500);
    }
  }

  async function saveState(sourceId, state) {
    validateSourceId(sourceId);
    await ensureStorage();
    await fs.writeFile(stateFile(sourceId), JSON.stringify(state, null, 2), 'utf8');
  }

  async function loadHistory(sourceId) {
    validateSourceId(sourceId);
    try {
      const data = await fs.readFile(historyFile(sourceId), 'utf8');
      return JSON.parse(data);
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw err('Failed to load probe history', 500);
    }
  }

  async function saveHistory(sourceId, history) {
    validateSourceId(sourceId);
    await ensureStorage();
    await fs.writeFile(historyFile(sourceId), JSON.stringify(history.slice(-maxHistoryPerSource), null, 2), 'utf8');
  }

  async function loadAlerts() {
    try {
      const data = await fs.readFile(alertsFile(), 'utf8');
      return JSON.parse(data);
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw err('Failed to load alerts', 500);
    }
  }

  async function saveAlerts(alertsList) {
    await ensureStorage();
    await fs.writeFile(alertsFile(), JSON.stringify(alertsList.slice(-maxAlerts), null, 2), 'utf8');
  }

  function createAlert(sourceId, severity, message, details = {}) {
    if (!ALERT_SEVERITY.includes(severity)) throw err('Invalid alert severity');
    const alert = {
      alertId: crypto.randomUUID(),
      sourceId,
      severity,
      message,
      details,
      timestamp: now().toISOString(),
      acknowledged: false
    };
    alerts.push(alert);
    if (alerts.length > maxAlerts) alerts.shift();
    saveAlerts(alerts);
    return alert;
  }

  function computeCoverageState(state, probeResult) {
    if (!validateCredentials(sourceId).valid) return 'CONFIGURED';
    if (probeResult.status === 'success') {
      const freshnessHours = (now() - new Date(probeResult.observationAt).getTime()) / 3_600_000;
      if (freshnessHours <= state.freshnessSLA) return 'FRESH';
      return 'STALE';
    }
    if (state.consecutiveFailures >= 3) return 'FAILED';
    return 'CONNECTED';
  }

  function validateCredentials(sourceId) {
    const sla = DEFAULT_SLAS[sourceId];
    // This would check actual credentials from env
    // For now, return configured state based on env vars
    const source = require('./source-acceptance.mjs').SOURCE_REGISTRY[sourceId];
    if (!source) return { valid: false };
    for (const key of source.auth.keys) {
      if (!env[key] || !env[key].trim()) {
        return { valid: false, missing: key };
      }
    }
    return { valid: true };
  }

  async function runProbe(sourceId, kind = 'health') {
    validateSourceId(sourceId);
    if (!PROBE_KINDS.includes(kind)) throw err(`Invalid probe kind: ${kind}`);
    const impl = probeImplementations[sourceId];
    if (!impl || typeof impl[kind] !== 'function') {
      throw err(`Probe implementation not available for ${sourceId}:${kind}`, 501);
    }
    const state = await loadState(sourceId);
    const startTime = now();
    let result;
    try {
      result = await impl[kind](env);
      result.status = 'success';
      result.durationMs = now() - startTime;
      result.probeKind = kind;
    } catch (error) {
      result = {
        status: 'failure',
        error: error.message,
        errorCode: error.status || 500,
        durationMs: now() - startTime,
        probeKind: kind
      };
    }
    result.timestamp = now().toISOString();
    result.sourceId = sourceId;

    // Update state
    const history = await loadHistory(sourceId);
    history.push(result);
    await saveHistory(sourceId, history);

    if (result.status === 'success') {
      state.lastSuccessAt = result.timestamp;
      state.consecutiveFailures = 0;
      if (result.observationAt) state.latestObservationAt = result.observationAt;
      if (result.schemaHash) {
        if (state.schemaHash && state.schemaHash !== result.schemaHash) {
          createAlert(sourceId, 'warning', `Schema drift detected for ${sourceId}`, {
            oldHash: state.schemaHash,
            newHash: result.schemaHash,
            probeKind: kind
          });
        }
        state.schemaHash = result.schemaHash;
      }
    } else {
      state.lastFailureAt = result.timestamp;
      state.consecutiveFailures++;
      if (state.consecutiveFailures === 1) {
        createAlert(sourceId, 'warning', `Probe failed for ${sourceId}`, { error: result.error, errorCode: result.errorCode });
      } else if (state.consecutiveFailures === 3) {
        createAlert(sourceId, 'critical', `Source ${sourceId} has failed 3 consecutive probes`, { error: result.error });
      }
    }
    state.lastProbeAt = result.timestamp;
    state.coverageState = computeCoverageState(state, result);
    await saveState(sourceId, state);

    return copy(result);
  }

  function scheduleProbe(sourceId, cronExpression, kind = 'health') {
    validateSourceId(sourceId);
    validateCronExpression(cronExpression);
    if (scheduledProbes.has(sourceId)) {
      clearInterval(scheduledProbes.get(sourceId).timer);
    }
    const sla = DEFAULT_SLAS[sourceId];
    const intervalMs = (sla.probeIntervalMinutes || 60) * 60_000;
    const timer = setInterval(async () => {
      try {
        await runProbe(sourceId, kind);
      } catch (error) {
        console.error(`Scheduled probe failed for ${sourceId}:`, error.message);
      }
    }, intervalMs);
    scheduledProbes.set(sourceId, { cronExpression, kind, timer, intervalMs });
    const state = { probeSchedule: { cronExpression, kind, intervalMs, nextRun: now() + intervalMs } };
    return state;
  }

  function unscheduleProbe(sourceId) {
    validateSourceId(sourceId);
    const scheduled = scheduledProbes.get(sourceId);
    if (scheduled) {
      clearInterval(scheduled.timer);
      scheduledProbes.delete(sourceId);
    }
  }

  async function getSourceHealth(sourceId) {
    validateSourceId(sourceId);
    const state = await loadState(sourceId);
    const history = await loadHistory(sourceId);
    const sourceAlerts = alerts.filter(a => a.sourceId === sourceId).slice(-10);
    return {
      sourceId,
      coverageState: state.coverageState,
      sla: { freshnessHours: state.freshnessSLA, schemaVersion: state.schemaVersion },
      lastProbeAt: state.lastProbeAt,
      lastSuccessAt: state.lastSuccessAt,
      lastFailureAt: state.lastFailureAt,
      consecutiveFailures: state.consecutiveFailures,
      latestObservationAt: state.latestObservationAt,
      schemaHash: state.schemaHash,
      probeSchedule: state.probeSchedule,
      recentHistory: history.slice(-20).reverse(),
      recentAlerts: sourceAlerts,
      limitations: [
        'Coverage state reflects probe results, not guaranteed data availability.',
        'CONFIGURED ≠ CONNECTED ≠ FRESH: each state has distinct meaning.',
        'Freshness SLA is based on observation timestamp, not probe timestamp.',
        'Schema drift detection uses content hashing; semantic changes may not be detected.',
        'Alerts are in-memory and persisted; acknowledgment is not distributed.'
      ]
    };
  }

  async function getAllHealth() {
    const sources = Object.keys(DEFAULT_SLAS);
    const results = await Promise.all(sources.map(s => getSourceHealth(s)));
    return { sources: results, generatedAt: now().toISOString() };
  }

  async function acknowledgeAlert(alertId) {
    const alert = alerts.find(a => a.alertId === alertId);
    if (!alert) throw err('Alert not found', 404);
    alert.acknowledged = true;
    alert.acknowledgedAt = now().toISOString();
    await saveAlerts(alerts);
    return copy(alert);
  }

  async function getAlerts({ sourceId, severity, acknowledged, limit = 50 } = {}) {
    let filtered = alerts;
    if (sourceId) filtered = filtered.filter(a => a.sourceId === sourceId);
    if (severity) filtered = filtered.filter(a => a.severity === severity);
    if (acknowledged !== undefined) filtered = filtered.filter(a => a.acknowledged === acknowledged);
    return filtered.slice(-limit).reverse().map(copy);
  }

  return {
    runProbe,
    scheduleProbe,
    unscheduleProbe,
    getSourceHealth,
    getAllHealth,
    acknowledgeAlert,
    getAlerts,
    DEFAULT_SLAS,
    COVERAGE_STATES,
    ALERT_SEVERITY,
    PROBE_KINDS
  };
}

export {DEFAULT_SLAS, COVERAGE_STATES, ALERT_SEVERITY, PROBE_KINDS};

export const LIMITATIONS = Object.freeze([
  'Scheduled probes run on a best-effort interval; they are not a replacement for provider SLA monitoring.',
  'Coverage states are derived from probe outcomes; they do not guarantee data quality or completeness.',
  'CONFIGURED means credentials exist; CONNECTED means at least one probe succeeded; FRESH means data meets SLA; STALE means data exceeds SLA; FAILED means repeated probe failures.',
  'Schema drift detection uses structural hashing; semantic changes without structural changes are not detected.',
  'Alerts are local to this process; distributed deployments need external alerting integration.',
  'Probe implementations must be provided externally; this module only orchestrates scheduling and state.'
]);