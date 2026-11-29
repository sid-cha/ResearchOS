import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createCrosswalkRecord, updateCrosswalkRecord, verifyCrosswalkEvidence, createCrosswalkStore, createCrosswalkApi} from '../lib/exposure-crosswalk.mjs';

const now = () => new Date('2026-11-13T17:00:00Z');
const validRecord = () => ({
  facility_id: 'epa-frs-110000538525',
  operator_legal_entity: 'Mosaic Fertilizer LLC',
  sec_cik: '0001285785',
  ownership_effective_date: '2025-01-01',
  evidence_excerpts: ['EPA FRS shows facility operated by Mosaic Fertilizer LLC', 'SEC Exhibit 21 lists Mosaic Fertilizer LLC as subsidiary'],
  source_documents: [
    {url: 'https://www.epa.gov/frs/frs-query?registry_id=110000538525', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'a'.repeat(64)},
    {url: 'https://www.sec.gov/Archives/edgar/data/1285785/000128578525000001/exhibit21.htm', document_type: 'SEC_EXHIBIT_21', retrieved_at: '2026-02-20', retrieval_hash: 'b'.repeat(64)}
  ],
  notes: 'Test crosswalk record'
});

test('createCrosswalkRecord generates valid record with evidence hash', () => {
  const record = createCrosswalkRecord(validRecord(), {now});
  assert.equal(record.facility_id, 'epa-frs-110000538525');
  assert.equal(record.operator_legal_entity, 'Mosaic Fertilizer LLC');
  assert.equal(record.sec_cik, '0001285785');
  assert.equal(record.ownership_effective_date, '2025-01-01');
  assert.equal(record.verification_status, 'UNVERIFIED');
  assert.equal(record.evidence_hash.length, 64);
  assert.equal(record.created_at, '2026-11-13');
  assert.equal(record.updated_at, '2026-11-13');
  assert(record.evidence_excerpts.length === 2);
  assert(record.source_documents.length === 2);
});

test('createCrosswalkRecord rejects invalid facility_id', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), facility_id: ''}, {now}), /facility_id/);
  assert.throws(() => createCrosswalkRecord({...validRecord(), facility_id: 'invalid@id'}, {now}), /facility_id/);
});

test('createCrosswalkRecord rejects invalid operator_legal_entity', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), operator_legal_entity: ''}, {now}), /operator_legal_entity/);
  assert.throws(() => createCrosswalkRecord({...validRecord(), operator_legal_entity: '<script>'}, {now}), /operator_legal_entity/);
});

test('createCrosswalkRecord rejects invalid sec_cik', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), sec_cik: '12345'}, {now}), /sec_cik/);
  assert.throws(() => createCrosswalkRecord({...validRecord(), sec_cik: 'abcdefghij'}, {now}), /sec_cik/);
});

test('createCrosswalkRecord rejects invalid ownership_effective_date', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), ownership_effective_date: '2025-13-01'}, {now}), /ownership_effective_date/);
  assert.throws(() => createCrosswalkRecord({...validRecord(), ownership_effective_date: '01-01-2025'}, {now}), /ownership_effective_date/);
});

test('createCrosswalkRecord rejects invalid verification_status', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), verification_status: 'INVALID'}, {now}), /verification_status/);
});

test('createCrosswalkRecord rejects invalid source_documents', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), source_documents: [{url: 'http://evil.invalid', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'a'.repeat(64)}]}, {now}), /url/);
  assert.throws(() => createCrosswalkRecord({...validRecord(), source_documents: [{url: 'https://www.epa.gov/frs', document_type: 'INVALID', retrieved_at: '2026-01-15', retrieval_hash: 'a'.repeat(64)}]}, {now}), /document_type/);
  assert.throws(() => createCrosswalkRecord({...validRecord(), source_documents: [{url: 'https://www.epa.gov/frs', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'invalid'}]}, {now}), /retrieval_hash/);
});

test('createCrosswalkRecord rejects unknown fields', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), unknown_field: 'value'}, {now}), /Unknown crosswalk field/);
});

