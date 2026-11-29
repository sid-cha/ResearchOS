import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createDocumentRecord, updateDocumentRecord, verifyExcerptAgainstSource, createDocumentStore, createDocumentApi} from '../lib/operator-documents.mjs';

const now = () => new Date('2026-11-13T17:00:00Z');
const validRecord = () => ({
  document_id: 'doc-test-001',
  document_type: 'EPA_FRS_FACILITY',
  url: 'https://www.epa.gov/frs/frs-query?registry_id=110000538525',
  retrieved_at: '2026-01-15',
  official_published_date: '2026-01-10',
  effective_date: '2025-01-01',
  excerpts: [
    {text: 'Facility operated by Mosaic Fertilizer LLC', location: 'Section 1', verification_status: 'UNVERIFIED'},
    {text: 'Permit issued 2025-01-01', location: 'Section 2', verification_status: 'UNVERIFIED'}
  ],
  source_metadata: {registry_id: '110000538525'},
  notes: 'Test document'
});

test('createDocumentRecord generates valid record with retrieval hash', () => {
  const record = createDocumentRecord(validRecord(), {now});
  assert.equal(record.document_id, 'doc-test-001');
  assert.equal(record.document_type, 'EPA_FRS_FACILITY');
  assert.equal(record.url, 'https://www.epa.gov/frs/frs-query?registry_id=110000538525');
  assert.equal(record.retrieved_at, '2026-01-15');
  assert.equal(record.retrieval_hash.length, 64);
  assert.equal(record.official_published_date, '2026-01-10');
  assert.equal(record.effective_date, '2025-01-01');
  assert.equal(record.amendment_date, null);
  assert.equal(record.verification_status, 'UNVERIFIED');
  assert(record.excerpts.length === 2);
  assert.equal(record.excerpts[0].verification_status, 'UNVERIFIED');
});

test('createDocumentRecord auto-generates document_id if not provided', () => {
  const record = createDocumentRecord({...validRecord(), document_id: undefined}, {now});
  assert(record.document_id.startsWith('doc-'));
  assert.equal(record.document_id.length, 20);
});

test('createDocumentRecord rejects invalid document_type', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), document_type: 'INVALID'}, {now}), /document_type/);
});

test('createDocumentRecord rejects invalid url', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), url: 'http://evil.invalid'}, {now}), /url/);
  assert.throws(() => createDocumentRecord({...validRecord(), url: 'https://user:pass@example.com'}, {now}), /url/);
});

test('createDocumentRecord rejects invalid retrieved_at', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), retrieved_at: '2026-13-01'}, {now}), /retrieved_at/);
});

test('createDocumentRecord rejects invalid official_published_date', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), official_published_date: '01-01-2026'}, {now}), /official_published_date/);
});

test('createDocumentRecord rejects invalid excerpts', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), excerpts: [{text: '', verification_status: 'UNVERIFIED'}]}, {now}), /excerpt.text/);
  assert.throws(() => createDocumentRecord({...validRecord(), excerpts: [{text: 'Valid', verification_status: 'INVALID'}]}, {now}), /verification_status/);
  assert.throws(() => createDocumentRecord({...validRecord(), excerpts: [{text: 'x'.repeat(10001), verification_status: 'UNVERIFIED'}]}, {now}), /excerpt.text/);
});

test('createDocumentRecord rejects invalid source_documents retrieval_hash', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), source_documents: [{url: 'https://www.epa.gov', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'invalid'}]}, {now}), /retrieval_hash/);
});

test('createDocumentRecord rejects unknown fields', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), unknown_field: 'value'}, {now}), /Unknown document field/);
});

test('updateDocumentRecord updates retrieval hash when url changes', () => {
  const original = createDocumentRecord(validRecord(), {now});
  const updated = updateDocumentRecord(original, {url: 'https://www.epa.gov/frs/frs-query?registry_id=110000538526'}, {now});
  assert.notEqual(updated.retrieval_hash, original.retrieval_hash);
  assert.equal(updated.url, 'https://www.epa.gov/frs/frs-query?registry_id=110000538526');
});

