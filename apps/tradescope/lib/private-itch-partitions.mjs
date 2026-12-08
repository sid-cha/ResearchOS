import {execFile} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {PassThrough,Readable} from 'node:stream';
import {createGunzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir,open,rename,rm} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {streamMoldUdpCapture} from './nasdaq-moldudp64.mjs';
import {streamNasdaqItchFrames} from './nasdaq-itch.mjs';
import {createNasdaqItchProjection} from './nasdaq-itch-import.mjs';
import {boundedRead,privateRoot} from './private-mbo-store.mjs';
import {createMarketCoreCapabilityProbe,defaultMarketCoreBinary,reconstructMbo,withMarketCoreCheckpointChain} from './market-core.mjs';
import {createMboIdentityRegistry} from './mbo-identity.mjs';
import {normalizeMboOrder,simulateMboSweep} from './mbo-simulation.mjs';
import {topOfBookMetrics} from './mbo-liquidity.mjs';
import {compareMboReferenceBook,parseMboReferenceBook} from './mbo-reconciliation.mjs';
import {encodeMboEvents,validateMboInstrument} from './mbo-dataset.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const datasetId=/^[a-z0-9][a-z0-9-]{0,63}$/;
const manifestName='manifest.json';

async function openCapture(filename){
 const path=resolve(filename);
 const sourcePath=join(await privateRoot(dirname(path)),basename(path));
 return open(sourcePath,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
}

async function persistPrivateFile(filename,bytes){
 const file=await open(filename,'wx',0o600);
 try{await file.writeFile(bytes);await file.sync();}
 finally{await file.close();}
}

async function* decompressCapture(chunks){
 const output=new PassThrough();
 const completion=pipeline(Readable.from(chunks),createGunzip(),output).then(()=>null,error=>error);
 try{
  yield* output;
  const error=await completion;
  if(error)throw error;
 }finally{
  output.destroy();
  await completion;
 }
}

function assertStableCapture(before,after,bytes){
 if(bytes!==before.size||after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs){
  throw new Error('ITCH capture changed during read');
 }
}


export async function publishPrivateItchPartitions(root,filename,settings,{
 format='payload',compression='none',partitionEvents=4096,cli=defaultMarketCoreBinary()
}={}){
 const projection=createNasdaqItchProjection(settings);
 if(!['payload','moldudp64'].includes(format)||!['none','gzip'].includes(compression)){
  throw new Error('Unknown ITCH capture format or compression');
 }
 if(!datasetId.test(settings.datasetId)||!Number.isInteger(partitionEvents)||partitionEvents<2||partitionEvents>4096){
  throw new Error('Choose a valid study dataset ID and 2 to 4096 events per partition');
 }
 const instrument=validateMboInstrument({
  id:settings.instrumentId,symbol:settings.symbol,venue:'XNAS',currency:'USD',tickSize:'0.0001'
 });
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(settings.capturedAt)||
    !Number.isFinite(Date.parse(settings.capturedAt))||new Date(settings.capturedAt).toISOString()!==settings.capturedAt||
    !settings.rightsReference.trim()||settings.rightsReference.length>160||/[\x00-\x1f\x7f]/.test(settings.rightsReference)){
  throw new Error('Use an exact UTC capture timestamp and a bounded rights reference');
 }
 const capability=await createMarketCoreCapabilityProbe(cli)();
 if(capability.status!=='available'||partitionEvents>capability.maxEvents){
  throw new Error('Build a compatible MarketCore CLI for the selected partition size');
 }
 const maxCheckpointOrders=capability.maxCheckpointOrders??capability.maxEvents;
 const target=join(await privateRoot(root),settings.datasetId);
 const file=await openCapture(filename);
 let created=false;
 try{
  const before=await file.stat({bigint:true});
  if(!before.isFile()||before.size===0n)throw new Error('Expected a nonempty regular ITCH capture file');
  await mkdir(target,{mode:0o700});
  created=true;
  const sourceHash=createHash('sha256');
  let sourceBytes=0n;
  async function* chunks(){
   for await(const chunk of file.createReadStream({autoClose:false})){
    sourceHash.update(chunk);
    sourceBytes+=BigInt(chunk.length);
    yield chunk;
   }
  }
  let events=[],ordinals=[],checkpoint=null,previousSha256=null;
  const partitions=[];
  async function publish(){
   if(partitions.length>=8192)throw new Error('ITCH study exceeds the partition count limit');
   const [next]=await reconstructMbo(cli,encodeMboEvents(events),[events.at(-1)],checkpoint);
   if(next.status!=='ready')throw new Error('MarketCore did not produce a ready checkpoint');
   const openOrders=[...next.bids,...next.asks].reduce((count,level)=>count+level.orders.length,0);
   if(openOrders>maxCheckpointOrders)throw new Error('MarketCore checkpoint exceeds the supported open-order count');
   const index=partitions.length+1;
   const name='part-'+index+'.json';
   const record={schemaVersion:1,index,previousSha256,events,ordinals,checkpoint:next};
   const bytes=JSON.stringify(record);
   const sha256=digest(bytes);
   await persistPrivateFile(join(target,name),bytes);
   partitions.push({name,sha256,firstSequence:events[0].sequence,lastSequence:next.sequence,
    firstFrame:ordinals[0],lastFrame:ordinals.at(-1)});
   checkpoint=next;
   previousSha256=sha256;
   events=[];
   ordinals=[];
  }

  const source=compression==='gzip'?decompressCapture(chunks()):chunks();
  const transportStream=format==='moldudp64'?streamMoldUdpCapture(source):null;
  for await(const frame of streamNasdaqItchFrames(transportStream?.payloads??source)){
   const projected=projection.consume(frame);
   if(events.length+projected.length>partitionEvents)await publish();
   for(const event of projected){
    events.push(event);
    ordinals.push(frame.ordinal);
   }
  }
  const coverage=projection.finish();
  const transport=transportStream?.finish();
  if(Date.parse(settings.capturedAt)<Date.parse(coverage.session.endsAt)){
   throw new Error('Historical ITCH capture requires a capture timestamp after session close and a rights reference');
  }
  if(events.length)await publish();
  const after=await file.stat({bigint:true});
  assertStableCapture(before,after,sourceBytes);
  const manifest={schemaVersion:1,kind:'private-itch-partitions',datasetId:settings.datasetId,
   instrument,
   source:{format:transport?'itch-moldudp64-v1':'itch-file-ordinal-v1',sha256:sourceHash.digest('hex'),bytes:String(sourceBytes),
    capturedAt:settings.capturedAt,rightsReference:settings.rightsReference,compression,
    transportContinuity:transport?'checked-in-supplied-capture':'unverified',...(transport?{transport}:{})},
   coverage,partitions};
  const report={...manifest,manifestSha256:digest(JSON.stringify(manifest))};
  await persistPrivateFile(join(target,manifestName+'.tmp'),JSON.stringify(report));
  await rename(join(target,manifestName+'.tmp'),join(target,manifestName));
  return report;
 }catch(error){
  if(created)await rm(target,{recursive:true,force:true});
  throw error;
 }finally{await file.close();}
}

