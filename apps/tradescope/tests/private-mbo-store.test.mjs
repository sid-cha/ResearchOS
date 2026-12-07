import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {normalizePrivateMbo,importPrivateMbo,catalogPrivateMbo,readPrivateMbo} from '../lib/private-mbo-store.mjs';

const script = fileURLToPath(new URL('../scripts/private-mbo.mjs',import.meta.url));
async function cli(command,root,...args) {
 const {stdout} = await promisify(execFile)(process.execPath,[script,command,root,...args]);
 return JSON.parse(stdout);
}

function fixture() {
 return {schemaVersion:2,datasetId:'offline-test',source:{kind:'operator-import',provider:'Test provider',dataset:'Test fixture',sourceSha256:'a'.repeat(64),capturedAt:'2025-01-06T15:00:00.000Z',rightsReference:'TEST-ONLY',permittedUse:'private-offline-research',redistribution:false},
 instrument:{id:'TEST:DEMO',symbol:'DEMO',venue:'TEST',currency:'USD',tickSize:'0.01'},
 session:{startsAt:'2025-01-06T14:30:00Z',endsAt:'2025-01-06T14:31:00Z'},
 events:[{sequence:1,eventTimeNs:'1736173800000000000',action:'reset'},
 {sequence:3,eventTimeNs:'1736173801000001000',action:'add',orderId:'101',side:'bid',priceTicks:10004,quantity:180}]};
}

function timedFixture() {
 const dataset=fixture();
 dataset.schemaVersion=3;
 dataset.datasetId='receiver-timed';
 dataset.events.push({sequence:4,eventTimeNs:'1736173802000000000',action:'reset'});
 dataset.receiveClock={id:'fixture-receiver',timestampsNs:['1736173801000001002','1736173801000001001',null]};
 return dataset;
}

