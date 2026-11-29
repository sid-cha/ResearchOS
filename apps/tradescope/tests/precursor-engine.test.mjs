import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrecursor, createPrecursorStore, evaluatePrecursorAtCutoff} from '../lib/precursor-engine.mjs';

test('createPrecursor builds a valid record with computed evidence hash', () => {
  const p = createPrecursor({
    id: 'test-001',
    source: 'FAA_SAFETY_AUDIT',
    category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'Runway lighting degradation at KJFK',
    description: 'Audit found 40% of runway edge lights below minimum intensity',
    publication_date: '2025-06-15',
    knowledge_cutoff: '2025-06-15',
    lead_time_days: 180,
    hypothesis: 'Degraded lighting increases low-visibility incident risk',
    falsifiable_trigger: 'No increase in low-visibility incidents over 180 days',
    false_positive_risk: 0.3,
    affected_entities: [{type: 'FACILITY', identifier: 'KJFK'}],
    source_document_url: 'https://example.com/audit.pdf',
    source_document_hash: 'a'.repeat(64),
    retrieval_date: '2025-06-16'
  });
  assert.equal(p.id, 'test-001');
  assert.equal(p.source, 'FAA_SAFETY_AUDIT');
  assert.equal(p.evidence_hash.length, 64);
  assert.match(p.evidence_hash, /^[a-f0-9]{64}$/);
});

test('createPrecursor rejects invalid source', () => {
  assert.throws(() => createPrecursor({
    source: 'INVALID_SOURCE',
    category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'Test',
    description: 'Test',
    publication_date: '2025-06-15',
    knowledge_cutoff: '2025-06-15',
    lead_time_days: 180,
    hypothesis: 'H',
    falsifiable_trigger: 'T',
    false_positive_risk: 0.3,
    affected_entities: [],
    source_document_url: 'https://example.com',
    source_document_hash: 'a'.repeat(64)
  }), /source must be one of/);
});

test('createPrecursor rejects knowledge_cutoff before publication_date', () => {
  assert.throws(() => createPrecursor({
    source: 'FAA_SAFETY_AUDIT',
    category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'Test',
    description: 'Test',
    publication_date: '2025-06-15',
    knowledge_cutoff: '2025-06-10',
    lead_time_days: 180,
    hypothesis: 'H',
    falsifiable_trigger: 'T',
    false_positive_risk: 0.3,
    affected_entities: [],
    source_document_url: 'https://example.com',
    source_document_hash: 'a'.repeat(64)
  }), /knowledge_cutoff cannot be before publication_date/);
});

test('evaluatePrecursorAtCutoff returns eligible when cutoff is after knowledge_cutoff', () => {
  const p = createPrecursor({
    source: 'FAA_SAFETY_AUDIT',
    category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'Test',
    description: 'Test',
    publication_date: '2025-06-15',
    knowledge_cutoff: '2025-06-15',
    lead_time_days: 180,
    hypothesis: 'H',
    falsifiable_trigger: 'T',
    false_positive_risk: 0.3,
    affected_entities: [],
    source_document_url: 'https://example.com',
    source_document_hash: 'a'.repeat(64)
  });
  const result = evaluatePrecursorAtCutoff(p, '2025-07-01');
  assert.equal(result.eligible, true);
  assert.ok(result.leadTimeRemaining <= 180);
});

test('evaluatePrecursorAtCutoff returns ineligible when cutoff is before publication_date', () => {
  const p = createPrecursor({
    source: 'FAA_SAFETY_AUDIT',
    category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'Test',
    description: 'Test',
    publication_date: '2025-06-15',
    knowledge_cutoff: '2025-06-15',
    lead_time_days: 180,
    hypothesis: 'H',
    falsifiable_trigger: 'T',
    false_positive_risk: 0.3,
    affected_entities: [],
    source_document_url: 'https://example.com',
    source_document_hash: 'a'.repeat(64)
  });
  const result = evaluatePrecursorAtCutoff(p, '2025-06-10');
  assert.equal(result.eligible, false);
  assert.equal(result.reason, 'Publication date is after cutoff');
});