const sha256=/^[a-f0-9]{64}$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;

async function readSession(root,id){
 if(typeof id!=='string'||!datasetId.test(id))throw new Error('Invalid partition dataset ID');
 const directory=await privateRoot(join(await privateRoot(root),id));
 const {manifestSha256,...manifest}=JSON.parse(await boundedRead(join(directory,manifestName)));
 if(manifestSha256!==digest(JSON.stringify(manifest))||manifest.schemaVersion!==1||
    manifest.kind!=='private-itch-partitions'||manifest.datasetId!==id||
    !Array.isArray(manifest.partitions)||!manifest.partitions.length||manifest.partitions.length>8192){
  throw new Error('Invalid ITCH partition manifest');
 }
 let sequence=0,frame=0;
 for(const [index,part] of manifest.partitions.entries()){
  if(part.name!=='part-'+(index+1)+'.json'||typeof part.sha256!=='string'||!sha256.test(part.sha256)||
     part.firstSequence!==sequence+1||!positive(part.lastSequence)||part.lastSequence<part.firstSequence||
     part.lastSequence-part.firstSequence>=4096||!positive(part.firstFrame)||part.firstFrame<=frame||(index===0&&part.firstFrame!==1)||
     !positive(part.lastFrame)||part.lastFrame<part.firstFrame){
   throw new Error('Invalid ITCH partition range');
  }
  sequence=part.lastSequence;
  frame=part.lastFrame;
 }
 if(manifest.coverage?.sequence!==sequence||!positive(manifest.coverage.frameCount)||manifest.coverage.frameCount<frame){
  throw new Error('ITCH partition coverage disagrees with the manifest ranges');
 }
 const source=manifest.source;
 if(source?.format==='itch-moldudp64-v1'){
  const transport=source.transport;
  if(!transport||!['firstSequence','lastSequence'].every(key=>typeof transport[key]==='string'&&/^[1-9][0-9]{0,19}$/.test(transport[key]))||
     transport.messageCount!==manifest.coverage.frameCount||
     BigInt(transport.lastSequence)>18446744073709551615n||
     BigInt(transport.lastSequence)-BigInt(transport.firstSequence)+1n!==BigInt(transport.messageCount)){
   throw new Error('Invalid ITCH transport sequence range');
  }
 }else if(source?.format!=='itch-file-ordinal-v1'){
  throw new Error('Invalid ITCH partition source format');
 }
 return {directory,manifest,manifestSha256};
}

