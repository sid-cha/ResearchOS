import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm, mkdir, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEventImpactStore, EVENT_IMPACT_SCHEMA} from '../lib/event-impact.mjs';

const BASE = Date.parse('2026-11-12T20:00:00Z');
const iso = value => new Date(value).toISOString();
const quake = (changes = {}) => ({id: 'usgs:fixture-quake', source: 'USGS', title: 'M 6.3 - Controlled earthquake fixture', type: 'EARTHQUAKE', category: 'NATURAL',
  occurredAt: '2020-03-10T04:00:00Z', updatedAt: '2026-11-12T19:00:00Z', publishedAt: '2026-11-12T19:00:00Z', providerFirstSeenAt: '2020-03-10T04:00:00Z',
  sourceUrl: 'https://earthquake.usgs.gov/earthquakes/eventpage/fixture-quake', latitude: 35, longitude: 140, depthKm: 20, magnitude: 6.3,
  knowledgeStatus: 'retrospective_catalog', tsunamiFlag: false, symbols: [], ...changes});

async function setup(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'event-impact-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const filename = join(directory, 'impacts.json');
  let clock = BASE;
  return {
    filename,
    store: createEventImpactStore({filename, now: () => clock, ...options}),
    now: () => clock,
    set: value => { clock = value; },
    advance: milliseconds => { clock += milliseconds; }
  };
}

test('event-impact: first capture creates immutable outcome record with provenance', async t => {
  const h = await setup(t);
  const created = await h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'INFRASTRUCTURE_DAMAGE',
    response_time: 2.5,
    resolution_time: 48,
    outcome_status: 'RESOLVED',
    initial_sector_metrics: {revenue_impact_usd: -5000000, workforce_affected_count: 120},
    provenance: 'REALIZED_OUTCOME',
    confidence_level: 'HIGH'
  });
  assert.equal(created.action, 'created');
  assert.equal(created.eventId, 'usgs:fixture-quake');
  assert.equal(created.revision.event.provenance, 'REALIZED_OUTCOME');
  assert.equal(created.revision.event.disruption_type, 'INFRASTRUCTURE_DAMAGE');
  assert.equal(created.revision.event.response_time, 2.5);
  assert.equal(created.revision.event.resolution_time, 48);
  assert.deepEqual(created.revision.event.initial_sector_metrics, {revenue_impact_usd: -5000000, workforce_affected_count: 120});
  assert.equal(created.revision.event.outcome_status, 'RESOLVED');
  assert.equal(created.revision.event.confidence_level, 'HIGH');
  assert.ok(created.revision.id.startsWith('IMP-'));
  assert.ok(validInstant(created.revision.capturedAt));
});

test('event-impact: outcome provenance distinct from early-warning input data', async t => {
  const h = await setup(t);
  const earlyWarning = await h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'OPERATIONAL_HALT',
    outcome_status: 'ONGOING',
    provenance: 'EARLY_WARNING_INPUT',
    confidence_level: 'MEDIUM'
  });
  assert.equal(earlyWarning.revision.event.provenance, 'EARLY_WARNING_INPUT');

  const realized = await h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'OPERATIONAL_HALT',
    response_time: 1.0,
    resolution_time: 24,
    outcome_status: 'RESOLVED',
    initial_sector_metrics: {production_loss_units: 10000},
    provenance: 'REALIZED_OUTCOME',
    confidence_level: 'HIGH'
  });
  assert.equal(realized.revision.event.provenance, 'REALIZED_OUTCOME');
  assert.notEqual(earlyWarning.revision.id, realized.revision.id);
  assert.equal(realized.revision.version, 2);
});

test('event-impact: immutable outcome records with revision history', async t => {
  const h = await setup(t);
  const first = await h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'SUPPLY_CHAIN_BREAK',
    outcome_status: 'ONGOING',
    initial_sector_metrics: {shipment_delay_days: 5},
    provenance: 'REALIZED_OUTCOME'
  });
  h.advance(3600000);
  const revised = await h.store.addOutcomeRevision('usgs:fixture-quake', {
    timestamp: iso(h.now()),
    status: 'PARTIALLY_RESOLVED',
    sector_metrics: {shipment_delay_days: 2, order_backlog_usd: 500000},
    notes: 'Partial recovery observed',
    provenance: 'OPERATIONAL_METRIC'
  });
  assert.equal(revised.action, 'revised');
  assert.equal(revised.revision.version, 2);
  assert.equal(revised.revision.event.outcome_status, 'PARTIALLY_RESOLVED');
  assert.equal(revised.revision.event.outcome_revisions.length, 1);
  assert.equal(revised.revision.event.outcome_revisions[0].status, 'PARTIALLY_RESOLVED');
  assert.equal(revised.revision.event.outcome_revisions[0].provenance, 'OPERATIONAL_METRIC');

  const record = await h.store.get('usgs:fixture-quake');
  assert.equal(record.latest.outcome_revisions.length, 1);
  assert.equal(record.revisionCount, 2);
});

