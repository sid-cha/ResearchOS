import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAlertScoringStore, ALERT_SCORING_SCHEMA} from '../lib/alert-scoring.mjs';

const BASE = Date.parse('2026-11-12T20:00:00Z');
const iso = value => new Date(value).toISOString();

async function setup(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'alert-scoring-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const filename = join(directory, 'alerts.json');
  let clock = BASE;
  return {
    filename,
    store: createAlertScoringStore({filename, now: () => clock, ...options}),
    now: () => clock,
    set: value => { clock = value; },
    advance: milliseconds => { clock += milliseconds; }
  };
}

test('alert-scoring: rule versioning and threshold tracking', async t => {
  const h = await setup(t);
  const rule = {
    id: 'seismic_threshold',
    version: 'v1.0.0',
    name: 'Seismic Magnitude Alert',
    description: 'Alert when earthquake magnitude exceeds threshold',
    threshold: 6.0,
    conditions: [{field: 'magnitude', operator: '>', value: 6.0}],
    severity: 'WARNING',
    enabled: true
  };
  const created = await h.store.upsertRule(rule);
  assert.equal(created.action, 'created');
  assert.equal(created.rule.id, 'seismic_threshold');
  assert.equal(created.rule.version, 'v1.0.0');
  assert.equal(created.rule.threshold, 6.0);

  const updated = await h.store.upsertRule({...rule, version: 'v1.1.0', threshold: 5.5});
  assert.equal(updated.action, 'created');
  assert.equal(updated.rule.version, 'v1.1.0');
  assert.equal(updated.rule.threshold, 5.5);

  const rules = await h.store.listRules();
  assert.equal(rules.rules.length, 2);
});

test('alert-scoring: analyst disposition workflow', async t => {
  const h = await setup(t);
  await h.store.upsertRule({
    id: 'test_rule', version: 'v1.0.0', name: 'Test', threshold: 5.0,
    conditions: [{field: 'value', operator: '>', value: 5.0}], severity: 'WATCH'
  });

  const fired = await h.store.fireAlert({
    ruleId: 'test_rule', ruleVersion: 'v1.0.0',
    event_id: 'usgs:quake-1', triggered_at: iso(h.now()),
    trigger_value: 6.2, threshold: 5.0, severity: 'WARNING'
  });
  assert.equal(fired.action, 'created');
  assert.equal(fired.alert.event.disposition, null);

  const acknowledged = await h.store.updateDisposition(fired.alertId, {
    disposition: 'ACKNOWLEDGED', disposition_at: iso(h.now()), analyst_id: 'analyst-1'
  });
  assert.equal(acknowledged.action, 'revised');
  assert.equal(acknowledged.alert.event.disposition, 'ACKNOWLEDGED');
  assert.equal(acknowledged.alert.event.analyst_id, 'analyst-1');

  h.advance(3600000);
  const investigating = await h.store.updateDisposition(acknowledged.alertId, {
    disposition: 'INVESTIGATING', disposition_at: iso(h.now()), analyst_id: 'analyst-1'
  });
  assert.equal(investigating.alert.event.disposition, 'INVESTIGATING');

  h.advance(7200000);
  const resolved = await h.store.updateDisposition(investigating.alertId, {
    disposition: 'RESOLVED', disposition_at: iso(h.now()), analyst_id: 'analyst-1', disposition_notes: 'Event confirmed, impact assessed'
  });
  assert.equal(resolved.alert.event.disposition, 'RESOLVED');
  assert.equal(resolved.alert.event.disposition_notes, 'Event confirmed, impact assessed');

  await assert.rejects(h.store.updateDisposition(fired.alertId, {disposition: 'INVALID'}), {status: 400});
});

test('alert-scoring: false positive disposition', async t => {
  const h = await setup(t);
  await h.store.upsertRule({
    id: 'fp_rule', version: 'v1.0.0', name: 'FP Test', threshold: 5.0,
    conditions: [{field: 'value', operator: '>', value: 5.0}], severity: 'WATCH'
  });
  const fired = await h.store.fireAlert({
    ruleId: 'fp_rule', ruleVersion: 'v1.0.0',
    event_id: 'usgs:quake-fp', triggered_at: iso(h.now()),
    trigger_value: 5.1, threshold: 5.0, severity: 'WATCH'
  });
  const fp = await h.store.updateDisposition(fired.alertId, {disposition: 'FALSE_POSITIVE', disposition_at: iso(h.now())});
  assert.equal(fp.alert.event.disposition, 'FALSE_POSITIVE');
});