async function readPartition(session,index){
 const entry=session.manifest.partitions[index];
 const bytes=await boundedRead(join(session.directory,entry.name),12*1024*1024);
 if(digest(bytes)!==entry.sha256)throw new Error('ITCH partition digest mismatch: '+entry.name);
 const {schemaVersion,index:ordinal,previousSha256,events,ordinals,checkpoint}=JSON.parse(bytes);
 const eventCount=entry.lastSequence-entry.firstSequence+1;
 if(schemaVersion!==1||ordinal!==index+1||
    previousSha256!==(session.manifest.partitions[index-1]?.sha256??null)||
    !Array.isArray(events)||events.length!==eventCount||!Array.isArray(ordinals)||ordinals.length!==eventCount||
    ordinals[0]!==entry.firstFrame||ordinals.at(-1)!==entry.lastFrame||
    ordinals.some((value,i)=>!positive(value)||(i>0&&value<ordinals[i-1]))||
    events.some((event,i)=>event?.sequence!==entry.firstSequence+i)||
    checkpoint?.sequence!==entry.lastSequence||checkpoint.eventTimeNs!==events.at(-1).eventTimeNs||
    checkpoint.status!=='ready'||!Array.isArray(checkpoint.bids)||!Array.isArray(checkpoint.asks)){
  throw new Error('Invalid ITCH partition contents: '+entry.name);
 }
 return {events,ordinals,checkpoint};
}

export async function describePrivateItchPartitions(root,id){
 const {manifest,manifestSha256}=await readSession(root,id);
 const {coverage,instrument,source}=manifest;
 return {id,manifestSha256,sourceSha256:source.sha256,instrument,session:coverage.session,completeMessageDay:coverage.completeMessageDay,
  transportContinuity:source.transportContinuity,sourceThrough:String(source.transport?.lastSequence??coverage.frameCount)};
}

export async function attestPrivateItchPartitionIdentity(root,id,registryInput){
 const partition=await describePrivateItchPartitions(root,id);
 const registry=createMboIdentityRegistry(registryInput);
 const match=registry.attest({
  source:{provider:'Nasdaq',dataset:'TotalView-ITCH 5.0'},instrument:partition.instrument,
  session:partition.session,datasetSha256:partition.manifestSha256
 },partition.instrument.symbol);
 return {schemaVersion:1,kind:'private-itch-partition-identity',datasetId:id,
  manifestSha256:partition.manifestSha256,registrySha256:match.registrySha256,identity:match.identity};
}

export async function auditPrivateItchPartitions(root,id,{cli=defaultMarketCoreBinary()}={}){
 return auditSession(await readSession(root,id),cli);
}

