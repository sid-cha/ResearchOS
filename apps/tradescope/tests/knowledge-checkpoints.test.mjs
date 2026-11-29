import test from 'node:test';
import assert from 'node:assert/strict';
import {createCheckpoint, createCheckpointStore, verifyCheckpointIntegrity} from '../lib/knowledge-checkpoints.mjs';

test('createCheckpoint builds a valid checkpoint with content hash', () => {
  const cp = createCheckpoint({
    id: 'cp-001',
    cutoff_date: '2025-06-15',
    sources: [{
      id: 'src-1',
      type: 'OFFICIAL_DOCUMENT',
      content_hash: 'a'.repeat(64),
      retrieved_at: '2025-06-15T10:00:00Z',
      issue_date: '2025-06-01',
      revision_date: null,
      timezone: 'UTC',
      size_bytes: 1024,
      url: 'https://example.com/doc.pdf'
    }],
    dataset_versions: [{
      name: 'FAA_NAS_STATUS',
      version: '2025.06',
      retrieved_at: '2025-06-15T10:00:00Z'
    }],
    parameters: {
      timezone: 'UTC',
      dedupe_window_ms: 86400000,
      clustering_config: {},
      corroboration_config: {},
      precursor_config: {}
    }
  });
  assert.equal(cp.id, 'cp-001');
  assert.equal(cp.cutoff_date, '2025-06-15');
  assert.equal(cp.content_hash.length, 64);
  assert.match(cp.content_hash, /^[a-f0-9]{64}$/);
  assert.equal(cp.sources.length, 1);
  assert.equal(cp.dataset_versions.length, 1);
});

test('createCheckpoint rejects invalid source type', () => {
  assert.throws(() => createCheckpoint({
    cutoff_date: '2025-06-15',
    sources: [{id: 's1', type: 'INVALID_TYPE', content_hash: 'a'.repeat(64), retrieved_at: '2025-06-15T10:00:00Z'}],
    dataset_versions: [],
    parameters: {}
  }), /source.type must be one of/);
});

test('createCheckpoint rejects invalid content hash', () => {
  assert.throws(() => createCheckpoint({
    cutoff_date: '2025-06-15',
    sources: [{id: 's1', type: 'OFFICIAL_DOCUMENT', content_hash: 'invalid', retrieved_at: '2025-06-15T10:00:00Z'}],
    dataset_versions: [],
    parameters: {}
  }), /content_hash must be a valid SHA-256/);
});

import {createHash} from 'node:crypto';

test('verifyCheckpointIntegrity passes when artifacts match', () => {
  const sourceContent = 'test document content for hashing';
  const sourceHash = createHash('sha256').update(sourceContent, 'utf8').digest('hex');
  // Create checkpoint using the function which computes content_hash correctly
  const cp = createCheckpoint({
    cutoff_date: '2025-06-15',
    sources: [{
      id: 'src-1',
      type: 'OFFICIAL_DOCUMENT',
      content_hash: sourceHash,
      retrieved_at: '2025-06-15T10:00:00Z',
      issue_date: '2025-06-01',
      timezone: 'UTC',
      size_bytes: Buffer.byteLength(sourceContent, 'utf8')
    }],
    dataset_versions: [],
    parameters: {}
  });
  // Verify with matching artifact
  const artifacts = [{id: 'src-1', content: sourceContent, size_bytes: Buffer.byteLength(sourceContent, 'utf8')}];
  const result = verifyCheckpointIntegrity(cp, artifacts);
  assert.equal(result.valid, true);
  assert.equal(result.issues.length, 0);
});

test('verifyCheckpointIntegrity fails on hash mismatch', () => {
  const cp = createCheckpoint({
    cutoff_date: '2025-06-15',
    sources: [{
      id: 'src-1',
      type: 'OFFICIAL_DOCUMENT',
      content_hash: 'a'.repeat(64),
      retrieved_at: '2025-06-15T10:00:00Z',
      issue_date: '2025-06-01',
      timezone: 'UTC',
      size_bytes: 1024
    }],
    dataset_versions: [],
    parameters: {}
  });
  const artifacts = [{id: 'src-1', content: 'b'.repeat(64), size_bytes: 1024}];
  const result = verifyCheckpointIntegrity(cp, artifacts);
  assert.equal(result.valid, false);
  assert.ok(result.issues.some(i => i.type === 'HASH_MISMATCH'));
});

test('verifyCheckpointIntegrity fails on missing artifact', () => {
  const cp = createCheckpoint({
    cutoff_date: '2025-06-15',
    sources: [{
      id: 'src-1',
      type: 'OFFICIAL_DOCUMENT',
      content_hash: 'a'.repeat(64),
      retrieved_at: '2025-06-15T10:00:00Z',
      issue_date: '2025-06-01',
      timezone: 'UTC',
      size_bytes: 1024
    }],
    dataset_versions: [],
    parameters: {}
  });
  const artifacts = [];
  const result = verifyCheckpointIntegrity(cp, artifacts);
  assert.equal(result.valid, false);
  assert.ok(result.issues.some(i => i.type === 'MISSING_ARTIFACT'));
});

test('checkpoint store persists and retrieves checkpoints', async () => {
  const store = createCheckpointStore({filename: '.local-data/test-checkpoints.json'});
  const cp = createCheckpoint({
    id: 'cp-store-1',
    cutoff_date: '2025-06-15',
    sources: [{id: 's1', type: 'OFFICIAL_DOCUMENT', content_hash: 'a'.repeat(64), retrieved_at: '2025-06-15T10:00:00Z'}],
    dataset_versions: [],
    parameters: {}
  });
  await store.save(cp);
  const listed = await store.list({limit: 10});
  assert.equal(listed.total, 1);
  assert.equal(listed.checkpoints[0].id, 'cp-store-1');
  const retrieved = await store.get('cp-store-1');
  assert.equal(retrieved.cutoff_date, '2025-06-15');
});

test('checkpoint store upserts by id', async () => {
  const store = createCheckpointStore({filename: '.local-data/test-checkpoints2.json'});
  const cp1 = createCheckpoint({
    id: 'cp-upsert',
    cutoff_date: '2025-06-15',
    sources: [{id: 's1', type: 'OFFICIAL_DOCUMENT', content_hash: 'a'.repeat(64), retrieved_at: '2025-06-15T10:00:00Z'}],
    dataset_versions: [],
    parameters: {}
  });
  await store.save(cp1);
  const cp2 = createCheckpoint({
    id: 'cp-upsert',
    cutoff_date: '2025-06-20',
    sources: [{id: 's1', type: 'OFFICIAL_DOCUMENT', content_hash: 'b'.repeat(64), retrieved_at: '2025-06-20T10:00:00Z'}],
    dataset_versions: [],
    parameters: {}
  });
  await store.save(cp2);
  const listed = await store.list({limit: 10});
  assert.equal(listed.total, 1);
  assert.equal(listed.checkpoints[0].cutoff_date, '2025-06-20');
});