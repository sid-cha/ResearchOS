import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {mkdtemp,open,readFile,readdir,rm,truncate,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {streamNasdaqItchFrames,readNasdaqItchFrames} from '../lib/nasdaq-itch.mjs';
import {archivePrivateItchPartitions,attestPrivateItchPartitionIdentity,auditPrivateItchPartitions,benchmarkPrivateItchPartitions,publishPrivateItchPartitions,reconcilePrivateItchPartitions,replayPrivateItchPartition,replayPrivateItchSourceCutoff,runPrivateItchExecutionSensitivity,samplePrivateItchLiquidity,verifyPrivateItchPartitionSource} from '../lib/private-itch-partitions.mjs';
import {reviewPrivateItchPartitionStudy,runPrivateItchPartitionStudy} from '../lib/private-itch-partition-study.mjs';
import {defaultMarketCoreBinary,reconstructMbo} from '../lib/market-core.mjs';
import {encodeMboEvents} from '../lib/mbo-dataset.mjs';
import {decodeNasdaqItchDataset} from '../lib/nasdaq-itch-import.mjs';
import {importPrivateMbo,normalizePrivateMbo} from '../lib/private-mbo-store.mjs';
import {runPrivateMboArchive} from '../lib/private-mbo-archive.mjs';
import {observeMboDataset} from '../lib/mbo-observations.mjs';
import {runMboScenario} from '../lib/mbo-scenario.mjs';
import {reconcileMboReference} from '../lib/mbo-reconciliation.mjs';
import {publishPrivateItchPrefix,readPrivateItchCapture} from '../lib/private-itch-source.mjs';

const settings={datasetId:'itch-fixture',instrumentId:'XNAS:EXAMPLE',symbol:'EXAMPLE',
 dayStartUtc:'2025-01-06T05:00:00.000Z',capturedAt:'2025-01-07T06:00:00.000Z',rightsReference:'FIXTURE'};

function frame(type,length,time,locate,fields) {
 const record=Buffer.alloc(length+2);
 record.writeUInt16BE(length);
 const payload=record.subarray(2);
 payload.write(type);
 payload.writeUInt16BE(locate,1);
 payload.writeUIntBE(time,5,6);
 fields(payload);
 return record;
}
function system(time,code) {return frame('S',12,time,0,row=>row.write(code,11));}
function directory(time,locate,symbol) {return frame('R',39,time,locate,row=>row.write(symbol.padEnd(8),11));}
function add(time,locate,id,side,quantity,symbol,price) {
 return frame('A',36,time,locate,row=>{
  row.writeBigUInt64BE(BigInt(id),11);row.write(side,19);row.writeUInt32BE(quantity,20);
  row.write(symbol.padEnd(8),24);row.writeUInt32BE(price,32);
 });
}
const prefix=[system(1,'O'),directory(2,2,'OTHER'),directory(3,1,'EXAMPLE'),
 add(4,2,200,'B',25,'OTHER',990000),add(5,1,100,'B',10,'EXAMPLE',1000000),
 add(6,1,101,'S',20,'EXAMPLE',1010000)];
const replacement=frame('U',35,7,1,row=>{
 row.writeBigUInt64BE(100n,11);row.writeBigUInt64BE(102n,19);row.writeUInt32BE(15,27);row.writeUInt32BE(1005000,31);
});
const execution=frame('C',36,8,1,row=>{
 row.writeBigUInt64BE(102n,11);row.writeUInt32BE(3,19);row.writeBigUInt64BE(88n,23);
 row.write('N',31);row.writeUInt32BE(1004000,32);
});
const capture=Buffer.concat([...prefix,replacement,execution,system(9,'C')]);
const sequences=9223372036854775810n;
function datagram(sequence, messages, count=messages.length, session='T20250106') {
 const payload=Buffer.concat(messages);
 const packet=Buffer.alloc(22+payload.length);
 packet.writeUInt16BE(packet.length-2);
 packet.write(session.padEnd(10),2);
 packet.writeBigUInt64BE(sequence,12);
 packet.writeUInt16BE(count,20);
 payload.copy(packet,22);
 return packet;
}
const sequencedCapture=Buffer.concat([
 datagram(sequences,prefix),
 datagram(sequences+6n,[]),
 datagram(sequences+6n,[replacement,execution,system(9,'C')]),
 datagram(sequences+9n,[],65535)
]);

test('MoldUDP64 verifies captured packet order and exact 64-bit transport sequence',()=>{
 const {manifest,normalized}=decodeNasdaqItchDataset(sequencedCapture,settings,{format:'moldudp64'});
 assert.equal(manifest.sourceFrameCoverage.transportContinuity,'operator-declared-contiguous');
 assert.deepEqual(normalized.sourceFrames.transport,{
  session:'T20250106',packetCount:4,messageCount:9,firstSequence:String(sequences),lastSequence:String(sequences+8n),endOfSession:true
 });
 assert.deepEqual(normalized.sourceFrames.ordinals,[1,5,6,7,7,8]);
 assert.throws(()=>decodeNasdaqItchDataset(Buffer.concat([
  datagram(sequences,prefix),datagram(sequences+7n,[replacement])
 ]),settings,{format:'moldudp64'}),/sequence discontinuity/);
 assert.throws(()=>decodeNasdaqItchDataset(datagram(sequences,prefix,5),settings,{format:'moldudp64'}),/message count/);
 assert.throws(()=>decodeNasdaqItchDataset(Buffer.concat([
  datagram(sequences,prefix),datagram(sequences+6n,[replacement],1,'OTHER')
 ]),settings,{format:'moldudp64'}),/crosses sessions/);
});

test('ITCH projection preserves exact order references and atomic framed replacements',()=>{
 const {manifest,normalized}=decodeNasdaqItchDataset(capture,settings);
 assert.equal(manifest.sourceFrameCoverage.transportContinuity,'unverified');
 assert.equal(manifest.sourceFrameCoverage.completeMessageDay,true);
 assert.deepEqual(manifest.sourceFrameCoverage.atomicSequenceCutoffs,[1,2,3,5,6]);
 assert.deepEqual(normalized.sourceFrames.ordinals,[1,5,6,7,7,8]);
 assert.deepEqual(normalized.events.slice(3).map(({action,orderId,quantity,priceTicks})=>[action,orderId,quantity,priceTicks]),[
  ['cancel','100',10,undefined],['add','102',15,1005000],['execute','102',3,undefined]
 ]);
 assert.equal(normalized.events[3].eventTimeNs,normalized.events[4].eventTimeNs);
 assert.equal(manifest.instrument.tickSize,'0.0001');
 const half=decodeNasdaqItchDataset(Buffer.concat(prefix),settings);
 assert.equal(half.manifest.sourceFrameCoverage.completeMessageDay,false);
 assert.throws(()=>decodeNasdaqItchDataset(capture.subarray(0,-1),settings),/truncated/);
 assert.throws(()=>decodeNasdaqItchDataset(Buffer.concat(prefix.slice(1)),settings),/begin at start/);
 assert.throws(()=>decodeNasdaqItchDataset(Buffer.concat([...prefix,execution]),settings),/unknown selected order/);
 assert.throws(()=>decodeNasdaqItchDataset(capture,{...settings,dayStartUtc:'2025-01-06T04:00:00.000Z'}),/not Eastern midnight/);
 const changed=structuredClone(normalized);
 changed.sourceFrames.ordinals[4]=changed.sourceFrames.ordinals[5];
 assert.throws(()=>normalizePrivateMbo(changed),/ordinal or replacement/);
});

test('bounded capture prefix extraction keeps the original bytes and refuses overwrite',async t=>{
 const root=await mkdtemp(join(tmpdir(),'researchos-itch-prefix-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const input=join(root,'large.binary'),output=join(root,'prefix.binary');
 await writeFile(input,capture);
 await truncate(input,18*1024*1024);
 await assert.rejects(readPrivateItchCapture(input),/Extract a bounded/);
 const extracted=await publishPrivateItchPrefix(input,output,7);
 const exact=Buffer.concat([...prefix,replacement]);
 assert.equal(extracted.bytes,exact.length);
 assert.deepEqual(await readFile(output),exact);
 assert.equal(decodeNasdaqItchDataset(exact,settings).normalized.sourceFrames.frameCount,7);
 await assert.rejects(publishPrivateItchPrefix(input,output,6),{code:'EEXIST'});
 assert.deepEqual(await readFile(output),exact);
});

test('ITCH archive and research only use complete source frames', {
 skip:process.env.REQUIRE_MARKET_CORE!=='1'||process.env.REQUIRE_PRIVATE_MBO_ARCHIVE!=='1'
}, async t=>{
 const root=await mkdtemp(join(tmpdir(),'researchos-itch-test-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const {manifest,normalized}=decodeNasdaqItchDataset(capture,settings);
 const dataset={manifest,events:normalized.events};
 const input=join(root,'normalized.input'),raw=join(root,'capture.raw');
 await Promise.all([writeFile(input,JSON.stringify(normalized)),writeFile(raw,capture)]);
 const imported=await importPrivateMbo(root,input,{sourcePath:raw});
 assert.equal(imported.sourceAttestation.datasetSha256,manifest.datasetSha256);
 const archive=await runPrivateMboArchive('archive',root,manifest.datasetId);
 assert.equal(archive.archiveVersion,3);
 const filter={venue:'XNAS',instrument:settings.instrumentId};
 await assert.rejects(runPrivateMboArchive('query',root,manifest.datasetId,{...filter,cutoff:4}),/valid sequence/);
 const ordinal=await runPrivateMboArchive('source-cutoff',root,manifest.datasetId,{...filter,throughSource:'7'});
 assert.equal(ordinal.sourceAxis,'file-frame-ordinal');
 assert.equal(ordinal.projectedThroughSequence,5);
 await assert.rejects(observeMboDataset(dataset,4,1),/source boundary/);
 const book=await observeMboDataset(dataset,6,1);
 assert.deepEqual(book.quote.bid,{priceTicks:1005000,quantity:12});
 const config={initialCashTicks:'10000000',throughSequence:6,orders:[{sequence:3,latencyNs:'1',side:'sell',quantity:1}]};
 const run=await runMboScenario(dataset,config);
 assert.equal(run.journal[0].executionSequence,5);
 await assert.rejects(runMboScenario(dataset,{...config,throughSequence:4}),/source boundary/);
 const exact=decodeNasdaqItchDataset(sequencedCapture,{...settings,datasetId:'itch-transport'},{format:'moldudp64'});
 const metadata=join(root,'capture.input');
 await Promise.all([writeFile(input,JSON.stringify(exact.normalized)),writeFile(raw,sequencedCapture),
  writeFile(metadata,JSON.stringify({...settings,datasetId:'itch-transport'}))]);
 await importPrivateMbo(root,input,{sourcePath:raw});
 assert.equal((await runPrivateMboArchive('archive',root,'itch-transport')).archiveVersion,4);
 const throughSource=String(sequences+6n);
 const sourceQuery=await runPrivateMboArchive('source-cutoff',root,'itch-transport',{...filter,throughSource});
 assert.equal(sourceQuery.sourceAxis,'moldudp64-message-sequence');
 assert.equal(sourceQuery.throughSource,throughSource);
 assert.equal(sourceQuery.projectedThroughSequence,5);
 assert.deepEqual(sourceQuery.actions,ordinal.actions);
 await assert.rejects(runPrivateMboArchive('source-cutoff',root,'itch-transport',{...filter,throughSource:'9007199254740999'}),/within the capture/);
 const cli=fileURLToPath(new URL('../scripts/private-itch.mjs',import.meta.url));
 const {stdout}=await promisify(execFile)(process.execPath,[cli,'--verify',root,'itch-transport',raw,metadata]);
 const verification=JSON.parse(stdout);
 assert.equal(verification.matched,true);
 assert.equal(verification.transportContinuity,'checked-in-supplied-capture');
 const sourceReference={schemaVersion:2,depthLevels:1,datasetSha256:exact.manifest.datasetSha256,
  sourceAxis:'moldudp64-message-sequence',snapshots:[
   ...[sequences,sequences+1n].map(value=>({sourceCutoff:String(value),status:'empty',bids:[],asks:[]})),
   {sourceCutoff:String(sequences+6n),status:'two-sided',
    bids:[{priceTicks:1005000,quantity:15,orders:[{orderId:'102',quantity:15}]}],
    asks:[{priceTicks:1010000,quantity:20,orders:[{orderId:'101',quantity:20}]}]}
  ]};
 const exactDataset={manifest:exact.manifest,events:exact.normalized.events,sourceFrames:exact.normalized.sourceFrames};
 const reconcile=input=>reconcileMboReference(exactDataset,Buffer.from(JSON.stringify(input)));
 const sourceMatch=await reconcile(sourceReference);
 assert.equal(sourceMatch.matched,true);
 assert.deepEqual(sourceMatch.checkpoints.map(row=>row.sequence),[1,1,5]);
 assert.equal(sourceMatch.checkpoints[2].sourceCutoff,String(sequences+6n));
 await assert.rejects(reconcile({...sourceReference,sourceAxis:'file-frame-ordinal'}),/axis does not match/);
 await assert.rejects(reconcile({...sourceReference,snapshots:[...sourceReference.snapshots].reverse()}),/must increase/);
 const frameReference={...sourceReference,datasetSha256:manifest.datasetSha256,sourceAxis:'file-frame-ordinal',
  snapshots:sourceReference.snapshots.map((row,index)=>({...row,sourceCutoff:['1','2','7'][index]}))};
 const frameMatch=await reconcileMboReference({...dataset,sourceFrames:normalized.sourceFrames},Buffer.from(JSON.stringify(frameReference)));
 assert.equal(frameMatch.matched,true);
 assert.deepEqual(frameMatch.checkpoints.map(row=>row.sequence),[1,1,5]);
 const queueCapture=Buffer.concat([...prefix,add(6,1,105,'B',5,'EXAMPLE',1000000),
  frame('U',35,7,1,row=>{
   row.writeBigUInt64BE(100n,11);row.writeBigUInt64BE(102n,19);row.writeUInt32BE(15,27);row.writeUInt32BE(1000000,31);
  })]);
 const queue=decodeNasdaqItchDataset(queueCapture,{...settings,datasetId:'queue-fixture'});
 const queueDataset={manifest:queue.manifest,events:queue.normalized.events};
 const reference={schemaVersion:2,depthLevels:1,datasetSha256:queue.manifest.datasetSha256,snapshots:[
  {sequence:6,status:'two-sided',bids:[{priceTicks:1000000,quantity:20,orders:[
   {orderId:'105',quantity:5},{orderId:'102',quantity:15}
  ]}],asks:[{priceTicks:1010000,quantity:20,orders:[{orderId:'101',quantity:20}]}]}
 ]};
 const match=await reconcileMboReference(queueDataset,Buffer.from(JSON.stringify(reference)));
 assert.equal(match.matched,true);
 const referencePath=join(root,'reference.input');
 await Promise.all([writeFile(input,JSON.stringify(queue.normalized)),writeFile(raw,queueCapture),
  writeFile(metadata,JSON.stringify({...settings,datasetId:'queue-fixture'})),writeFile(referencePath,JSON.stringify(reference))]);
 await importPrivateMbo(root,input,{sourcePath:raw});
 await runPrivateMboArchive('archive',root,'queue-fixture');
 const validate=['--validate',root,'queue-fixture',raw,metadata,referencePath];
 const validation=JSON.parse((await promisify(execFile)(process.execPath,[cli,...validate])).stdout);
 assert.equal(validation.status,'supplied-evidence-matched');
 assert.equal(validation.archive.version,3);
 assert.equal(validation.source.transportContinuity,'unverified');
 assert.match(validation.evidenceSha256,/^[0-9a-f]{64}$/);
 reference.snapshots[0].bids[0].orders.reverse();
 const priorityMismatch=await reconcileMboReference(queueDataset,Buffer.from(JSON.stringify(reference)));
 assert.deepEqual(priorityMismatch.checkpoints[0].differences,['bid-orders']);
 await writeFile(referencePath,JSON.stringify(reference));
 await assert.rejects(promisify(execFile)(process.execPath,[cli,...validate]),error=>{
  const report=JSON.parse(error.stdout);
  assert.equal(report.status,'checkpoint-mismatch');
  assert.equal(report.archive,null);
  return error.code===1;
 });
});

test('streamed ITCH frames preserve source ordinals across partial reads',async()=>{
 const bytes=Buffer.concat([...prefix,replacement,execution,system(9,'C')]);
 async function* chunks(){for(let i=0;i<bytes.length;i+=7)yield bytes.subarray(i,i+7);}
 const frames=[];
 for await(const decoded of streamNasdaqItchFrames(chunks()))frames.push(decoded);
 assert.deepEqual(frames,[...readNasdaqItchFrames(bytes)]);
 async function* truncated(){yield bytes.subarray(0,-1);}
 await assert.rejects(async()=>{for await(const ignored of streamNasdaqItchFrames(truncated()))void ignored;},/Truncated/);
});

test('streamed ITCH partitions preserve replacement atomicity and checkpoint parity',
 {skip:!process.env.REQUIRE_MARKET_CORE},async t=>{
 const root=await mkdtemp(join(tmpdir(),'itch-partitions-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'capture.bin');
 const bytes=Buffer.concat([...prefix,replacement,execution,system(9,'C')]);
 await writeFile(path,bytes);
 const report=await publishPrivateItchPartitions(root,path,settings,{partitionEvents:2});
 const records=await Promise.all(report.partitions.map(async part=>
  JSON.parse(await readFile(join(root,settings.datasetId,part.name),'utf8'))));
 assert(report.coverage.completeMessageDay);
 assert(records.some(record=>record.ordinals.join(',')==='7,7'));
 const events=decodeNasdaqItchDataset(bytes,settings).normalized.events;
 assert.deepEqual(records.flatMap(record=>record.events),events);
 const [book]=await reconstructMbo(defaultMarketCoreBinary(),encodeMboEvents(events),[events.at(-1)]);
 assert.deepEqual(records.at(-1).checkpoint,book);
 const audit=await auditPrivateItchPartitions(root,settings.datasetId);
 assert.equal(audit.throughSequence,events.at(-1).sequence);
 assert.equal((await verifyPrivateItchPartitionSource(root,settings.datasetId,path)).matched,true);
 assert.deepEqual((await replayPrivateItchPartition(root,settings.datasetId,book.sequence)).book,book);
 const atomic=records.find(record=>record.ordinals.join(',')==='7,7');
 await assert.rejects(replayPrivateItchPartition(root,settings.datasetId,atomic.events[0].sequence),/atomic ITCH frame/);
 await assert.rejects(publishPrivateItchPartitions(root,path,settings),{code:'EEXIST'});
 assert.equal((await readdir(join(root,settings.datasetId))).length,records.length+1);
 await writeFile(path,bytes.subarray(0,-1));
 assert.equal((await verifyPrivateItchPartitionSource(root,settings.datasetId,path)).matched,false);
 await assert.rejects(publishPrivateItchPartitions(root,path,{...settings,datasetId:'truncated'},{partitionEvents:2}),/Truncated/);
 assert(!(await readdir(root)).includes('truncated'));
 await writeFile(join(root,settings.datasetId,report.partitions[0].name),'{}');
 await assert.rejects(auditPrivateItchPartitions(root,settings.datasetId),/digest mismatch/);
});

test('streamed MoldUDP64 partitions check continuity and replay exact 64-bit source cutoffs',
 {skip:!process.env.REQUIRE_MARKET_CORE},async t=>{
 const root=await mkdtemp(join(tmpdir(),'mold-partitions-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'packets.bin');
 await writeFile(path,sequencedCapture);
 const report=await publishPrivateItchPartitions(root,path,settings,{format:'moldudp64',partitionEvents:2});
 const baseline=decodeNasdaqItchDataset(sequencedCapture,settings,{format:'moldudp64'});
 assert.deepEqual(report.source.transport,baseline.normalized.sourceFrames.transport);
 const identity={provider:'Nasdaq',dataset:'TotalView-ITCH 5.0',providerSymbol:'EXAMPLE',
  instrument:report.instrument,assetClass:'equity',validFrom:'2025-01-01T00:00:00Z',validTo:null,
  knownAt:'2025-01-01T00:00:00Z',evidenceRef:'fixture'};
 const attest=entry=>attestPrivateItchPartitionIdentity(root,settings.datasetId,{schemaVersion:1,entries:[entry]});
 assert.equal((await attest(identity)).manifestSha256,report.manifestSha256);
 await assert.rejects(attest({...identity,knownAt:'2025-01-08T00:00:00Z'}),/point-in-time/);
 const replacement=await replayPrivateItchSourceCutoff(root,settings.datasetId,String(sequences+6n));
 assert.equal(replacement.sourceAxis,'moldudp64-message-sequence');
 assert.equal(replacement.sourceFrame,7);
 assert.equal(replacement.book.sequence,5);
 const unchanged=await replayPrivateItchSourceCutoff(root,settings.datasetId,String(sequences+8n));
 assert.equal(unchanged.sourceFrame,8);
 const samples=await samplePrivateItchLiquidity(root,settings.datasetId,{depthLevels:1,
  sourceCutoffs:[sequences,sequences+1n,sequences+6n,sequences+8n].map(String)});
 assert.deepEqual(samples.rows.map(row=>row.sequence),[1,1,5,6]);
 assert.deepEqual(samples.rows.map(row=>row.spreadTicks),[null,null,5000,5000]);
 assert.deepEqual(samples.rows[2].bids,[{priceTicks:1005000,quantity:15}]);
 assert(samples.rows.every(row=>row.bids.every(level=>level.orders===undefined)));
 await assert.rejects(samplePrivateItchLiquidity(root,settings.datasetId,{depthLevels:1,
  sourceCutoffs:[sequences+1n,sequences].map(String)}),/increase/);
 const config={fromSource:String(sequences+6n),throughSource:String(sequences+8n),
  order:{side:'sell',quantity:15},cases:[
   {name:'instant',latencyNs:'0'},{name:'delayed',latencyNs:'1',feeBps:10},
   {name:'late',latencyNs:'10'}
  ]};
 const sensitivity=await runPrivateItchExecutionSensitivity(root,settings.datasetId,config);
 assert.deepEqual(sensitivity.cases.map(row=>row.result.status),['evaluated','evaluated','arrival-outside-observed-window']);
 assert.deepEqual(sensitivity.cases.slice(0,2).map(row=>row.result.simulation.filledQuantity),[15,12]);
 assert.deepEqual(sensitivity.cases.slice(0,2).map(row=>row.result.sequence),[5,6]);
 assert(sensitivity.cases[1].result.simulation.feeTicks>0);
 assert.deepEqual(await runPrivateItchExecutionSensitivity(root,settings.datasetId,config),sensitivity);

 await assert.rejects(replayPrivateItchSourceCutoff(root,settings.datasetId,String(sequences+9n)),/outside/);
 const reference={schemaVersion:1,kind:'private-itch-partition-reference',sourceSha256:report.source.sha256,
  sourceAxis:'moldudp64-message-sequence',depthLevels:1,snapshots:[
   {sourceCutoff:String(sequences),status:'empty',bids:[],asks:[]},
   {sourceCutoff:String(sequences+6n),status:'two-sided',
    bids:[{priceTicks:1005000,quantity:15,orders:[{orderId:'102',quantity:15}]}],
    asks:[{priceTicks:1010000,quantity:20,orders:[{orderId:'101',quantity:20}]}]}
  ]};
 const reconcile=()=>reconcilePrivateItchPartitions(root,settings.datasetId,Buffer.from(JSON.stringify(reference)));
 assert.equal((await reconcile()).matched,true);
 reference.snapshots[1].bids[0].orders[0].orderId='100';
 const mismatch=await reconcile();
 assert.equal(mismatch.matched,false);
 assert.deepEqual(mismatch.checkpoints[1].differences,['bid-orders']);
 reference.sourceSha256='0'.repeat(64);
 await assert.rejects(reconcile(),/capture hash/);
 await writeFile(path,Buffer.concat([datagram(sequences,prefix),datagram(sequences+7n,[execution])]));
 await assert.rejects(publishPrivateItchPartitions(root,path,{...settings,datasetId:'gap'},{format:'moldudp64',partitionEvents:2}),/discontinuity/);
 assert(!(await readdir(root)).includes('gap'));
 const packed=join(root,'capture.gz');
 await writeFile(packed,gzipSync(sequencedCapture));
 const compressed=await publishPrivateItchPartitions(root,packed,{...settings,datasetId:'gzip-fixture'},
  {format:'moldudp64',compression:'gzip',partitionEvents:2});
 assert.equal(compressed.source.compression,'gzip');
 assert.deepEqual(compressed.source.transport,report.source.transport);
 assert.notEqual(compressed.source.sha256,report.source.sha256);
 assert.deepEqual(compressed.partitions,report.partitions);
 assert.equal((await verifyPrivateItchPartitionSource(root,'gzip-fixture',packed)).matched,true);
 await writeFile(packed,gzipSync(sequencedCapture).subarray(0,-5));
 await assert.rejects(publishPrivateItchPartitions(root,packed,{...settings,datasetId:'bad-gzip'},
  {format:'moldudp64',compression:'gzip',partitionEvents:2}));
 assert(!(await readdir(root)).includes('bad-gzip'));
});

test('streamed payload capture ingests beyond the previous 16 MiB limit',
 {skip:!process.env.REQUIRE_MARKET_CORE},async t=>{
 const root=await mkdtemp(join(tmpdir(),'large-itch-partitions-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'large.bin');
 const file=await open(path,'wx',0o600);
 const ignored=directory(2,2,'OTHER');
 const block=Buffer.concat(Array(4096).fill(ignored));
 const copies=103;
 try{
  await file.writeFile(Buffer.concat(prefix));
  for(let i=0;i<copies;i++)await file.writeFile(block);
  await file.writeFile(Buffer.concat([replacement,execution,system(9,'C')]));
 }finally{await file.close();}
 const report=await publishPrivateItchPartitions(root,path,settings,{partitionEvents:2});
 assert(Number(report.source.bytes)>16*1024*1024);
 assert.equal(report.coverage.frameCount,prefix.length+4096*copies+3);
 assert.equal(report.coverage.sequence,6);
 assert.equal((await auditPrivateItchPartitions(root,settings.datasetId)).throughSequence,6);
});

test('partition Parquet archive verifies source-cutoff aggregates and fails on corrupt coverage',
 {skip:!process.env.REQUIRE_MARKET_CORE||!process.env.REQUIRE_PRIVATE_MBO_ARCHIVE},async t=>{
 const root=await mkdtemp(join(tmpdir(),'itch-partition-parquet-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'packets.bin');
 await writeFile(path,sequencedCapture);
 const report=await publishPrivateItchPartitions(root,path,settings,{format:'moldudp64',partitionEvents:2});
 const result=await archivePrivateItchPartitions(root,settings.datasetId);
 assert.equal(result.createdPartitions,report.partitions.length);
 assert.equal((await archivePrivateItchPartitions(root,settings.datasetId)).createdPartitions,0);
 const query=await archivePrivateItchPartitions(root,settings.datasetId,{sourceCutoff:String(sequences+6n)});
 assert.equal(query.projectedThroughSequence,5);
 assert.deepEqual(query.actions,{add:3,cancel:1,reset:1});
 assert.equal(query.sourceAxis,'moldudp64-message-sequence');
 const name=(await readdir(join(root,settings.datasetId))).find(value=>value.startsWith('archive-1-'));
 await writeFile(join(root,settings.datasetId,name),'damaged');
 await assert.rejects(archivePrivateItchPartitions(root,settings.datasetId,{sourceCutoff:String(sequences+6n)}),
  /Parquet operation failed/);
});

test('partition study verifies original captures, separates holdout and withholds incomplete paired totals',
 {skip:!process.env.REQUIRE_MARKET_CORE||!process.env.REQUIRE_PRIVATE_MBO_ARCHIVE},async t=>{
 const root=await mkdtemp(join(tmpdir(),'itch-full-study-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const sessions=[];
 for(const day of ['06','07','08']){
  const datasetId='session-'+day;
  const capture=datasetId+'.bin',reference=datasetId+'.reference.json';
  const bytes=Buffer.concat([...prefix,replacement,execution,system(10+Number(day),'C')]);
  await writeFile(join(root,capture),bytes);
  const report=await publishPrivateItchPartitions(root,join(root,capture),{...settings,datasetId,
   dayStartUtc:`2025-01-${day}T05:00:00.000Z`,capturedAt:'2025-01-10T06:00:00.000Z'},{partitionEvents:2});
  await archivePrivateItchPartitions(root,datasetId);
  await writeFile(join(root,reference),JSON.stringify({
   schemaVersion:1,kind:'private-itch-partition-reference',sourceSha256:report.source.sha256,
   sourceAxis:'file-frame-ordinal',depthLevels:1,snapshots:[{sourceCutoff:'7',status:'two-sided',
    bids:[{priceTicks:1005000,quantity:15,orders:[{orderId:'102',quantity:15}]}],
    asks:[{priceTicks:1010000,quantity:20,orders:[{orderId:'101',quantity:20}]}]}]
  }));
  sessions.push({datasetId,capture,reference,fromSource:'7',throughSource:'9'});
 }
 const filename=join(root,'study.json');
 await writeFile(filename,JSON.stringify({
  schemaVersion:1,hypothesis:'The modeled fee increases the cost of the same displayed-depth sweep.',
  holdoutFrom:'session-08',order:{side:'sell',quantity:10},
  cases:[{name:'baseline',latencyNs:'0'},{name:'fee',latencyNs:'0',feeBps:10}],sessions
 }));
 const report=await runPrivateItchPartitionStudy(root,filename);
 assert.equal(report.status,'supplied-evidence-matched');
 assert.deepEqual(report.training,{sessions:2,verifiedSessions:2,comparablePairs:2,totalDeltaCostTicks:'20100'});
 assert.deepEqual(report.holdout,{sessions:1,verifiedSessions:1,comparablePairs:1,totalDeltaCostTicks:'10050'});
 assert(!JSON.stringify(report).includes(root));
 const evidencePath=join(root,'evidence.json');
 await writeFile(evidencePath,JSON.stringify(report));
 const review=await reviewPrivateItchPartitionStudy(root,filename,evidencePath);
 assert.equal(review.status,'controls-passed');
 assert.equal(review.controls.length,3);
 assert(review.controls.every(row=>row.fillParity&&row.feeMonotonicity&&row.postCutoffAbstention));
 await writeFile(join(root,sessions[2].capture),'wrong bytes');
 const partial=await runPrivateItchPartitionStudy(root,filename);
 assert.equal(partial.status,'incomplete');
 assert.equal(partial.sessions[2].status,'source-mismatch');
 assert.equal(partial.holdout.totalDeltaCostTicks,null);
 assert.deepEqual(partial.training,report.training);
 assert.equal((await reviewPrivateItchPartitionStudy(root,filename,evidencePath)).status,'evidence-mismatch');
});

test('partition replay restores checkpoints with more open orders than one event partition',
 {skip:!process.env.REQUIRE_MARKET_CORE},async t=>{
 const root=await mkdtemp(join(tmpdir(),'itch-deep-book-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'deep.bin');
 const orders=Array.from({length:4100},(_,i)=>add(i+3,1,i+1,'B',1,'EXAMPLE',1000000));
 await writeFile(path,Buffer.concat([system(1,'O'),directory(2,1,'EXAMPLE'),...orders,system(4200,'C')]));
 const report=await publishPrivateItchPartitions(root,path,settings,{partitionEvents:2050});
 assert.equal(report.partitions.length,3);
 const snapshot=await replayPrivateItchSourceCutoff(root,settings.datasetId,String(orders.length+3));
 assert.equal(snapshot.book.bids[0].orders.length,4100);
 assert.equal((await auditPrivateItchPartitions(root,settings.datasetId)).throughSequence,4101);
 const benchmark=await benchmarkPrivateItchPartitions(root,settings.datasetId);
 assert.equal(benchmark.audit.throughSequence,4101);
 assert(benchmark.eventsPerSecond>0);
 assert(benchmark.partitionMilliseconds.p99>=benchmark.partitionMilliseconds.p50);
 assert(benchmark.maxSampledNodeRssBytes>0);
});