async function auditSession(session,cli,sample){
 const capability=await createMarketCoreCapabilityProbe(cli)();
 const check=async next=>{
  let previous=null;
  for(let i=0;i<session.manifest.partitions.length;i++){
   const begun=sample?performance.now():0;
   const {events,checkpoint}=await readPartition(session,i);
   const replayed=await next(events,previous);
   if(!isDeepStrictEqual(replayed,checkpoint))throw new Error('ITCH checkpoint replay mismatch at partition '+(i+1));
   previous=replayed;
   if(sample)sample(performance.now()-begun);
  }
  return previous;
 };
 const previous=capability.checkpointChainVersion===1
  ?await withMarketCoreCheckpointChain(cli,check)
  :await check(async(events,checkpoint)=>(await reconstructMbo(cli,encodeMboEvents(events),[events.at(-1)],checkpoint))[0]);
 return {schemaVersion:1,kind:'private-itch-partition-audit',datasetId:session.manifest.datasetId,manifestSha256:session.manifestSha256,
  partitions:session.manifest.partitions.length,throughSequence:previous.sequence,
  completeMessageDay:session.manifest.coverage.completeMessageDay,transportContinuity:session.manifest.source.transportContinuity};
}

export async function benchmarkPrivateItchPartitions(root,id,{cli=defaultMarketCoreBinary()}={}){
 const session=await readSession(root,id);
 const times=[];
 let maxSampledNodeRssBytes=process.memoryUsage().rss;
 const start=performance.now();
 const audit=await auditSession(session,cli,elapsed=>{
  times.push(elapsed);
  maxSampledNodeRssBytes=Math.max(maxSampledNodeRssBytes,process.memoryUsage().rss);
 });
 const elapsedMs=performance.now()-start;
 times.sort((a,b)=>a-b);
 const percentile=fraction=>times[Math.ceil(times.length*fraction)-1];
 const engine=await createMarketCoreCapabilityProbe(cli)();
 return {schemaVersion:1,kind:'private-itch-partition-benchmark',audit,engine,
  runtime:{node:process.version,platform:process.platform,architecture:process.arch},
  elapsedMs,eventsPerSecond:audit.throughSequence*1000/elapsedMs,
  partitionMilliseconds:{p50:percentile(0.5),p95:percentile(0.95),p99:percentile(0.99),max:times.at(-1)},
  maxSampledNodeRssBytes,scope:'partition-integrity-read-and-native-checkpoint-replay'};
}

export async function replayPrivateItchPartition(root,id,sequence,{cli=defaultMarketCoreBinary()}={}){
 if(!positive(sequence))throw new Error('Choose a positive event sequence');
 const session=await readSession(root,id);
 const i=session.manifest.partitions.findIndex(part=>sequence>=part.firstSequence&&sequence<=part.lastSequence);
 if(i<0)throw new Error('Sequence is outside the ITCH partition coverage');
 const {events,ordinals}=await readPartition(session,i);
 const cutoff=sequence-events[0].sequence;
 if(ordinals[cutoff]===ordinals[cutoff+1])throw new Error('Sequence falls inside an atomic ITCH frame');
 return replayAt(session,i,events,ordinals,cutoff,cli);
}

export async function replayPrivateItchSourceCutoff(root,id,sourceCutoff,{cli=defaultMarketCoreBinary()}={}){
 return replaySource(await readSession(root,id),sourceCutoff,cli);
}

const sourceAxis=session=>session.manifest.source.transport?'moldudp64-message-sequence':'file-frame-ordinal';

function frameAt(session,sourceCutoff){
 if(typeof sourceCutoff!=='string'||!/^[1-9][0-9]{0,19}$/.test(sourceCutoff))throw new Error('Choose an exact source cutoff');
 const origin=BigInt(session.manifest.source.transport?.firstSequence??1);
 const frame=BigInt(sourceCutoff)-origin+1n;
 if(frame<1n||frame>BigInt(session.manifest.coverage.frameCount)){
  throw new Error('Source cutoff is outside the ITCH capture coverage');
 }
 return Number(frame);
}