test('event-impact: sector metrics validation', async t => {
  const h = await setup(t);
  await assert.rejects(h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'INFRASTRUCTURE_DAMAGE',
    initial_sector_metrics: {invalid_metric: 100}
  }), {status: 400});

  await assert.rejects(h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'INFRASTRUCTURE_DAMAGE',
    initial_sector_metrics: {revenue_impact_usd: 'not a number'}
  }), {status: 400});

  const valid = await h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'INFRASTRUCTURE_DAMAGE',
    initial_sector_metrics: {
      revenue_impact_usd: -1000000,
      ebitda_impact_usd: -500000,
      production_loss_units: 1000,
      capacity_utilization_pct: 15,
      shipment_delay_days: 3,
      order_backlog_usd: 200000,
      workforce_affected_count: 50,
      facility_downtime_hours: 72,
      inventory_days_change: 5,
      customer_count_impact: -10,
      market_share_change_bps: -25,
      credit_spread_change_bps: 15
    }
  });
  assert.deepEqual(valid.revision.event.initial_sector_metrics, {
    revenue_impact_usd: -1000000,
    ebitda_impact_usd: -500000,
    production_loss_units: 1000,
    capacity_utilization_pct: 15,
    shipment_delay_days: 3,
    order_backlog_usd: 200000,
    workforce_affected_count: 50,
    facility_downtime_hours: 72,
    inventory_days_change: 5,
    customer_count_impact: -10,
    market_share_change_bps: -25,
    credit_spread_change_bps: 15
  });
});

test('event-impact: disruption type and outcome status validation', async t => {
  const h = await setup(t);
  await assert.rejects(h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'INVALID_TYPE'
  }), {status: 400});

  await assert.rejects(h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'OPERATIONAL_HALT',
    outcome_status: 'INVALID_STATUS'
  }), {status: 400});

  for (const type of EVENT_IMPACT_SCHEMA.disruptionTypes) {
    const result = await h.store.ingest({eventId: `usgs:quake-${type}`, disruption_type: type, outcome_status: 'ONGOING'});
    assert.equal(result.revision.event.disruption_type, type);
  }
  for (const status of EVENT_IMPACT_SCHEMA.outcomeStatuses) {
    const result = await h.store.ingest({eventId: `usgs:quake-status-${status}`, disruption_type: 'OPERATIONAL_HALT', outcome_status: status});
    assert.equal(result.revision.event.outcome_status, status);
  }
});

test('event-impact: provenance type validation', async t => {
  const h = await setup(t);
  await assert.rejects(h.store.ingest({
    eventId: 'usgs:fixture-quake',
    disruption_type: 'OPERATIONAL_HALT',
    provenance: 'INVALID_PROVENANCE'
  }), {status: 400});

  for (const prov of EVENT_IMPACT_SCHEMA.provenanceTypes) {
    const result = await h.store.ingest({eventId: `usgs:quake-prov-${prov}`, disruption_type: 'OPERATIONAL_HALT', provenance: prov});
    assert.equal(result.revision.event.provenance, prov);
  }
});

test('event-impact: list with provenance and disruption_type filters', async t => {
  const h = await setup(t);
  await h.store.ingest({eventId: 'usgs:quake-1', disruption_type: 'INFRASTRUCTURE_DAMAGE', provenance: 'REALIZED_OUTCOME'});
  await h.store.ingest({eventId: 'usgs:quake-2', disruption_type: 'OPERATIONAL_HALT', provenance: 'EARLY_WARNING_INPUT'});
  await h.store.ingest({eventId: 'usgs:quake-3', disruption_type: 'SUPPLY_CHAIN_BREAK', provenance: 'REALIZED_OUTCOME'});

  const all = await h.store.list({limit: 10});
  assert.equal(all.total, 3);

  const realized = await h.store.list({provenance: 'REALIZED_OUTCOME'});
  assert.equal(realized.total, 2);
  assert(realized.events.every(e => e.latest.provenance === 'REALIZED_OUTCOME'));

  const infra = await h.store.list({disruption_type: 'INFRASTRUCTURE_DAMAGE'});
  assert.equal(infra.total, 1);
  assert.equal(infra.events[0].latest.disruption_type, 'INFRASTRUCTURE_DAMAGE');
});