test('updateDocumentRecord preserves retrieval hash when only notes change', () => {
  const original = createDocumentRecord(validRecord(), {now});
  const updated = updateDocumentRecord(original, {notes: 'Updated notes'}, {now});
  assert.equal(updated.retrieval_hash, original.retrieval_hash);
  assert.equal(updated.notes, 'Updated notes');
});

test('verifyExcerptAgainstSource returns VERIFIED for exact match', () => {
  const excerpt = {text: 'Facility operated by Mosaic Fertilizer LLC', verification_status: 'UNVERIFIED'};
  const source = 'The facility is operated by Mosaic Fertilizer LLC under permit.';
  const result = verifyExcerptAgainstSource(excerpt, source);
  assert.equal(result.verified, true);
  assert.equal(result.status, 'VERIFIED');
  assert.equal(result.matchScore, 1.0);
});

test('verifyExcerptAgainstSource returns VERIFIED for fuzzy match above threshold', () => {
  const excerpt = {text: 'Facility operated by Mosaic Fertilizer LLC', verification_status: 'UNVERIFIED'};
  const source = 'The facility operated by Mosaic Fertilizer LLC under permit.';
  const result = verifyExcerptAgainstSource(excerpt, source, {fuzzyThreshold: 0.9});
  assert.equal(result.verified, true);
  assert.equal(result.status, 'VERIFIED');
  assert(result.matchScore >= 0.9);
});

test('verifyExcerptAgainstSource returns CONFLICTING for partial match', () => {
  const excerpt = {text: 'Facility operated by Mosaic Fertilizer LLC', verification_status: 'UNVERIFIED'};
  const source = 'The plant is run by a different company entirely.';
  const result = verifyExcerptAgainstSource(excerpt, source);
  assert.equal(result.verified, false);
  assert.equal(result.status, 'CONFLICTING');
  assert(result.matchScore < 0.95);
});

test('verifyExcerptAgainstSource returns SOURCE_UNAVAILABLE when source missing', () => {
  const excerpt = {text: 'Facility operated by Mosaic Fertilizer LLC', verification_status: 'UNVERIFIED'};
  const result = verifyExcerptAgainstSource(excerpt, '');
  assert.equal(result.verified, false);
  assert.equal(result.status, 'SOURCE_UNAVAILABLE');
  assert.equal(result.matchScore, 0);
});

test('verifyExcerptAgainstSource rejects missing excerpt text', () => {
  assert.throws(() => verifyExcerptAgainstSource({}, 'source'), /Excerpt text required/);
});