async function replaySource(session,sourceCutoff,cli){
 const frame=frameAt(session,sourceCutoff);
 const i=session.manifest.partitions.findLastIndex(part=>part.firstFrame<=frame);
 const {events,ordinals}=await readPartition(session,i);
 const cutoff=ordinals.findLastIndex(ordinal=>ordinal<=frame);
 return {...await replayAt(session,i,events,ordinals,cutoff,cli),sourceCutoff,sourceAxis:sourceAxis(session)};
}

async function replayAt(session,i,events,ordinals,cutoff,cli){
 const previous=i===0?null:(await readPartition(session,i-1)).checkpoint;
 const [book]=await reconstructMbo(cli,encodeMboEvents(events.slice(0,cutoff+1)),[events[cutoff]],previous);
 return {schemaVersion:1,kind:'private-itch-partition-replay',datasetId:session.manifest.datasetId,
  manifestSha256:session.manifestSha256,partition:i+1,sourceFrame:ordinals[cutoff],book};
}

export async function reconcilePrivateItchPartitions(root,id,referenceBytes,{cli=defaultMarketCoreBinary()}={}){
 const session=await readSession(root,id);
 const reference=JSON.parse(referenceBytes);
 const {schemaVersion,kind,sourceSha256,sourceAxis:axis,depthLevels,snapshots}=reference??{};
 if(!reference||Object.keys(reference).length!==6||schemaVersion!==1||kind!=='private-itch-partition-reference'||
    sourceSha256!==session.manifest.source.sha256||axis!==sourceAxis(session)||
    !Number.isInteger(depthLevels)||depthLevels<1||depthLevels>20||
    !Array.isArray(snapshots)||!snapshots.length||snapshots.length>32){
  throw new Error('Reference must bind to the capture hash and contain 1 to 32 source checkpoints');
 }
 let previousFrame=0;
 const expected=snapshots.map(row=>{
  const book=parseMboReferenceBook(row,'sourceCutoff',depthLevels,true);
  const frame=frameAt(session,row.sourceCutoff);
  if(frame<=previousFrame)throw new Error('Reference source cutoffs must increase');
  previousFrame=frame;
  return {...book,sourceCutoff:row.sourceCutoff};
 });
 const audit=await auditSession(session,cli);
 const checkpoints=[];
 for(const row of expected){
  const observed=await replaySource(session,row.sourceCutoff,cli);
  const differences=compareMboReferenceBook(session,observed.book,row,depthLevels,true);
  checkpoints.push({sourceCutoff:row.sourceCutoff,throughSequence:observed.book.sequence,sourceFrame:observed.sourceFrame,
   matched:differences.length===0,differences});
 }
 const evidence={schemaVersion:1,kind:'private-itch-partition-reconciliation',datasetId:id,sourceSha256,
  referenceSha256:digest(referenceBytes),sourceAxis:axis,depthLevels,audit,checkpoints,
  matched:checkpoints.every(checkpoint=>checkpoint.matched),scope:'operator-supplied-checkpoints'};
 return {...evidence,evidenceSha256:digest(JSON.stringify(evidence))};
}

export async function verifyPrivateItchPartitionSource(root,id,filename){
 const session=await readSession(root,id);
 const file=await openCapture(filename);
 try{
  const before=await file.stat({bigint:true});
  if(!before.isFile()||before.size===0n)throw new Error('Expected a nonempty regular ITCH capture file');
  const hash=createHash('sha256');
  let bytes=0n;
  for await(const chunk of file.createReadStream({autoClose:false})){
   bytes+=BigInt(chunk.length);
   hash.update(chunk);
  }
  assertStableCapture(before,await file.stat({bigint:true}),bytes);
  const observedSha256=hash.digest('hex');
  const source=session.manifest.source;
  return {schemaVersion:1,kind:'private-itch-partition-source-verification',datasetId:id,
   manifestSha256:session.manifestSha256,sourceSha256:source.sha256,observedSha256,
   bytes:String(bytes),matched:observedSha256===source.sha256&&String(bytes)===source.bytes};
 }finally{await file.close();}
}

const archiveWorker=fileURLToPath(new URL('../../../apps/ml/private_mbo_archive.py',import.meta.url));

