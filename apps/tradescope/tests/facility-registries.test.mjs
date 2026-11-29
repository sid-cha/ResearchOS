import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createFacilityRecord, updateFacilityRecord, createFacilityRegistry, createFacilityApi, getSectorRegistries, getAllRegistries, SECTORS, REGISTRY_SOURCES} from '../lib/facility-registries.mjs';

const now = () => new Date('2026-11-13T17:00:00Z');
const validRecord = () => ({
  facility_id: 'epa-frs-110000538525',
  sector: 'FERTILIZER',
  registry_source: 'EPA_FRS',
  facility_name: 'Mosaic Faustina Plant',
  operator_legal_entity: 'Mosaic Fertilizer LLC',
  owner_legal_entity: 'The Mosaic Company',
  sec_cik: '0001285785',
  latitude: 30.3,
  longitude: -91.1,
  coordinate_datum: 'WGS84',
  facility_status: 'ACTIVE',
  ownership_verification: 'DOCUMENTED',
  effective_date: '2025-01-01',
  source_documents: [
    {url: 'https://www.epa.gov/frs/frs-query?registry_id=110000538525', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'a'.repeat(64)},
    {url: 'https://www.sec.gov/Archives/edgar/data/1285785/000128578525000001/exhibit21.htm', document_type: 'SEC_EXHIBIT_21', retrieved_at: '2026-02-20', retrieval_hash: 'b'.repeat(64)}
  ],
  notes: 'Test facility'
});

test('createFacilityRecord generates valid record with evidence hash', () => {
  const record = createFacilityRecord(validRecord(), {now});
  assert.equal(record.facility_id, 'epa-frs-110000538525');
  assert.equal(record.sector, 'FERTILIZER');
  assert.equal(record.registry_source, 'EPA_FRS');
  assert.equal(record.facility_name, 'Mosaic Faustina Plant');
  assert.equal(record.operator_legal_entity, 'Mosaic Fertilizer LLC');
  assert.equal(record.owner_legal_entity, 'The Mosaic Company');
  assert.equal(record.sec_cik, '0001285785');
  assert.equal(record.latitude, 30.3);
  assert.equal(record.longitude, -91.1);
  assert.equal(record.coordinate_datum, 'WGS84');
  assert.equal(record.facility_status, 'ACTIVE');
  assert.equal(record.ownership_verification, 'DOCUMENTED');
  assert.equal(record.effective_date, '2025-01-01');
  assert.equal(record.evidence_hash.length, 64);
  assert.equal(record.created_at, '2026-11-13');
  assert.equal(record.updated_at, '2026-11-13');
  assert(record.source_documents.length === 2);
});

test('createFacilityRecord rejects invalid sector', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), sector: 'INVALID'}, {now}), /sector/);
});

test('createFacilityRecord rejects invalid registry_source for sector', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), registry_source: 'INVALID_SOURCE'}, {now}), /registry_source/);
});

test('createFacilityRecord rejects invalid facility_name', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), facility_name: ''}, {now}), /facility_name/);
  assert.throws(() => createFacilityRecord({...validRecord(), facility_name: 'x'.repeat(201)}, {now}), /facility_name/);
});

test('createFacilityRecord rejects invalid operator_legal_entity', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), operator_legal_entity: ''}, {now}), /operator_legal_entity/);
});

test('createFacilityRecord rejects invalid sec_cik', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), sec_cik: '12345'}, {now}), /sec_cik/);
  assert.throws(() => createFacilityRecord({...validRecord(), sec_cik: 'abcdefghij'}, {now}), /sec_cik/);
});

test('createFacilityRecord rejects invalid coordinates', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), latitude: 91}, {now}), /latitude/);
  assert.throws(() => createFacilityRecord({...validRecord(), longitude: -181}, {now}), /longitude/);
  assert.throws(() => createFacilityRecord({...validRecord(), latitude: 'invalid'}, {now}), /latitude/);
});

test('createFacilityRecord rejects invalid coordinate_datum', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), coordinate_datum: 'INVALID'}, {now}), /coordinate_datum/);
});

test('createFacilityRecord rejects invalid facility_status', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), facility_status: 'INVALID'}, {now}), /facility_status/);
});

test('createFacilityRecord rejects invalid ownership_verification', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), ownership_verification: 'INVALID'}, {now}), /ownership_verification/);
});

test('createFacilityRecord rejects invalid effective_date', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), effective_date: '2025-13-01'}, {now}), /effective_date/);
});