test('alert-scoring: missed event detection', async t => {
  const h = await setup(t);
  const missed = await h.store.recordMissedEvent({
    event_id: 'usgs:missed-quake',
    event_type: 'EARTHQUAKE',
    event_time: '2026-11-10T12:00:00Z',
    detection_gap_hours: 6.5,
    relevant_rules: ['seismic_threshold'],
    analyst_notes: 'Rule threshold too high for this event',
    confidence_level: 'HIGH'
  });
  assert.equal(missed.action, 'created');
  assert.equal(missed.missedEvent.event.event_id, 'usgs:missed-quake');
  assert.equal(missed.missedEvent.event.detection_gap_hours, 6.5);
  assert.deepEqual(missed.missedEvent.event.relevant_rules, ['seismic_threshold']);
});

test('alert-scoring: false alarm tracking', async t => {
  const h = await setup(t);
  const falseAlarm = await h.store.recordFalseAlarm({
    alert_id: 'ALR-fake-id', rule_id: 'test_rule', rule_version: 'v1.0.0',
    triggered_at: '2026-11-10T10:00:00Z', trigger_value: 5.1, threshold: 5.0,
    disposition_at: '2026-11-10T11:00:00Z', analyst_id: 'analyst-1',
    reason: 'Sensor malfunction', confidence_level: 'HIGH'
  });
  assert.equal(falseAlarm.action, 'created');
  assert.equal(falseAlarm.falseAlarm.event.reason, 'Sensor malfunction');
  assert.equal(falseAlarm.falseAlarm.event.rule_id, 'test_rule');
});

test('alert-scoring: prospective replay engine (no hindsight)', async t => {
  const h = await setup(t);
  await h.store.upsertRule({
    id: 'replay_rule', version: 'v1.0.0', name: 'Replay Test', threshold: 5.0,
    conditions: [{field: 'magnitude', operator: '>', value: 5.0}], severity: 'WARNING'
  });

  const cutoff = iso(h.now());
  const dataProvider = async (cutoffTime) => [
    {timestamp: '2026-11-10T10:00:00Z', magnitude: 5.5, event_id: 'usgs:replay-1', value: 5.5, data_hash: 'abc'},
    {timestamp: '2026-11-10T12:00:00Z', magnitude: 4.8, event_id: 'usgs:replay-2', value: 4.8, data_hash: 'def'},
    {timestamp: '2026-11-10T14:00:00Z', magnitude: 6.1, event_id: 'usgs:replay-3', value: 6.1, data_hash: 'ghi'}
  ];

  const replay = await h.store.prospectiveReplay({
    ruleId: 'replay_rule', ruleVersion: 'v1.0.0', cutoff, mode: 'PROSPECTIVE', dataProvider
  });
  assert.equal(replay.mode, 'PROSPECTIVE');
  assert.equal(replay.dataPointsEvaluated, 3);
  assert.equal(replay.alertsFired, 2);
  assert.equal(replay.alerts.length, 2);
  assert(replay.alerts.every(a => a.trigger_value > 5.0));

  await assert.rejects(h.store.prospectiveReplay({
    ruleId: 'replay_rule', ruleVersion: 'v1.0.0', cutoff: iso(h.now() + 86400000), mode: 'PROSPECTIVE', dataProvider
  }), {status: 400});
});