test('event-impact: atCutoff returns correct historical view', async t => {
  const h = await setup(t);
  const first = await h.store.ingest({eventId: 'usgs:fixture-quake', disruption_type: 'OPERATIONAL_HALT', outcome_status: 'ONGOING'});
  h.advance(3600000);
  await h.store.addOutcomeRevision('usgs:fixture-quake', {
    timestamp: iso(h.now()),
    status: 'RESOLVED',
    provenance: 'OFFICIAL_REPORT'
  });

  const atFirst = await h.store.atCutoff('usgs:fixture-quake', first.revision.capturedAt);
  assert.equal(atFirst.status, 'observed');
  assert.equal(atFirst.revision.event.outcome_status, 'ONGOING');
  assert.equal(atFirst.revision.event.outcome_revisions.length, 0);

  const atSecond = await h.store.atCutoff('usgs:fixture-quake', iso(h.now()));
  assert.equal(atSecond.revision.event.outcome_status, 'RESOLVED');
  assert.equal(atSecond.revision.event.outcome_revisions.length, 1);
});

test('event-impact: capacity limits enforced without eviction', async t => {
  const h = await setup(t, {maxEvents: 1, maxRevisions: 2});
  await h.store.ingest({eventId: 'usgs:quake-1', disruption_type: 'OPERATIONAL_HALT'});
  h.advance(1000);
  await h.store.addOutcomeRevision('usgs:quake-1', {timestamp: iso(h.now()), status: 'RESOLVED', provenance: 'OFFICIAL_REPORT'});

  await assert.rejects(h.store.ingest({eventId: 'usgs:quake-2', disruption_type: 'OPERATIONAL_HALT'}), {status: 409});
  await assert.rejects(h.store.addOutcomeRevision('usgs:quake-1', {timestamp: iso(h.now()), status: 'ESCALATED', provenance: 'ANALYST_ASSESSMENT'}), {status: 409});

  const contents = await readFile(h.filename, 'utf8');
  assert.ok(contents.includes('quake-1'));
  assert.ok(!contents.includes('quake-2'));
});

test('event-impact: concurrent captures serialize correctly', async t => {
  const h = await setup(t);
  const results = await Promise.all([
    h.store.ingest({eventId: 'usgs:quake-a', disruption_type: 'OPERATIONAL_HALT'}),
    h.store.ingest({eventId: 'usgs:quake-b', disruption_type: 'SUPPLY_CHAIN_BREAK'}),
    h.store.ingest({eventId: 'usgs:quake-c', disruption_type: 'INFRASTRUCTURE_DAMAGE'})
  ]);
  assert.equal(results.length, 3);
  assert.equal((await h.store.list()).total, 3);
});

test('event-impact: schema validation rejects malformed input', async t => {
  const h = await setup(t);
  await assert.rejects(h.store.ingest({eventId: 'invalid-id', disruption_type: 'OPERATIONAL_HALT'}), {status: 400});
  await assert.rejects(h.store.ingest({eventId: 'usgs:fixture-quake', disruption_type: 'OPERATIONAL_HALT', response_time: -1}), {status: 400});
  await assert.rejects(h.store.ingest({eventId: 'usgs:fixture-quake', disruption_type: 'OPERATIONAL_HALT', confidence_level: 'INVALID'}), {status: 400});
  await assert.rejects(h.store.ingest({eventId: 'usgs:fixture-quake', disruption_type: 'OPERATIONAL_HALT', source_urls: ['javascript:alert(1)']}), {status: 400});
});

test('event-impact: revision pagination and content hash lookup', async t => {
  const h = await setup(t);
  const first = await h.store.ingest({eventId: 'usgs:fixture-quake', disruption_type: 'OPERATIONAL_HALT', outcome_status: 'ONGOING'});
  h.advance(1000);
  await h.store.addOutcomeRevision('usgs:fixture-quake', {timestamp: iso(h.now()), status: 'RESOLVED', provenance: 'OFFICIAL_REPORT'});
  h.advance(1000);
  await h.store.addOutcomeRevision('usgs:fixture-quake', {timestamp: iso(h.now()), status: 'ESCALATED', provenance: 'ANALYST_ASSESSMENT'});

  const revs = await h.store.revisions('usgs:fixture-quake', {limit: 1});
  assert.equal(revs.revisions[0].version, 1);
  const next = await h.store.revisions('usgs:fixture-quake', {limit: 1, cursor: revs.nextCursor});
  assert.equal(next.revisions[0].version, 2);

  const byHash = await h.store.findRevision('usgs:fixture-quake', {contentHash: first.revision.contentHash});
  assert.equal(byHash.version, 1);
});

function validInstant(x) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(x)) return false;
  return Number.isFinite(Date.parse(x));
}