test('createFacilityRecord rejects invalid source_documents', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), source_documents: [{url: 'http://evil.invalid', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'a'.repeat(64)}]}, {now}), /url/);
  assert.throws(() => createFacilityRecord({...validRecord(), source_documents: [{url: 'https://www.epa.gov', document_type: '', retrieved_at: '2026-01-15', retrieval_hash: 'a'.repeat(64)}]}, {now}), /document_type/);
  assert.throws(() => createFacilityRecord({...validRecord(), source_documents: [{url: 'https://www.epa.gov', document_type: 'EPA_FRS', retrieved_at: '2026-01-15', retrieval_hash: 'invalid'}]}, {now}), /retrieval_hash/);
});

test('updateFacilityRecord updates evidence hash when core fields change', () => {
  const original = createFacilityRecord(validRecord(), {now});
  const updated = updateFacilityRecord(original, {operator_legal_entity: 'Updated Operator LLC'}, {now});
  assert.notEqual(updated.evidence_hash, original.evidence_hash);
  assert.equal(updated.operator_legal_entity, 'Updated Operator LLC');
  assert.equal(updated.updated_at, '2026-11-13');
});

test('updateFacilityRecord preserves evidence hash when only notes change', () => {
  const original = createFacilityRecord(validRecord(), {now});
  const updated = updateFacilityRecord(original, {notes: 'Updated notes'}, {now});
  assert.equal(updated.evidence_hash, original.evidence_hash);
  assert.equal(updated.notes, 'Updated notes');
});

test('getSectorRegistries returns valid registries for each sector', () => {
  for (const sector of SECTORS) {
    const registries = getSectorRegistries(sector);
    assert(Array.isArray(registries));
    assert(registries.length > 0);
    for (const reg of registries) {
      assert(reg.source);
      assert(reg.name);
      assert(reg.url);
      assert(reg.coverage);
    }
  }
});

test('getSectorRegistries rejects invalid sector', () => {
  assert.throws(() => getSectorRegistries('INVALID'), /Invalid sector/);
});

test('getAllRegistries returns all sectors', () => {
  const all = getAllRegistries();
  assert.equal(Object.keys(all).length, SECTORS.length);
  for (const sector of SECTORS) {
    assert(Array.isArray(all[sector]));
  }
});

test('REGISTRY_SOURCES maps sectors to valid sources', () => {
  for (const sector of SECTORS) {
    assert(Array.isArray(REGISTRY_SOURCES[sector]));
    assert(REGISTRY_SOURCES[sector].length > 0);
  }
});