test('private research command links a reproducible run to archive and coverage evidence', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1' || process.env.REQUIRE_PRIVATE_MBO_ARCHIVE !== '1'
},async t=>{
 const {mkdir}=await import('node:fs/promises');
 const {createHash}=await import('node:crypto');
 const directory=await mkdtemp(join(tmpdir(),'private-mbo-research-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const data=join(directory,'data'),runs=join(directory,'runs');
 await Promise.all([mkdir(data,{mode:0o700}),mkdir(runs,{mode:0o700})]);
 const source=fixture();
 source.events[1].sequence=2;
 source.events.push({...source.events[1],sequence:3,side:'ask',priceTicks:10006,orderId:'102'});
 const input=join(directory,'input.json'),configuration=join(directory,'scenario.json');
 await Promise.all([writeFile(input,JSON.stringify(source)),writeFile(configuration,JSON.stringify({
  throughSequence:3,initialCashTicks:'100000',orders:[{sequence:3,side:'buy',quantity:2,feeBps:5}]
 }))]);
 const first=await cli('research',data,input,configuration,runs);
 assert.equal(first.report.position,2);
 assert.equal(first.report.journal[0].feeTicks,11);
 assert.equal(first.quality.datasetSha256,first.report.manifest.datasetSha256);
 assert.match(first.archive.parquetSha256,/^[0-9a-f]{64}$/);
 const {evidenceSha256,...evidence}=first;
 assert.equal(createHash('sha256').update(JSON.stringify(evidence)).digest('hex'),evidenceSha256);
 const repeated=await cli('research',data,input,configuration,runs);
 assert.equal(repeated.run.id,first.run.id);
 assert.equal(repeated.run.created,false);
 assert.equal(repeated.archive.created,false);
 const catalog=await cli('catalog-status',data);
 assert.equal(catalog.datasets[0].entitlementStatus,'operator-declared-unverified');
 assert.equal(catalog.datasets[0].sequenceCoverage,'no-gaps-observed');
 assert(!JSON.stringify(catalog).includes('TEST-ONLY'));
 const missing=await cli('catalog-status',data,'missing');
 assert.equal(missing.selectionStatus,'missing');
 assert.deepEqual(missing.datasets,[]);
 const {evidenceSha256:catalogSha,...catalogEvidence}=catalog;
 assert.equal(createHash('sha256').update(JSON.stringify(catalogEvidence)).digest('hex'),catalogSha);
 const referencePath=join(directory,'checkpoints.json');
 const reference={schemaVersion:1,depthLevels:1,datasetSha256:first.datasetSha256,snapshots:[
  {sequence:1,status:'empty',bids:[],asks:[]},
  {sequence:3,status:'two-sided',bids:[{priceTicks:10004,quantity:180}],asks:[{priceTicks:10006,quantity:180}]}
 ]};
 await writeFile(referencePath,JSON.stringify(reference));
 const reconciliation=await cli('reconcile',data,first.datasetId,referencePath);
 assert.equal(reconciliation.matched,true);
 assert(reconciliation.checkpoints.every(row=>row.matched));
 reference.snapshots[1].asks[0].quantity++;
 await writeFile(referencePath,JSON.stringify(reference));
 await assert.rejects(cli('reconcile',data,first.datasetId,referencePath),error=>{
  const result=JSON.parse(error.stdout);
  assert.equal(error.code,1);
  assert.deepEqual(result.checkpoints[1],{sequence:3,matched:false,differences:['asks']});
  return true;
 });
 reference.datasetSha256='f'.repeat(64);
 await writeFile(referencePath,JSON.stringify(reference));
 await assert.rejects(cli('reconcile',data,first.datasetId,referencePath),/verified private dataset fingerprint/);
});

test('private archive readiness checks the installed runtime without opening a dataset', {
 skip: process.env.REQUIRE_PRIVATE_MBO_ARCHIVE !== '1'
},async()=>{
 const {createPrivateArchiveCapabilityProbe}=await import('../lib/private-mbo-archive.mjs');
 assert.deepEqual(await createPrivateArchiveCapabilityProbe()(),{
  engine:'private-mbo-archive',status:'available',engineVersion:'1.2.0',archiveVersions:[1,2,3,4]
 });
});

test('private receive timestamps are precision-safe, immutable and disclose unknown clock relationships',()=>{
 const data=timedFixture();
 const {manifest}=normalizePrivateMbo(data);
 assert.deepEqual(manifest.receiveCoverage,{clockId:'fixture-receiver',recordedEvents:2,missingEvents:1,
  receivedBeforeEventTime:0,sequenceOrderRegressions:1,synchronization:'unverified'});
 data.receiveClock.timestampsNs[1]='1736173801000000999';
 const changed=normalizePrivateMbo(data).manifest;
 assert.equal(changed.receiveCoverage.receivedBeforeEventTime,1);
 assert.equal(changed.eventSha256,manifest.eventSha256);
 assert.notEqual(changed.datasetSha256,manifest.datasetSha256);
 for(const value of [1736173801000001001,'9223372036854775808','1736175600000000001']) {
  data.receiveClock.timestampsNs[0]=value;
  assert.throws(()=>normalizePrivateMbo(data),/Invalid receive timestamp/);
 }
 data.receiveClock.timestampsNs.pop();
 assert.throws(()=>normalizePrivateMbo(data),/one receive timestamp/);
 assert.throws(()=>normalizePrivateMbo({...fixture(),receiveClock:{}}),/Invalid private MBO fields/);
});
test('private metadata, stable hashes, gap disclosure and rights guard',()=>{
 const f=fixture(), a=normalizePrivateMbo(f);
 assert.equal(a.manifest.entitlementStatus,'operator-declared-unverified');
 assert.equal(a.manifest.source.kind,'operator-import');
 assert.deepEqual(a.manifest.sequenceGaps,[{after:1,before:3}]);
 assert.deepEqual(normalizePrivateMbo(structuredClone(f)),a);
 assert.match(a.manifest.datasetSha256,/^[a-f0-9]{64}$/);
 f.source.rightsReference='OTHER';
 assert.notEqual(normalizePrivateMbo(f).manifest.datasetSha256,a.manifest.datasetSha256);
 assert.equal(normalizePrivateMbo(f).manifest.eventSha256,a.manifest.eventSha256);
 f.source.redistribution=true;
 assert.throws(()=>normalizePrivateMbo(f),/redistribution/);
});
test('invalid ids, timing, missing reset and malformed events fail closed',()=>{
 const f=fixture(); f.datasetId='../escape';
 assert.throws(()=>normalizePrivateMbo(f));
 const g=fixture();g.source.capturedAt='2025-01-06T14:30:00.000Z';
 assert.throws(()=>normalizePrivateMbo(g),/session close/);
 const h=fixture();h.events.shift();
 assert.throws(()=>normalizePrivateMbo(h),/reset/);
 const i=fixture();i.events[1].quantity=-1;
 assert.throws(()=>normalizePrivateMbo(i));
});
test('atomic import, idempotency, collision rejection, catalog and tamper detection',async t=>{
 const root=await mkdtemp(join(tmpdir(),'researchos-private-mbo-'));
 const input=await mkdtemp(join(tmpdir(),'researchos-private-input-'));
 t.after(()=>Promise.all([rm(root,{recursive:true,force:true}),rm(input,{recursive:true,force:true})]));
 const path=join(input,'source.json'),f=fixture();
 await writeFile(path,JSON.stringify(f));
 const first=await importPrivateMbo(root,path);
 assert.equal(first.created,true);
 assert.equal((await importPrivateMbo(root,path)).created,false);
 assert.deepEqual(await catalogPrivateMbo(root),[first.manifest]);
 assert.deepEqual((await readPrivateMbo(root,f.datasetId)).manifest,first.manifest);
 f.events[1].quantity=190; await writeFile(path,JSON.stringify(f));
 await assert.rejects(importPrivateMbo(root,path),/different content/);
 assert.equal((await readPrivateMbo(root,f.datasetId)).manifest.datasetSha256,first.manifest.datasetSha256);
 const stored=join(root,f.datasetId+'.json');
 const tampered=JSON.parse(await readFile(stored,'utf8'));tampered.normalized.events[1].quantity=200;
 await writeFile(stored,JSON.stringify(tampered));
 await assert.rejects(readPrivateMbo(root,f.datasetId),/checksum mismatch/);
});

test('private Parquet publication and cutoff query preserve the verified dataset', {
 skip: process.env.REQUIRE_PRIVATE_MBO_ARCHIVE !== '1'
}, async t => {
 const {runPrivateMboArchive} = await import('../lib/private-mbo-archive.mjs');
 const root = await mkdtemp(join(tmpdir(), 'researchos-private-archive-'));
 t.after(() => rm(root, {recursive:true, force:true}));
 const f = fixture();
 const path = join(root, 'source.input');
 await writeFile(path, JSON.stringify(f));
 const {manifest} = await importPrivateMbo(root, path);
 const filter = {instrument:f.instrument.id, venue:f.instrument.venue, cutoff:2};
 await assert.rejects(runPrivateMboArchive('query', root, f.datasetId, filter), /operation failed/);
 const first = await runPrivateMboArchive('archive', root, f.datasetId);
 assert.equal(first.created, true);
 const second = await runPrivateMboArchive('archive', root, f.datasetId);
 assert.equal(second.created, false);
 assert.equal(second.parquetSha256, first.parquetSha256);
 const query = await runPrivateMboArchive('query', root, f.datasetId, filter);
 assert.deepEqual(query.manifest, manifest);
 assert.deepEqual(query.actions, [{action:'reset',eventCount:1,firstSequence:1,lastSequence:1}]);
 assert.equal((await runPrivateMboArchive('query', root, f.datasetId, {...filter,cutoff:3})).actions.length, 2);
 await assert.rejects(runPrivateMboArchive('query', root, f.datasetId, {...filter,venue:'OTHER'}), /matching venue/);
 await writeFile(join(root, f.datasetId + '-' + manifest.datasetSha256 + '.parquet'), 'corrupt');
 await assert.rejects(runPrivateMboArchive('query', root, f.datasetId, filter), /operation failed/);
});

test('receive cutoff CLI preserves clock coverage and legacy Parquet sequence semantics', {
 skip: process.env.REQUIRE_PRIVATE_MBO_ARCHIVE !== '1'
}, async t=>{
 const root=await mkdtemp(join(tmpdir(),'researchos-private-receive-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const data=timedFixture(), source=join(root,'timed.input');
 await writeFile(source,JSON.stringify(data));
 assert.equal((await cli('import',root,source)).manifest.schemaVersion,3);
 assert.equal((await cli('archive',root,data.datasetId)).archiveVersion,2);
 const selectors=[data.datasetId,data.instrument.venue,data.instrument.id];
 const received=await cli('received',root,...selectors,'1736173801000001001');
 assert.equal(received.coverageScope,'recorded-receive-clock-only');
 assert.deepEqual(received.receivedActions,[{action:'add',eventCount:1,firstSequence:3,lastSequence:3}]);
 assert.equal(received.manifest.receiveCoverage.missingEvents,1);
 assert.equal((await cli('quality',root,data.datasetId)).receiveCoverage.sequenceOrderRegressions,1);
 const batch=await cli('quality-batch',root,data.datasetId);
 assert.equal(batch.partitions[0].datasetId,data.datasetId);
 assert.deepEqual(batch.partitions[0].instrument,data.instrument);
 await assert.rejects(cli('quality-batch',root,data.datasetId,data.datasetId),/unique dataset IDs/);
 if(process.env.REQUIRE_MARKET_CORE==='1'){
  const view=await cli('observe',root,data.datasetId,'3','1');
  assert.equal(view.quote.status,'awaiting-reset');
  assert.equal(view.depth.source.datasetSourceKind,'operator-import');
  assert.equal(view.depth.source.datasetSha256,received.manifest.datasetSha256);
 }
 const sequence=await cli('query',root,...selectors,'1');
 assert.deepEqual(sequence.actions,[{action:'reset',eventCount:1,firstSequence:1,lastSequence:1}]);
});

test('identity attestations reject overlapping, shifted and future-known mappings',async()=>{
 const {createMboIdentityRegistry} = await import('../lib/mbo-identity.mjs');
 const {manifest} = normalizePrivateMbo(fixture());
 const entry={provider:manifest.source.provider,dataset:manifest.source.dataset,
  providerSymbol:'DEMO.RAW',instrument:manifest.instrument,assetClass:'equity',
  validFrom:'2025-01-01T00:00:00Z',validTo:'2025-01-07T00:00:00Z',
  knownAt:'2024-12-31T00:00:00Z',evidenceRef:'fixture-reference'};
 const later={...entry,validFrom:'2025-01-07T00:00:00.000Z',validTo:null,
  instrument:{...entry.instrument,id:'TEST:NEW'}};
 const make=entries=>createMboIdentityRegistry({schemaVersion:1,entries});
 const attestation=make([entry,later]).attest(manifest,'DEMO.RAW');
 assert.equal(attestation.datasetSha256,manifest.datasetSha256);
 assert.equal(attestation.identity.instrument.id,'TEST:DEMO');
 assert.deepEqual(make([later,entry]).attest(manifest,'DEMO.RAW'),attestation);
 assert.throws(()=>make([entry,{...later,validFrom:'2025-01-06T00:00:00Z'}]),/Overlapping/);
 assert.throws(()=>make([{...entry,knownAt:'2025-01-06T14:31:00Z'}]).attest(manifest,'DEMO.RAW'),/point-in-time/);
 assert.throws(()=>make([{...entry,validTo:'2025-01-06T14:30:30Z'}]).attest(manifest,'DEMO.RAW'),/point-in-time/);
 assert.throws(()=>make([{...entry,instrument:{...entry.instrument,tickSize:'0.02'}}]).attest(manifest,'DEMO.RAW'),/differs/);
});

test('private archive session queries report incomplete coverage and reject overlapping datasets', {
 skip: process.env.REQUIRE_PRIVATE_MBO_ARCHIVE !== '1'
}, async t => {
 const {runPrivateMboArchive,queryPrivateMboSessions} = await import('../lib/private-mbo-archive.mjs');
 const root = await mkdtemp(join(tmpdir(),'researchos-private-sessions-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const input = join(root,'session.input');
 const first = fixture();
 await writeFile(input,JSON.stringify(first));
 await importPrivateMbo(root,input);
 await runPrivateMboArchive('archive',root,first.datasetId);
 const second = fixture();
 second.datasetId = 'next-session';
 second.source.capturedAt = second.source.capturedAt.replace('01-06','01-07');
 second.session.startsAt = second.session.startsAt.replace('01-06','01-07');
 second.session.endsAt = second.session.endsAt.replace('01-06','01-07');
 for(const event of second.events)event.eventTimeNs=String(BigInt(event.eventTimeNs)+86400000000000n);
 await writeFile(input,JSON.stringify(second));
 await importPrivateMbo(root,input);
 const filter = {venue:first.instrument.venue,instrument:first.instrument.id,fromDay:'2025-01-06',throughDay:'2025-01-07'};
 let report = await queryPrivateMboSessions(root,filter);
 assert.equal(report.coverage,'partial');
 assert.equal(report.totalActions,null);
 assert.deepEqual(report.partitions.map(row=>row.status),['verified','archive-missing']);
 await runPrivateMboArchive('archive',root,second.datasetId);
 report = await queryPrivateMboSessions(root,filter);
 assert.equal(report.coverage,'complete');
 assert.deepEqual(report.totalActions,{add:2,reset:2});
 await writeFile(input,JSON.stringify({...first,datasetId:'duplicate-session'}));
 await importPrivateMbo(root,input);
 await assert.rejects(queryPrivateMboSessions(root,filter),/Overlapping/);
});

test('private import optionally verifies original source bytes before storing a dataset',async t=>{
 const {createHash} = await import('node:crypto');
 const {verifyPrivateMboSource} = await import('../lib/private-mbo-store.mjs');
 const root = await mkdtemp(join(tmpdir(),'researchos-private-source-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path = join(root,'input.data'), original = join(root,'original.raw');
 const raw = Buffer.concat([Buffer.alloc(256*1024,0xff),Buffer.from([0,1,2,3,4])]);
 const f = fixture();
 f.source.sourceSha256 = createHash('sha256').update(raw).digest('hex');
 await writeFile(path,JSON.stringify(f));
 await writeFile(original,Buffer.from('wrong bytes'));
 await assert.rejects(importPrivateMbo(root,path,{sourcePath:original}),/checksum mismatch/);
 assert.equal((await catalogPrivateMbo(root)).length,0);
 await writeFile(original,raw);
 const imported = await cli('import',root,path,original);
 assert.equal(imported.sourceAttestation.sourceBytes,String(raw.length));
 assert.equal(imported.sourceAttestation.datasetSha256,imported.manifest.datasetSha256);
 assert.deepEqual(await verifyPrivateMboSource(imported.manifest,original),imported.sourceAttestation);
 assert.deepEqual(await cli('source',root,f.datasetId,original),imported.sourceAttestation);
 assert.equal(imported.manifest.entitlementStatus,'operator-declared-unverified');
});

test('private coverage report distinguishes provided capture, reconstruction and entitlement',async()=>{
 const {inspectMboQuality} = await import('../lib/mbo-quality.mjs');
 const {manifest,normalized} = normalizePrivateMbo(fixture());
 const report = await inspectMboQuality({manifest,events:normalized.events},'/market-core-missing');
 assert.equal(report.coverageScope,'provided-session-capture');
 assert.equal(report.entitlementStatus,'operator-declared-unverified');
 assert.equal(report.readyEvents,1);
 assert.equal(report.awaitingResetEvents,1);
 assert.deepEqual(report.gaps,[{after:1,before:3,missingSequenceCount:1}]);
 assert.deepEqual(report.reconstruction,{status:'engine-unavailable'});
});