test('alert-scoring: retrospective analysis mode', async t => {
  const h = await setup(t);
  await h.store.upsertRule({
    id: 'retro_rule', version: 'v1.0.0', name: 'Retro Test', threshold: 5.0,
    conditions: [{field: 'magnitude', operator: '>', value: 5.0}], severity: 'WARNING'
  });

  const cutoff = '2026-11-10T15:00:00Z';
  const dataProvider = async () => [
    {timestamp: '2026-11-10T10:00:00Z', magnitude: 5.5, event_id: 'usgs:retro-1', value: 5.5},
    {timestamp: '2026-11-10T12:00:00Z', magnitude: 6.1, event_id: 'usgs:retro-2', value: 6.1}
  ];

  const replay = await h.store.prospectiveReplay({
    ruleId: 'retro_rule', ruleVersion: 'v1.0.0', cutoff, mode: 'RETROSPECTIVE_ANALYSIS_ONLY', dataProvider
  });
  assert.equal(replay.mode, 'RETROSPECTIVE_ANALYSIS_ONLY');
  assert.equal(replay.alertsFired, 2);
});

test('alert-scoring: compute metrics with precision, recall, false alarm rate', async t => {
  const h = await setup(t);
  await h.store.upsertRule({
    id: 'metrics_rule', version: 'v1.0.0', name: 'Metrics Test', threshold: 5.0,
    conditions: [{field: 'magnitude', operator: '>', value: 5.0}], severity: 'WARNING'
  });

  await h.store.fireAlert({ruleId: 'metrics_rule', ruleVersion: 'v1.0.0', event_id: 'usgs:m1', triggered_at: iso(h.now()), trigger_value: 5.5, threshold: 5.0, severity: 'WARNING'});
  h.advance(1000);
  await h.store.fireAlert({ruleId: 'metrics_rule', ruleVersion: 'v1.0.0', event_id: 'usgs:m2', triggered_at: iso(h.now()), trigger_value: 6.0, threshold: 5.0, severity: 'WARNING'});
  h.advance(1000);
  await h.store.fireAlert({ruleId: 'metrics_rule', ruleVersion: 'v1.0.0', event_id: 'usgs:m3', triggered_at: iso(h.now()), trigger_value: 5.2, threshold: 5.0, severity: 'WARNING'});

  await h.store.updateDisposition((await h.store.listAlerts({ruleId: 'metrics_rule'})).alerts[0].id, {disposition: 'RESOLVED', disposition_at: iso(h.now())});
  await h.store.updateDisposition((await h.store.listAlerts({ruleId: 'metrics_rule'})).alerts[1].id, {disposition: 'FALSE_POSITIVE', disposition_at: iso(h.now())});
  await h.store.updateDisposition((await h.store.listAlerts({ruleId: 'metrics_rule'})).alerts[2].id, {disposition: 'ACKNOWLEDGED', disposition_at: iso(h.now())});

  await h.store.recordMissedEvent({event_id: 'usgs:missed-1', event_type: 'EARTHQUAKE', event_time: iso(h.now()), detection_gap_hours: 2, relevant_rules: ['metrics_rule']});
  await h.store.recordFalseAlarm({alert_id: 'ALR-fake-1', rule_id: 'metrics_rule', rule_version: 'v1.0.0', triggered_at: iso(h.now()), trigger_value: 5.1, threshold: 5.0, disposition_at: iso(h.now()), reason: 'Noise'});

  const metrics = await h.store.computeMetrics({ruleId: 'metrics_rule', ruleVersion: 'v1.0.0', from: '2026-11-10T00:00:00Z', to: iso(h.now() + 86400000)});
  assert.equal(metrics.totalAlerts, 3);
  assert.equal(metrics.falseAlarms, 1);
  assert.equal(metrics.missedEvents, 1);
  assert.equal(metrics.dispositionBreakdown.RESOLVED, 1);
  assert.equal(metrics.dispositionBreakdown.FALSE_POSITIVE, 1);
  assert.equal(metrics.dispositionBreakdown.ACKNOWLEDGED, 1);
  assert.ok(metrics.precision !== null);
  assert.ok(metrics.recall !== null);
  assert.ok(metrics.avgResponseTimeHours !== null);
});