test('updateCrosswalkRecord updates evidence hash when core fields change', () => {
  const original = createCrosswalkRecord(validRecord(), {now});
  const updated = updateCrosswalkRecord(original, {operator_legal_entity: 'Updated Entity LLC'}, {now});
  assert.notEqual(updated.evidence_hash, original.evidence_hash);
  assert.equal(updated.operator_legal_entity, 'Updated Entity LLC');
  assert.equal(updated.updated_at, '2026-11-13');
});

test('updateCrosswalkRecord preserves evidence hash when only notes change', () => {
  const original = createCrosswalkRecord(validRecord(), {now});
  const updated = updateCrosswalkRecord(original, {notes: 'Updated notes'}, {now});
  assert.equal(updated.evidence_hash, original.evidence_hash);
  assert.equal(updated.notes, 'Updated notes');
});

test('verifyCrosswalkEvidence returns VERIFIED when all evidence matches', () => {
  const record = createCrosswalkRecord(validRecord(), {now});
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert.equal(result.verification_status, 'VERIFIED');
  assert.equal(result.evidence_complete, true);
  assert.equal(result.issues.length, 0);
});

test('verifyCrosswalkEvidence returns CONFLICTING when EPA facility not found', () => {
  const record = createCrosswalkRecord(validRecord(), {now});
  const epaRecord = {status: 'NO_MATCH'};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert.equal(result.verification_status, 'CONFLICTING');
  assert(result.issues.some(i => i.id === 'EPA_FACILITY_NOT_FOUND'));
});

test('verifyCrosswalkEvidence returns CONFLICTING when SEC CIK mismatches', () => {
  const record = createCrosswalkRecord(validRecord(), {now});
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0009999999', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert.equal(result.verification_status, 'CONFLICTING');
  assert(result.issues.some(i => i.id === 'SEC_CIK_MISMATCH'));
});

test('verifyCrosswalkEvidence returns INSUFFICIENT_EVIDENCE when excerpts missing', () => {
  const record = createCrosswalkRecord({...validRecord(), evidence_excerpts: []}, {now});
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert.equal(result.verification_status, 'INSUFFICIENT_EVIDENCE');
  assert(result.issues.some(i => i.id === 'NO_EVIDENCE_EXCERPTS'));
});

test('verifyCrosswalkEvidence returns INSUFFICIENT_EVIDENCE when source documents missing', () => {
  const record = createCrosswalkRecord({...validRecord(), source_documents: []}, {now});
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert.equal(result.verification_status, 'INSUFFICIENT_EVIDENCE');
  assert(result.issues.some(i => i.id === 'NO_SOURCE_DOCUMENTS'));
});

test('verifyCrosswalkEvidence flags missing EPA source document', () => {
  const record = createCrosswalkRecord({...validRecord(), source_documents: [{url: 'https://www.sec.gov/...', document_type: 'SEC_EXHIBIT_21', retrieved_at: '2026-02-20', retrieval_hash: 'b'.repeat(64)}]}, {now});
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert(result.issues.some(i => i.id === 'MISSING_EPA_SOURCE'));
});

test('verifyCrosswalkEvidence flags missing SEC source document', () => {
  const record = createCrosswalkRecord({...validRecord(), source_documents: [{url: 'https://www.epa.gov/...', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'a'.repeat(64)}]}, {now});
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert(result.issues.some(i => i.id === 'MISSING_SEC_SOURCE'));
});

test('verifyCrosswalkEvidence flags operator name mismatch', () => {
  const record = createCrosswalkRecord({...validRecord(), operator_legal_entity: 'Different Operator Inc'}, {now});
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = verifyCrosswalkEvidence(record, {epaRecord, secRecord});
  assert(result.issues.some(i => i.id === 'OPERATOR_NAME_MISMATCH'));
});