async function setupRegistry(t) {
  const dir = await mkdtemp(join(tmpdir(), 'facility-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'facilities.json');
  return createFacilityRegistry({filename, now, maxRecords: 100});
}

test('facility registry upsert and get', async t => {
  const registry = await setupRegistry(t);
  const record = createFacilityRecord(validRecord(), {now});
  const upserted = await registry.upsert(record);
  assert.equal(upserted.facility_id, record.facility_id);
  const fetched = await registry.get(record.facility_id);
  assert.equal(fetched.facility_id, record.facility_id);
  assert.equal(fetched.sector, record.sector);
});

test('facility registry upsert updates existing', async t => {
  const registry = await setupRegistry(t);
  const record = createFacilityRecord(validRecord(), {now});
  await registry.upsert(record);
  const updated = await registry.upsert({...record, facility_status: 'IDLE', ownership_verification: 'PUBLIC_FILING'});
  assert.equal(updated.facility_status, 'IDLE');
  assert.equal(updated.ownership_verification, 'PUBLIC_FILING');
  const fetched = await registry.get(record.facility_id);
  assert.equal(fetched.facility_status, 'IDLE');
});

test('facility registry list with filters', async t => {
  const registry = await setupRegistry(t);
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  await registry.upsert(createFacilityRecord({...validRecord(), facility_id: 'epa-frs-110000538526', sector: 'MINING', operator_legal_entity: 'CF Industries Mining'}, {now}));
  const all = await registry.list({limit: 10});
  assert.equal(all.total, 2);
  const bySector = await registry.list({sector: 'FERTILIZER'});
  assert.equal(bySector.total, 1);
  const byStatus = await registry.list({facility_status: 'ACTIVE'});
  assert.equal(byStatus.total, 1);
  const byOwner = await registry.list({ownership_verification: 'DOCUMENTED'});
  assert.equal(byOwner.total, 1);
  const byCik = await registry.list({sec_cik: '0001285785'});
  assert.equal(byCik.total, 1);
  const byOperator = await registry.list({operator_legal_entity: 'mosaic'});
  assert.equal(byOperator.total, 1);
});

test('facility registry bySector', async t => {
  const registry = await setupRegistry(t);
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  await registry.upsert(createFacilityRecord({...validRecord(), facility_id: 'epa-frs-110000538526', sector: 'MINING'}, {now}));
  const result = await registry.bySector('FERTILIZER');
  assert.equal(result.sector, 'FERTILIZER');
  assert.equal(result.count, 1);
  assert.equal(result.records.length, 1);
});

test('facility registry bySector rejects invalid sector', async t => {
  const registry = await setupRegistry(t);
  await assert.rejects(registry.bySector('INVALID'), /Invalid sector/);
});

test('facility registry bySecCik', async t => {
  const registry = await setupRegistry(t);
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  await registry.upsert(createFacilityRecord({...validRecord(), facility_id: 'epa-frs-110000538526', sec_cik: '0001324404'}, {now}));
  const result = await registry.bySecCik('0001285785');
  assert.equal(result.sec_cik, '0001285785');
  assert.equal(result.count, 1);
  assert.equal(result.records.length, 1);
});

test('facility registry bySecCik rejects invalid CIK', async t => {
  const registry = await setupRegistry(t);
  await assert.rejects(registry.bySecCik('12345'), /Invalid SEC CIK/);
});

test('facility registry nearby search', async t => {
  const registry = await setupRegistry(t);
  await registry.upsert(createFacilityRecord(validRecord(), {now})); // 30.3, -91.1
  await registry.upsert(createFacilityRecord({...validRecord(), facility_id: 'epa-frs-110000538526', latitude: 30.5, longitude: -91.0}, {now})); // ~22km
  await registry.upsert(createFacilityRecord({...validRecord(), facility_id: 'epa-frs-110000538527', latitude: 40.0, longitude: -80.0}, {now})); // far
  const nearby = await registry.nearby(30.3, -91.1, 50);
  assert.equal(nearby.total, 2);
  assert.equal(nearby.records.length, 2);
  assert(nearby.records[0].distance_km <= nearby.records[1].distance_km);
  assert(nearby.records[0].distance_km < 1);
});

test('facility registry nearby rejects invalid coordinates', async t => {
  const registry = await setupRegistry(t);
  await assert.rejects(registry.nearby(91, -91.1, 50), /Valid coordinates/);
  await assert.rejects(registry.nearby(30.3, -181, 50), /Valid coordinates/);
});

test('facility registry nearby rejects invalid radius', async t => {
  const registry = await setupRegistry(t);
  await assert.rejects(registry.nearby(30.3, -91.1, 75), /Radius must be one of/);
});

test('facility registry nearby filters by sector', async t => {
  const registry = await setupRegistry(t);
  await registry.upsert(createFacilityRecord(validRecord(), {now})); // FERTILIZER
  await registry.upsert(createFacilityRecord({...validRecord(), facility_id: 'epa-frs-110000538526', sector: 'MINING', latitude: 30.4, longitude: -91.0}, {now}));
  const nearby = await registry.nearby(30.3, -91.1, 50, {sector: 'FERTILIZER'});
  assert.equal(nearby.total, 1);
  assert.equal(nearby.records[0].sector, 'FERTILIZER');
});

test('facility registry bulkUpsert', async t => {
  const registry = await setupRegistry(t);
  const records = [
    createFacilityRecord({...validRecord(), facility_id: 'bulk-1'}, {now}),
    createFacilityRecord({...validRecord(), facility_id: 'bulk-2', sector: 'MINING'}, {now}),
    createFacilityRecord({...validRecord(), facility_id: 'bulk-3', sector: 'REFINING'}, {now})
  ];
  const result = await registry.bulkUpsert(records);
  assert.equal(result.inserted, 3);
  const all = await registry.list({limit: 10});
  assert.equal(all.total, 3);
});

test('facility registry bulkUpsert rejects too many records', async t => {
  const registry = await setupRegistry(t);
  const records = Array.from({length: 501}, (_, i) => createFacilityRecord({...validRecord(), facility_id: `bulk-${i}`}, {now}));
  await assert.rejects(registry.bulkUpsert(records), /limited to 500/);
});

test('facility registry bulkUpsert rejects empty array', async t => {
  const registry = await setupRegistry(t);
  await assert.rejects(registry.bulkUpsert([]), /Records array required/);
});

test('facility registry integrity check', async t => {
  const registry = await setupRegistry(t);
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  const integrity = await registry.integrity();
  assert.equal(integrity.integrity, 'FACILITY_REGISTRY_VALID');
  assert.equal(integrity.recordCount, 1);
});

test('facility registry rejects beyond capacity', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'facility-cap-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'facilities.json');
  const registry = createFacilityRegistry({filename, now, maxRecords: 1});
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  await assert.rejects(registry.upsert(createFacilityRecord({...validRecord(), facility_id: 'epa-frs-110000538526'}, {now})), /capacity/);
});

test('facility API returns 403 when disabled', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: false});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  const res = await fetch(base + 'catalog');
  assert.equal(res.status, 403);
});

