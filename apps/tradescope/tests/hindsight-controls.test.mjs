import test from 'node:test';
import assert from 'node:assert/strict';
import {createHindsightController, createHindsightStore} from '../lib/hindsight-controls.mjs';

test('createHindsightController validates replay request', () => {
  const c = createHindsightController();
  const result = c.validateReplay({
    query: {type: 'precursor', source: 'FAA_SAFETY_AUDIT'},
    cutoff: '2025-06-15',
    allowed_sources: ['FAA_SAFETY_AUDIT'],
    strict_mode: true
  });
  assert.equal(result.valid, true);
  assert.equal(result.request.cutoff, '2025-06-15');
});

test('createHindsightController rejects invalid cutoff', () => {
  const c = createHindsightController();
  assert.throws(() => c.validateReplay({
    query: {}, cutoff: 'invalid-date'
  }), /cutoff must be a valid YYYY-MM-DD date/);
});

test('checkSourceRecords detects SOURCE_AFTER_CUTOFF', () => {
  const c = createHindsightController();
  const records = [
    {id: 's1', published_at: '2025-06-20T10:00:00Z'},
    {id: 's2', published_at: '2025-06-10T10:00:00Z'}
  ];
  const result = c.checkSourceRecords(records, '2025-06-15');
  assert.equal(result.clean, false);
  assert.equal(result.violations.length, 1);
  assert.equal(result.violations[0].type, 'SOURCE_AFTER_CUTOFF');
  assert.equal(result.violations[0].value, '2025-06-20T10:00:00Z');
});

test('checkSourceRecords detects VALUE_AFTER_CUTOFF on updated_at', () => {
  const c = createHindsightController();
  const records = [{id: 's1', updated_at: '2025-06-20T10:00:00Z'}];
  const result = c.checkSourceRecords(records, '2025-06-15');
  assert.equal(result.clean, false);
  assert.equal(result.violations[0].type, 'VALUE_AFTER_CUTOFF');
});

test('checkSourceRecords passes when all records are before cutoff', () => {
  const c = createHindsightController();
  const records = [
    {id: 's1', published_at: '2025-06-10T10:00:00Z'},
    {id: 's2', published_at: '2025-06-14T10:00:00Z'}
  ];
  const result = c.checkSourceRecords(records, '2025-06-15');
  assert.equal(result.clean, true);
  assert.equal(result.violations.length, 0);
});

test('checkEntityMappings detects ISSUER_MAPPING_AFTER_EVENT', () => {
  const c = createHindsightController();
  const mappings = [{id: 'm1', effective_date: '2025-07-01'}];
  const result = c.checkEntityMappings(mappings, '2025-06-15', '2025-06-20');
  assert.equal(result.clean, false);
  assert.equal(result.violations[0].type, 'ISSUER_MAPPING_AFTER_EVENT');
});

test('checkDataRevisions detects REVISED_DATA_USED', () => {
  const c = createHindsightController();
  const records = [{id: 'r1', revision_date: '2025-06-20'}];
  const result = c.checkDataRevisions(records, '2025-06-15');
  assert.equal(result.clean, false);
  assert.equal(result.violations[0].type, 'REVISED_DATA_USED');
});

test('filterByCutoff removes records after cutoff', () => {
  const c = createHindsightController();
  const records = [
    {id: 's1', published_at: '2025-06-10T10:00:00Z'},
    {id: 's2', published_at: '2025-06-20T10:00:00Z'},
    {id: 's3', published_at: '2025-06-15T10:00:00Z'}
  ];
  const filtered = c.filterByCutoff(records, '2025-06-15');
  assert.equal(filtered.length, 2);
  assert.ok(filtered.every(r => Date.parse(r.published_at) <= Date.parse('2025-06-15T23:59:59Z')));
});

test('createReplaySnapshot produces deterministic hash', () => {
  const c = createHindsightController();
  const request = {query: {}, cutoff: '2025-06-15'};
  const results = [{id: 'r1'}];
  const violations = [];
  const snap1 = c.createReplaySnapshot(request, results, violations);
  const snap2 = c.createReplaySnapshot(request, results, violations);
  assert.equal(snap1.replay_hash, snap2.replay_hash);
  assert.equal(snap1.replay_hash.length, 64);
});

test('hindsight store saves and retrieves snapshots', async () => {
  const store = createHindsightStore({filename: '.local-data/test-hindsight.json'});
  const controller = createHindsightController();
  const request = {query: {}, cutoff: '2025-06-15'};
  const results = [{id: 'r1'}];
  const violations = [];
  const snapshot = controller.createReplaySnapshot(request, results, violations);
  await store.save(snapshot);
  const listed = await store.list({limit: 10});
  assert.equal(listed.total, 1);
  const retrieved = await store.get(snapshot.replay_hash);
  assert.equal(retrieved.replay_hash, snapshot.replay_hash);
});