export async function archivePrivateItchPartitions(root,id,{sourceCutoff,python=process.env.PRIVATE_MBO_PYTHON||'python3'}={}){
 const session=await readSession(root,id);
 const {manifest}=session;
 const querying=sourceCutoff!==undefined;
 const frame=querying?frameAt(session,sourceCutoff):null;
 const partitions=querying?manifest.partitions.findLastIndex(part=>part.firstFrame<=frame)+1:manifest.partitions.length;
 async function* input(){
  yield JSON.stringify({root:session.directory,command:querying?'query':'archive',datasetId:id,
   manifestSha256:session.manifestSha256,partitions,sourceCutoff,transport:manifest.source.transport})+'\n';
  for(let i=0;i<partitions;i++){
   const {events,ordinals}=await readPartition(session,i);
   yield JSON.stringify({events,ordinals,sha256:manifest.partitions[i].sha256})+'\n';
  }
 }
 let child;
 const output=new Promise((resolve,reject)=>{
  child=execFile(python,[archiveWorker,'--partition-stream'],{timeout:15*60*1000,maxBuffer:65536,windowsHide:true},(error,stdout)=>{
   if(error){reject(new Error('Private partition Parquet operation failed'));return;}
   try{resolve(JSON.parse(stdout));}
   catch{reject(new Error('Invalid partition archive response'));}
  });
 });
 const feed=pipeline(Readable.from(input()),child.stdin).catch(error=>{
  child.kill();
  if(error.code==='EPIPE'||error.code==='ERR_STREAM_PREMATURE_CLOSE')return;
  throw error;
 });
 const [,report]=await Promise.all([feed,output]);
 if(report.manifestSha256!==session.manifestSha256||report.verifiedPartitions!==partitions){
  throw new Error('Partition archive response does not match the requested range');
 }
 return {...report,sourceAxis:sourceAxis(session),coverageScope:'verified-partitions-in-supplied-capture'};
}

export async function runPrivateItchExecutionSensitivity(root,id,configuration,{cli=defaultMarketCoreBinary()}={}){
 const session=await readSession(root,id);
 const {fromSource,throughSource,order,cases}=configuration??{};
 if(!configuration||Object.keys(configuration).length!==4||
    !Array.isArray(cases)||cases.length<2||cases.length>12){
  throw new Error('Specify an order, source window and 2 to 12 execution cases');
 }
 const base=normalizeMboOrder(order);
 const names=new Set();
 const assumptions=cases.map(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row)||
     Object.keys(row).some(key=>!['name','latencyNs','feeBps','slippageTicks'].includes(key))||
     typeof row.name!=='string'||!row.name.trim()||row.name.length>80||names.has(row.name)||
     typeof row.latencyNs!=='string'||!/^(0|[1-9][0-9]{0,18})$/.test(row.latencyNs)){
   throw new Error('Each execution case requires a unique name and exact nonnegative latency');
  }
  names.add(row.name);
  return {name:row.name,latencyNs:row.latencyNs,order:normalizeMboOrder({...base,
   feeBps:row.feeBps??base.feeBps,slippageTicks:row.slippageTicks??base.slippageTicks})};
 });
 const from=frameAt(session,fromSource),through=frameAt(session,throughSource);
 if(through<from)throw new Error('Execution source window is reversed');
 const entries=session.manifest.partitions;
 const start=entries.findLastIndex(part=>part.firstFrame<=from);
 const end=entries.findLastIndex(part=>part.firstFrame<=through);
 if(end-start>=32)throw new Error('Narrow the execution window to at most 32 partitions');
 const first=await readPartition(session,start);
 const decisionIndex=first.ordinals.lastIndexOf(from);
 if(decisionIndex<0)throw new Error('Choose an observed book frame for the order decision');
 const decision=first.events[decisionIndex];
 const arrivals=assumptions.map(row=>BigInt(decision.eventTimeNs)+BigInt(row.latencyNs));
 const results=Array(cases.length).fill(null);
 let unfilled=results.length;
 for(let i=start;i<=end&&unfilled;i++){
  const {events,ordinals}=i===start?first:await readPartition(session,i);
  const cutoffs=new Map();
  for(let eventIndex=i===start?decisionIndex:0;eventIndex<events.length;eventIndex++){
   if(ordinals[eventIndex]>through)break;
   if(ordinals[eventIndex]===ordinals[eventIndex+1])continue;
   const eventTime=BigInt(events[eventIndex].eventTimeNs);
   for(const [caseIndex,arrival] of arrivals.entries()){
    if(results[caseIndex]!==null||arrival>eventTime)continue;
    results[caseIndex]={sequence:events[eventIndex].sequence,sourceFrame:ordinals[eventIndex]};
    unfilled--;
    if(!cutoffs.has(eventIndex))cutoffs.set(eventIndex,[]);
    cutoffs.get(eventIndex).push(caseIndex);
   }
   if(!unfilled)break;
  }
  if(cutoffs.size){
   const prior=i===0?null:(await readPartition(session,i-1)).checkpoint;
   for(const [index,caseIndices] of cutoffs){
    const [book]=await reconstructMbo(cli,encodeMboEvents(events.slice(0,index+1)),[events[index]],prior);
    for(const caseIndex of caseIndices){
     results[caseIndex].status='evaluated';
     results[caseIndex].book=topOfBookMetrics(book);
     results[caseIndex].simulation=simulateMboSweep(book,assumptions[caseIndex].order);
    }
   }
  }
 }
 const evidence={schemaVersion:1,kind:'private-itch-execution-sensitivity',datasetId:id,manifestSha256:session.manifestSha256,
  sourceAxis:sourceAxis(session),fromSource,throughSource,decisionSequence:decision.sequence,
  decisionTimeNs:decision.eventTimeNs,scope:'independent-hypothetical-displayed-depth-sweeps',
  cases:assumptions.map((row,i)=>({...row,arrivalTimeNs:String(arrivals[i]),
   result:results[i]??{status:'arrival-outside-observed-window'}}))};
 return {...evidence,evidenceSha256:digest(JSON.stringify(evidence))};
}