test('alert-scoring: list alerts with filters', async t => {
  const h = await setup(t);
  await h.store.upsertRule({id: 'filter_rule', version: 'v1.0.0', name: 'Filter', threshold: 5.0, conditions: [{field: 'v', operator: '>', value: 5.0}], severity: 'WARNING'});
  await h.store.upsertRule({id: 'filter_rule', version: 'v2.0.0', name: 'Filter v2', threshold: 4.0, conditions: [{field: 'v', operator: '>', value: 4.0}], severity: 'WATCH'});

  await h.store.fireAlert({ruleId: 'filter_rule', ruleVersion: 'v1.0.0', event_id: 'usgs:f1', triggered_at: iso(h.now()), trigger_value: 5.5, threshold: 5.0, severity: 'WARNING'});
  h.advance(1000);
  await h.store.fireAlert({ruleId: 'filter_rule', ruleVersion: 'v1.0.0', event_id: 'usgs:f2', triggered_at: iso(h.now()), trigger_value: 6.0, threshold: 5.0, severity: 'CRITICAL'});
  h.advance(1000);
  await h.store.fireAlert({ruleId: 'filter_rule', ruleVersion: 'v2.0.0', event_id: 'usgs:f3', triggered_at: iso(h.now()), trigger_value: 4.5, threshold: 4.0, severity: 'WATCH'});

  const v1 = await h.store.listAlerts({ruleId: 'filter_rule', ruleVersion: 'v1.0.0'});
  assert.equal(v1.total, 2);

  const critical = await h.store.listAlerts({severity: 'CRITICAL'});
  assert.equal(critical.total, 1);
  assert.equal(critical.alerts[0].event.severity, 'CRITICAL');

  const ack = await h.store.listAlerts({disposition: 'ACKNOWLEDGED'});
  assert.equal(ack.total, 0);
});

test('alert-scoring: rule validation rejects invalid definitions', async t => {
  const h = await setup(t);
  await assert.rejects(h.store.upsertRule({id: 'bad', version: '1.0', name: 'Bad', threshold: 5, conditions: []}), {status: 400});
  await assert.rejects(h.store.upsertRule({id: 'bad', version: 'v1.0.0', name: 'Bad', threshold: 5, conditions: [{field: 'x', operator: 'invalid', value: 1}]}), {status: 400});
  await assert.rejects(h.store.upsertRule({id: 'bad', version: 'v1.0.0', name: 'Bad', threshold: 'not-a-number', conditions: [{field: 'x', operator: '>', value: 1}]}), {status: 400});
});

test('alert-scoring: capacity limits', async t => {
  const h = await setup(t, {maxRules: 1, maxAlerts: 2});
  await h.store.upsertRule({id: 'r1', version: 'v1.0.0', name: 'R1', threshold: 5, conditions: [{field: 'x', operator: '>', value: 5}], severity: 'WATCH'});
  await assert.rejects(h.store.upsertRule({id: 'r2', version: 'v1.0.0', name: 'R2', threshold: 5, conditions: [{field: 'x', operator: '>', value: 5}], severity: 'WATCH'}), {status: 409});

  await h.store.fireAlert({ruleId: 'r1', ruleVersion: 'v1.0.0', event_id: 'usgs:a1', triggered_at: iso(h.now()), trigger_value: 6, threshold: 5, severity: 'WARNING'});
  await h.store.fireAlert({ruleId: 'r1', ruleVersion: 'v1.0.0', event_id: 'usgs:a2', triggered_at: iso(h.now()), trigger_value: 7, threshold: 5, severity: 'WARNING'});
  await assert.rejects(h.store.fireAlert({ruleId: 'r1', ruleVersion: 'v1.0.0', event_id: 'usgs:a3', triggered_at: iso(h.now()), trigger_value: 8, threshold: 5, severity: 'WARNING'}), {status: 409});
});

test('alert-scoring: disposition validation', async t => {
  for (const d of ALERT_SCORING_SCHEMA.dispositions) {
    const h = await setup(t);
    await h.store.upsertRule({id: 'disp', version: 'v1.0.0', name: 'Disp', threshold: 5, conditions: [{field: 'x', operator: '>', value: 5}], severity: 'WATCH'});
    const fired = await h.store.fireAlert({ruleId: 'disp', ruleVersion: 'v1.0.0', event_id: 'usgs:d1', triggered_at: iso(h.now()), trigger_value: 6, threshold: 5, severity: 'WARNING'});
    const updated = await h.store.updateDisposition(fired.alertId, {disposition: d, disposition_at: iso(h.now())});
    assert.equal(updated.alert.event.disposition, d);
  }
});