async function setupStore(t) {
  const dir = await mkdtemp(join(tmpdir(), 'crosswalk-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'crosswalk.json');
  return createCrosswalkStore({filename, now, maxRecords: 100});
}

test('crosswalk store upsert and get', async t => {
  const store = await setupStore(t);
  const record = createCrosswalkRecord(validRecord(), {now});
  const upserted = await store.upsert(record);
  assert.equal(upserted.facility_id, record.facility_id);
  assert.equal(upserted.sec_cik, record.sec_cik);
  const fetched = await store.get(record.facility_id, record.sec_cik);
  assert.equal(fetched.facility_id, record.facility_id);
  assert.equal(fetched.operator_legal_entity, record.operator_legal_entity);
});

test('crosswalk store upsert updates existing', async t => {
  const store = await setupStore(t);
  const record = createCrosswalkRecord(validRecord(), {now});
  await store.upsert(record);
  const updated = await store.upsert({...record, verification_status: 'VERIFIED', notes: 'Verified'});
  assert.equal(updated.verification_status, 'VERIFIED');
  assert.equal(updated.notes, 'Verified');
  const fetched = await store.get(record.facility_id, record.sec_cik);
  assert.equal(fetched.verification_status, 'VERIFIED');
});

test('crosswalk store list with filters', async t => {
  const store = await setupStore(t);
  await store.upsert(createCrosswalkRecord(validRecord(), {now}));
  await store.upsert(createCrosswalkRecord({...validRecord(), facility_id: 'epa-frs-110000538526', sec_cik: '0001324404', operator_legal_entity: 'CF Industries LLC'}, {now}));
  const all = await store.list({limit: 10});
  assert.equal(all.total, 2);
  const byCik = await store.list({sec_cik: '0001285785'});
  assert.equal(byCik.total, 1);
  const byStatus = await store.list({verification_status: 'UNVERIFIED'});
  assert.equal(byStatus.total, 2);
});

test('crosswalk store verify updates verification_status', async t => {
  const store = await setupStore(t);
  const record = createCrosswalkRecord(validRecord(), {now});
  await store.upsert(record);
  const epaRecord = {status: 'FOUND', record: {facilityName: 'Mosaic Fertilizer LLC Facility'}};
  const secRecord = {cik: '0001285785', identityScope: 'CURRENT_SEC_REGISTRANT_ONLY'};
  const result = await store.verify(record.facility_id, record.sec_cik, {epaRecord, secRecord});
  assert.equal(result.record.verification_status, 'VERIFIED');
  assert.equal(result.verification.verification_status, 'VERIFIED');
});

test('crosswalk API verify via HTTP', async t => {
  const store = await setupStore(t);
  const api = createCrosswalkApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/exposure-crosswalk/';
  const record = createCrosswalkRecord(validRecord(), {now});
  await store.upsert(record);
  const verifyRes = await fetch(base + 'verify?facility_id=' + record.facility_id + '&sec_cik=' + record.sec_cik, {method: 'POST'});
  assert.equal(verifyRes.status, 200);
  const result = await verifyRes.json();
  assert.equal(result.record.verification_status, 'VERIFIED');
});

test('crosswalk store integrity check', async t => {
  const store = await setupStore(t);
  await store.upsert(createCrosswalkRecord(validRecord(), {now}));
  const integrity = await store.integrity();
  assert.equal(integrity.integrity, 'CROSSWALK_STORE_VALID');
  assert.equal(integrity.recordCount, 1);
});

test('crosswalk store rejects duplicate upsert beyond capacity', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'crosswalk-cap-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'crosswalk.json');
  const store = createCrosswalkStore({filename, now, maxRecords: 1});
  await store.upsert(createCrosswalkRecord(validRecord(), {now}));
  await assert.rejects(store.upsert(createCrosswalkRecord({...validRecord(), facility_id: 'epa-frs-110000538526', sec_cik: '0001324404'}, {now})), /capacity/);
});

test('crosswalk API returns 403 when disabled', async t => {
  const store = await setupStore(t);
  const api = createCrosswalkApi({store, enabled: false});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/exposure-crosswalk/';
  const res = await fetch(base + 'catalog');
  assert.equal(res.status, 403);
});

test('crosswalk API catalog when enabled', async t => {
  const store = await setupStore(t);
  const api = createCrosswalkApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/exposure-crosswalk/';
  const res = await fetch(base + 'catalog');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.source, 'EXPOSURE_CROSSWALK_STORE');
  assert.equal(data.enabled, true);
});