test('precursor store persists and retrieves records', async () => {
  const store = createPrecursorStore({filename: '.local-data/test-precursors.json'});
  const p = createPrecursor({
    source: 'NTSB_REPORT',
    category: 'RECURRING_OUTAGE_PATTERN',
    title: 'Recurring radar outages',
    description: 'Multiple radar failures at KLAX',
    publication_date: '2025-05-01',
    knowledge_cutoff: '2025-05-01',
    lead_time_days: 90,
    hypothesis: 'Radar maintenance backlog causes outages',
    falsifiable_trigger: 'No radar outages for 90 days',
    false_positive_risk: 0.2,
    affected_entities: [{type: 'FACILITY', identifier: 'KLAX'}],
    source_document_url: 'https://example.com/ntsb.pdf',
    source_document_hash: 'b'.repeat(64)
  });
  await store.upsert(p);
  const listed = await store.list({limit: 10});
  assert.equal(listed.total, 1);
  assert.equal(listed.records[0].id, p.id);
  const retrieved = await store.get(p.id);
  assert.equal(retrieved.title, p.title);
});

test('precursor store filters by source and category', async () => {
  const store = createPrecursorStore({filename: '.local-data/test-precursors2.json'});
  await store.upsert(createPrecursor({
    id: 'p1', source: 'FAA_SAFETY_AUDIT', category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'T1', description: 'D', publication_date: '2025-01-01', knowledge_cutoff: '2025-01-01',
    lead_time_days: 100, hypothesis: 'H', falsifiable_trigger: 'T', false_positive_risk: 0.1,
    affected_entities: [], source_document_url: 'https://a.com', source_document_hash: 'a'.repeat(64)
  }));
  await store.upsert(createPrecursor({
    id: 'p2', source: 'NTSB_REPORT', category: 'RECURRING_OUTAGE_PATTERN',
    title: 'T2', description: 'D', publication_date: '2025-01-01', knowledge_cutoff: '2025-01-01',
    lead_time_days: 100, hypothesis: 'H', falsifiable_trigger: 'T', false_positive_risk: 0.1,
    affected_entities: [], source_document_url: 'https://b.com', source_document_hash: 'b'.repeat(64)
  }));
  const bySource = await store.list({source: 'FAA_SAFETY_AUDIT'});
  assert.equal(bySource.total, 1);
  assert.equal(bySource.records[0].id, 'p1');
  const byCategory = await store.list({category: 'RECURRING_OUTAGE_PATTERN'});
  assert.equal(byCategory.total, 1);
  assert.equal(byCategory.records[0].id, 'p2');
});

test('precursor store filters by eligibleAt cutoff', async () => {
  const store = createPrecursorStore({filename: '.local-data/test-precursors3.json'});
  await store.upsert(createPrecursor({
    id: 'p1', source: 'FAA_SAFETY_AUDIT', category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'T1', description: 'D', publication_date: '2025-06-15', knowledge_cutoff: '2025-06-15',
    lead_time_days: 100, hypothesis: 'H', falsifiable_trigger: 'T', false_positive_risk: 0.1,
    affected_entities: [], source_document_url: 'https://a.com', source_document_hash: 'a'.repeat(64)
  }));
  await store.upsert(createPrecursor({
    id: 'p2', source: 'FAA_SAFETY_AUDIT', category: 'INFRASTRUCTURE_DEGRADATION',
    title: 'T2', description: 'D', publication_date: '2025-07-01', knowledge_cutoff: '2025-07-01',
    lead_time_days: 100, hypothesis: 'H', falsifiable_trigger: 'T', false_positive_risk: 0.1,
    affected_entities: [], source_document_url: 'https://b.com', source_document_hash: 'b'.repeat(64)
  }));
  const eligible = await store.list({eligibleAt: '2025-06-20'});
  assert.equal(eligible.total, 1);
  assert.equal(eligible.records[0].id, 'p1');
});