test('facility API catalog when enabled', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  const res = await fetch(base + 'catalog');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.source, 'FACILITY_REGISTRIES');
  assert.equal(data.enabled, true);
  assert(data.sectors.includes('FERTILIZER'));
  assert(data.sectors.includes('MINING'));
});

test('facility API sectors endpoint', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  const res = await fetch(base + 'sectors');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert(data.sectors.includes('FERTILIZER'));
  assert(data.registrySources.FERTILIZER.includes('EPA_FRS'));
});

test('facility API sector endpoint', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  const res = await fetch(base + 'sector?sector=FERTILIZER');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.sector, 'FERTILIZER');
  assert(data.registries.length > 0);
});

test('facility API upsert and get via HTTP', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  const record = createFacilityRecord(validRecord(), {now});
  const postRes = await fetch(base + 'upsert', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(record)});
  assert.equal(postRes.status, 201);
  const getRes = await fetch(base + 'record?facility_id=' + record.facility_id);
  assert.equal(getRes.status, 200);
  const fetched = await getRes.json();
  assert.equal(fetched.facility_id, record.facility_id);
});

test('facility API bulk-upsert via HTTP', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  const records = [
    createFacilityRecord({...validRecord(), facility_id: 'bulk-http-1'}, {now}),
    createFacilityRecord({...validRecord(), facility_id: 'bulk-http-2', sector: 'MINING'}, {now})
  ];
  const postRes = await fetch(base + 'bulk-upsert', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({records})});
  assert.equal(postRes.status, 201);
  const result = await postRes.json();
  assert.equal(result.inserted, 2);
});

test('facility API by-sector via HTTP', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  const res = await fetch(base + 'by-sector?sector=FERTILIZER');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.sector, 'FERTILIZER');
  assert.equal(data.count, 1);
});

test('facility API by-cik via HTTP', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  const res = await fetch(base + 'by-cik?sec_cik=0001285785');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.sec_cik, '0001285785');
  assert.equal(data.count, 1);
});

test('facility API nearby via HTTP', async t => {
  const registry = await setupRegistry(t);
  const api = createFacilityApi({registry, enabled: true});
  const http = await import('node:http');
  const server = http.createServer((req, res) => void api(req, res, new URL(req.url, 'http://localhost')));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/facility-registries/';
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  const res = await fetch(base + 'nearby?latitude=30.3&longitude=-91.1&radiusKm=50');
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.total, 1);
  assert(data.records[0].distance_km < 1);
});

test('facility record evidence hash is deterministic', () => {
  const r1 = createFacilityRecord(validRecord(), {now});
  const r2 = createFacilityRecord(validRecord(), {now});
  assert.equal(r1.evidence_hash, r2.evidence_hash);
});

test('facility record evidence hash changes with different operator', () => {
  const r1 = createFacilityRecord(validRecord(), {now});
  const r2 = createFacilityRecord({...validRecord(), operator_legal_entity: 'Different Operator'}, {now});
  assert.notEqual(r1.evidence_hash, r2.evidence_hash);
});

test('facility record rejects unknown fields', () => {
  assert.throws(() => createFacilityRecord({...validRecord(), unknown_field: 'value'}, {now}), /Unknown facility field/);
});

test('facility registry rejects tampered file', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'facility-tamper-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const filename = join(dir, 'facilities.json');
  const registry = createFacilityRegistry({filename, now, maxRecords: 10});
  await registry.upsert(createFacilityRecord(validRecord(), {now}));
  const content = await readFile(filename, 'utf8');
  const tampered = content.replace('Mosaic Fertilizer LLC', 'Tampered Entity');
  await import('node:fs/promises').then(fs => fs.writeFile(filename, tampered));
  await assert.rejects(registry.integrity(), /schema/);
});