export async function samplePrivateItchLiquidity(root,id,configuration,{cli=defaultMarketCoreBinary()}={}){
 const {depthLevels,sourceCutoffs}=configuration??{};
 if(!configuration||Object.keys(configuration).length!==2||!Number.isInteger(depthLevels)||
    depthLevels<1||depthLevels>20||!Array.isArray(sourceCutoffs)||!sourceCutoffs.length||sourceCutoffs.length>32){
  throw new Error('Specify 1 to 32 source cutoffs and 1 to 20 depth levels');
 }
 const session=await readSession(root,id);
 const partitions=session.manifest.partitions;
 let previous=0;
 const selection=sourceCutoffs.map(sourceCutoff=>{
  const frame=frameAt(session,sourceCutoff);
  if(frame<=previous)throw new Error('Liquidity source cutoffs must increase');
  previous=frame;
  return {sourceCutoff,frame,partition:partitions.findLastIndex(part=>part.firstFrame<=frame)};
 });
 const rows=[];
 let partition=-1,record=null,cachedIndex=-1,cachedBook=null;
 for(const {sourceCutoff,frame,partition:index} of selection){
  if(index!==partition){
   partition=index;
   record=await readPartition(session,index);
   cachedIndex=-1;
  }
  const {events,ordinals}=record;
  const position=ordinals.findLastIndex(ordinal=>ordinal<=frame);
  if(position!==cachedIndex){
   cachedBook=(await replayAt(session,index,events,ordinals,position,cli)).book;
   cachedIndex=position;
  }
  const {sequence,eventTimeNs}=cachedBook;
  const levels=side=>side.slice(0,depthLevels).map(({priceTicks,quantity})=>({priceTicks,quantity}));
  rows.push({sourceCutoff,sourceFrame:ordinals[position],sequence,eventTimeNs,
   ...topOfBookMetrics(cachedBook,depthLevels),bids:levels(cachedBook.bids),asks:levels(cachedBook.asks)});
 }
 const evidence={schemaVersion:1,kind:'private-itch-liquidity-samples',datasetId:id,
  manifestSha256:session.manifestSha256,instrument:session.manifest.instrument,
  transportContinuity:session.manifest.source.transportContinuity,sourceAxis:sourceAxis(session),depthLevels,rows};
 return {...evidence,evidenceSha256:digest(JSON.stringify(evidence))};
}