test('crosswalk API upsert and get via HTTP', async t => {
  const store = await setupStore(t);
  const api = createCrosswalkApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/exposure-crosswalk/';
  const record = createCrosswalkRecord(validRecord(), {now});
  const postRes = await fetch(base + 'upsert', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(record)});
  assert.equal(postRes.status, 201);
  const getRes = await fetch(base + 'record?facility_id=' + record.facility_id + '&sec_cik=' + record.sec_cik);
  assert.equal(getRes.status, 200);
  const fetched = await getRes.json();
  assert.equal(fetched.facility_id, record.facility_id);
});

test('crosswalk API verify via HTTP', async t => {
  const store = await setupStore(t);
  const api = createCrosswalkApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/exposure-crosswalk/';
  const record = createCrosswalkRecord(validRecord(), {now});
  await store.upsert(record);
  const verifyRes = await fetch(base + 'verify?facility_id=' + record.facility_id + '&sec_cik=' + record.sec_cik, {method: 'POST'});
  assert.equal(verifyRes.status, 200);
  const result = await verifyRes.json();
  assert.equal(result.record.verification_status, 'VERIFIED');
});

test('crosswalk API list with filters via HTTP', async t => {
  const store = await setupStore(t);
  const api = createCrosswalkApi({store, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/exposure-crosswalk/';
  await store.upsert(createCrosswalkRecord(validRecord(), {now}));
  await store.upsert(createCrosswalkRecord({...validRecord(), facility_id: 'epa-frs-110000538526', sec_cik: '0001324404'}, {now}));
  const listRes = await fetch(base + 'records?sec_cik=0001285785');
  assert.equal(listRes.status, 200);
  const data = await listRes.json();
  assert.equal(data.total, 1);
});

test('crosswalk record evidence hash is deterministic', () => {
  const r1 = createCrosswalkRecord(validRecord(), {now});
  const r2 = createCrosswalkRecord(validRecord(), {now});
  assert.equal(r1.evidence_hash, r2.evidence_hash);
});

test('crosswalk record evidence hash changes with different excerpts', () => {
  const r1 = createCrosswalkRecord(validRecord(), {now});
  const r2 = createCrosswalkRecord({...validRecord(), evidence_excerpts: ['Different excerpt']}, {now});
  assert.notEqual(r1.evidence_hash, r2.evidence_hash);
});

test('crosswalk record rejects unknown fields', () => {
  assert.throws(() => createCrosswalkRecord({...validRecord(), unknown_field: 'value'}, {now}), /Unknown crosswalk field/);
});

test('crosswalk store rejects tampered file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'crosswalk-tamper-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'crosswalk.json');
  const store = createCrosswalkStore({filename, now, maxRecords: 10});
  await store.upsert(createCrosswalkRecord(validRecord(), {now}));
  const content = await readFile(filename, 'utf8');
  const tampered = content.replace('Mosaic Fertilizer LLC', 'Tampered Entity');
  await import('node:fs/promises').then(fs => fs.writeFile(filename, tampered));
  await assert.rejects(store.integrity(), /schema/);
});

test('crosswalk store rejects tampered file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'crosswalk-tamper-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'crosswalk.json');
  const store = createCrosswalkStore({filename, now, maxRecords: 10});
  await store.upsert(createCrosswalkRecord(validRecord(), {now}));
  const content = await readFile(filename, 'utf8');
  const tampered = content.replace('Mosaic Fertilizer LLC', 'Tampered Entity');
  await import('node:fs/promises').then(fs => fs.writeFile(filename, tampered));
  await assert.rejects(store.integrity(), /schema/);
});