async function setupStore(t) {
  const dir = await mkdtemp(join(tmpdir(), 'doc-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'documents.json');
  return createDocumentStore({filename, now, maxRecords: 100});
}

test('document store upsert and get', async t => {
  const store = await setupStore(t);
  const record = createDocumentRecord(validRecord(), {now});
  const upserted = await store.upsert(record);
  assert.equal(upserted.document_id, record.document_id);
  const fetched = await store.get(record.document_id);
  assert.equal(fetched.document_id, record.document_id);
  assert.equal(fetched.document_type, record.document_type);
});

test('document store upsert updates existing', async t => {
  const store = await setupStore(t);
  const record = createDocumentRecord(validRecord(), {now});
  await store.upsert(record);
  const updated = await store.upsert({...record, verification_status: 'VERIFIED', notes: 'Verified'});
  assert.equal(updated.verification_status, 'VERIFIED');
  assert.equal(updated.notes, 'Verified');
  const fetched = await store.get(record.document_id);
  assert.equal(fetched.verification_status, 'VERIFIED');
});

test('document store list with filters', async t => {
  const store = await setupStore(t);
  await store.upsert(createDocumentRecord(validRecord(), {now}));
  await store.upsert(createDocumentRecord({...validRecord(), document_id: 'doc-test-002', document_type: 'SEC_EXHIBIT_21'}, {now}));
  const all = await store.list({limit: 10});
  assert.equal(all.total, 2);
  const byType = await store.list({document_type: 'EPA_FRS_FACILITY'});
  assert.equal(byType.total, 1);
  const byStatus = await store.list({verification_status: 'UNVERIFIED'});
  assert.equal(byStatus.total, 2);
});

test('document store verifyExcerpts updates excerpt statuses', async t => {
  const store = await setupStore(t);
  const record = createDocumentRecord(validRecord(), {now});
  await store.upsert(record);
  const sourceMap = {
    'https://www.epa.gov/frs/frs-query?registry_id=110000538525': 'Facility operated by Mosaic Fertilizer LLC. Permit issued 2025-01-01.'
  };
  const result = await store.verifyExcerpts(record.document_id, sourceMap);
  assert.equal(result.allVerified, true);
  assert.equal(result.record.excerpts[0].verification_status, 'VERIFIED');
  assert.equal(result.record.excerpts[1].verification_status, 'VERIFIED');
  assert.equal(result.record.verification_status, 'VERIFIED');
});

test('document store verifyExcerpts marks CONFLICTING when mismatch', async t => {
  const store = await setupStore(t);
  const record = createDocumentRecord(validRecord(), {now});
  await store.upsert(record);
  const sourceMap = {
    'https://www.epa.gov/frs/frs-query?registry_id=110000538525': 'Facility operated by Different Company Inc.'
  };
  const result = await store.verifyExcerpts(record.document_id, sourceMap);
  assert.equal(result.allVerified, false);
  assert.equal(result.record.excerpts[0].verification_status, 'CONFLICTING');
  assert.equal(result.record.verification_status, 'CONFLICTING');
});

test('document store verifyExcerpts uses location as key when provided', async t => {
  const store = await setupStore(t);
  const record = createDocumentRecord({
    ...validRecord(),
    excerpts: [
      {text: 'Section 1 content', location: 'Section 1', verification_status: 'UNVERIFIED'},
      {text: 'Section 2 content', location: 'Section 2', verification_status: 'UNVERIFIED'}
    ]
  }, {now});
  await store.upsert(record);
  const sourceMap = {
    'Section 1': 'Section 1 content here',
    'Section 2': 'Section 2 content here'
  };
  const result = await store.verifyExcerpts(record.document_id, sourceMap);
  assert.equal(result.allVerified, true);
});

test('document store integrity check', async t => {
  const store = await setupStore(t);
  await store.upsert(createDocumentRecord(validRecord(), {now}));
  const integrity = await store.integrity();
  assert.equal(integrity.integrity, 'DOCUMENT_STORE_VALID');
  assert.equal(integrity.recordCount, 1);
});

test('document store rejects beyond capacity', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'doc-cap-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'documents.json');
  const store = createDocumentStore({filename, now, maxRecords: 1});
  await store.upsert(createDocumentRecord(validRecord(), {now}));
  await assert.rejects(store.upsert(createDocumentRecord({...validRecord(), document_id: 'doc-test-002'}, {now})), /capacity/);
});

test('document API returns 403 when disabled', async t => {
  const store = await setupStore(t);
  const api = createDocumentApi({store, enabled: false});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/operator-documents/';
  const res = await fetch(base + 'catalog');
  assert.equal(res.status, 403);
});

test('document API catalog when enabled', async t => {
  const store = await setupStore(t);
  const api = createDocumentApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/operator-documents/';
  const res = await fetch(base + 'catalog');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.source, 'OPERATOR_DOCUMENTS');
  assert.equal(data.enabled, true);
});

test('document API upsert and get via HTTP', async t => {
  const store = await setupStore(t);
  const api = createDocumentApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/operator-documents/';
  const record = createDocumentRecord(validRecord(), {now});
  const postRes = await fetch(base + 'upsert', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(record)});
  assert.equal(postRes.status, 201);
  const getRes = await fetch(base + 'record?document_id=' + record.document_id);
  assert.equal(getRes.status, 200);
  const fetched = await getRes.json();
  assert.equal(fetched.document_id, record.document_id);
});

test('document API verify-excerpts via HTTP', async t => {
  const store = await setupStore(t);
  const api = createDocumentApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/operator-documents/';
  const record = createDocumentRecord(validRecord(), {now});
  await store.upsert(record);
  const sourceMap = {'https://www.epa.gov/frs/frs-query?registry_id=110000538525': 'Facility operated by Mosaic Fertilizer LLC. Permit issued 2025-01-01.'};
  const verifyRes = await fetch(base + 'verify-excerpts?document_id=' + record.document_id, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(sourceMap)
  });
  assert.equal(verifyRes.status, 200);
  const result = await verifyRes.json();
  assert.equal(result.allVerified, true);
});

test('document record retrieval hash is deterministic', () => {
  const r1 = createDocumentRecord(validRecord(), {now});
  const r2 = createDocumentRecord(validRecord(), {now});
  assert.equal(r1.retrieval_hash, r2.retrieval_hash);
});

test('document record retrieval hash changes with different url', () => {
  const r1 = createDocumentRecord(validRecord(), {now});
  const r2 = createDocumentRecord({...validRecord(), url: 'https://www.epa.gov/frs/frs-query?registry_id=110000538526'}, {now});
  assert.notEqual(r1.retrieval_hash, r2.retrieval_hash);
});

test('document record rejects unknown fields', () => {
  assert.throws(() => createDocumentRecord({...validRecord(), unknown_field: 'value'}, {now}), /Unknown document field/);
});

test('document store rejects tampered file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'doc-tamper-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'documents.json');
  const store = createDocumentStore({filename, now, maxRecords: 10});
  await store.upsert(createDocumentRecord(validRecord(), {now}));
  const content = await readFile(filename, 'utf8');
  const tampered = content.replace('Mosaic Fertilizer LLC', 'Tampered Entity');
  await import('node:fs/promises').then(fs => fs.writeFile(filename, tampered));
  await assert.rejects(store.integrity(), /schema/);
});

test('document store rejects tampered file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'doc-tamper-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'documents.json');
  const store = createDocumentStore({filename, now, maxRecords: 10});
  await store.upsert(createDocumentRecord(validRecord(), {now}));
  const content = await readFile(filename, 'utf8');
  const tampered = content.replace('Mosaic Fertilizer LLC', 'Tampered Entity');
  await import('node:fs/promises').then(fs => fs.writeFile(filename, tampered));
  await assert.rejects(store.integrity(), /schema/);
});

import {createEpaFrsDocumentFetcher, createSecDocumentFetcher, createStatePermitFetcher} from '../lib/operator-documents.mjs';

test('createEpaFrsDocumentFetcher catalog', () => {
  const fetcher = createEpaFrsDocumentFetcher({now});
  const catalog = fetcher.catalog();
  assert.equal(catalog.source, 'EPA_FRS');
  assert(catalog.documentTypes.includes('EPA_FRS_FACILITY'));
  assert(catalog.documentTypes.includes('EPA_FRS_PERMIT'));
});

test('createSecDocumentFetcher catalog', () => {
  const fetcher = createSecDocumentFetcher({now, env: {SEC_USER_AGENT: 'Test App test@example.com'}});
  const catalog = fetcher.catalog();
  assert.equal(catalog.source, 'SEC_EDGAR');
  assert(catalog.documentTypes.includes('SEC_EXHIBIT_21'));
  assert(catalog.documentTypes.includes('SEC_FILING_SUBSECTION'));
});

test('createStatePermitFetcher catalog', () => {
  const fetcher = createStatePermitFetcher({now});
  const catalog = fetcher.catalog();
  assert.equal(catalog.source, 'STATE_PERMITS');
  assert(catalog.states.includes('TX'));
  assert(catalog.states.includes('CA'));
});