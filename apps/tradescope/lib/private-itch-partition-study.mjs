import {createHash} from 'node:crypto';
import {basename,dirname,join,resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {boundedRead,privateRoot} from './private-mbo-store.mjs';
import {
 archivePrivateItchPartitions,attestPrivateItchPartitionIdentity,describePrivateItchPartitions,reconcilePrivateItchPartitions,
 runPrivateItchExecutionSensitivity,verifyPrivateItchPartitionSource
} from './private-itch-partitions.mjs';

const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const pathString=value=>typeof value==='string'&&Boolean(value.trim());

function summarize(sessions,period){
 const selected=sessions.filter(row=>row.period===period);
 const differences=selected.filter(row=>row.deltaCostTicks!==null).map(row=>BigInt(row.deltaCostTicks));
 return {sessions:selected.length,verifiedSessions:selected.filter(row=>row.status==='verified').length,
  comparablePairs:differences.length,totalDeltaCostTicks:differences.length===selected.length?
   String(differences.reduce((sum,value)=>sum+value,0n)):null};
}

export async function runPrivateItchPartitionStudy(root,planFilename){
 const absolute=resolve(planFilename);
 const directory=await privateRoot(dirname(absolute));
 const plan=JSON.parse(await boundedRead(join(directory,basename(absolute)),64*1024));
 const hasRegistry=plan&&Object.hasOwn(plan,'identityRegistry');
 if(!exact(plan,['schemaVersion','hypothesis','holdoutFrom','order','cases','sessions',...(hasRegistry?['identityRegistry']:[])])||
    (hasRegistry&&!pathString(plan.identityRegistry))||
    plan.schemaVersion!==1||typeof plan.hypothesis!=='string'||!plan.hypothesis.trim()||plan.hypothesis.length>500||
    !Array.isArray(plan.cases)||plan.cases.length!==2||!Array.isArray(plan.sessions)||plan.sessions.length<3||plan.sessions.length>5){
  throw new Error('Specify a version 1 study, hypothesis, fixed order, two execution cases and three to five sessions');
 }
 let registry;
 if(hasRegistry){
  const filename=resolve(directory,plan.identityRegistry);
  registry=JSON.parse(await boundedRead(join(await privateRoot(dirname(filename)),basename(filename))));
 }
 const ids=new Set(),captures=new Set();
 const sessions=[];
 let first=null,previousEnd=-Infinity;
 const holdoutIndex=plan.sessions.findIndex(row=>row?.datasetId===plan.holdoutFrom);
 if(holdoutIndex<1)throw new Error('Choose a holdout start after at least one training session');
 for(const row of plan.sessions){
  if(!exact(row,['datasetId','capture','reference','fromSource','throughSource'])||
     ![row.datasetId,row.capture,row.reference,row.fromSource,row.throughSource].every(pathString)||ids.has(row.datasetId)){
   throw new Error('Each study session requires a unique dataset, capture, reference and source window');
  }
  ids.add(row.datasetId);
  const manifest=await describePrivateItchPartitions(root,row.datasetId);
  if(captures.has(manifest.sourceSha256))throw new Error('Study sessions must use distinct original captures');
  captures.add(manifest.sourceSha256);
  if(first&&!isDeepStrictEqual(manifest.instrument,first.instrument)){
   throw new Error('Study sessions must use a single instrument and venue');
  }
  const start=Date.parse(manifest.session.startsAt),end=Date.parse(manifest.session.endsAt);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||start<previousEnd){
   throw new Error('Study sessions must be chronological and non-overlapping');
  }
  previousEnd=end;
  first??=manifest;
  const identity=registry?await attestPrivateItchPartitionIdentity(root,row.datasetId,registry):null;
  sessions.push({row,manifest,identity,period:sessions.length<holdoutIndex?'training':'holdout'});
 }

 const results=[];
 for(const {row,manifest,identity,period} of sessions){
  const result={manifest,period,...(identity?{identity}:{}),status:'capture-unverified',source:null,reconciliation:null,archive:null,sensitivity:null,
   deltaCostTicks:null};
  results.push(result);
  try{
   result.source=await verifyPrivateItchPartitionSource(root,row.datasetId,resolve(directory,row.capture));
   if(!result.source.matched){result.status='source-mismatch';continue;}
   if(!manifest.completeMessageDay){result.status='incomplete-message-day';continue;}
   result.status='reference-unavailable';
   const reference=resolve(directory,row.reference);
   const bytes=await boundedRead(join(await privateRoot(dirname(reference)),basename(reference)));
   result.reconciliation=await reconcilePrivateItchPartitions(root,row.datasetId,bytes);
   if(!result.reconciliation.matched){result.status='checkpoint-mismatch';continue;}
   result.status='archive-unavailable';
   result.archive=await archivePrivateItchPartitions(root,row.datasetId,{sourceCutoff:manifest.sourceThrough});
   result.status='scenario-unavailable';
   result.sensitivity=await runPrivateItchExecutionSensitivity(root,row.datasetId,{
    fromSource:row.fromSource,throughSource:row.throughSource,order:plan.order,cases:plan.cases
   });
   result.status='verified';
   const [baseline,variant]=result.sensitivity.cases.map(item=>item.result.simulation);
   if(!baseline||!variant||baseline.filledQuantity!==plan.order.quantity||variant.filledQuantity!==plan.order.quantity)continue;
   const direction=plan.order.side==='buy'?1n:-1n;
   result.deltaCostTicks=String(direction*(BigInt(variant.totalNotionalTicks)-BigInt(baseline.totalNotionalTicks))+
    BigInt(variant.feeTicks)-BigInt(baseline.feeTicks));
  }catch{
   continue;
  }
 }

 const evidence={schemaVersion:1,kind:'private-itch-partition-study',instrument:first.instrument,
  hypothesis:plan.hypothesis,holdoutFrom:plan.holdoutFrom,order:plan.order,cases:plan.cases,
  scope:'descriptive-paired-execution-study',sessions:results,
  status:results.every(row=>row.status==='verified')?'supplied-evidence-matched':'incomplete',
  training:summarize(results,'training'),holdout:summarize(results,'holdout')};
 return {...evidence,evidenceSha256:fingerprint(evidence)};
}

export async function reviewPrivateItchPartitionStudy(root,planFilename,evidenceFilename){
 const absolute=resolve(evidenceFilename);
 const directory=await privateRoot(dirname(absolute));
 const {evidenceSha256,...expected}=JSON.parse(await boundedRead(join(directory,basename(absolute)),8*1024*1024));
 if(expected.kind!=='private-itch-partition-study'||expected.schemaVersion!==1||
    evidenceSha256!==fingerprint(expected)){
  throw new Error('Invalid partition study evidence fingerprint');
 }
 const replayed=await runPrivateItchPartitionStudy(root,planFilename);
 const matched=replayed.evidenceSha256===evidenceSha256;
 const controls=[];
 if(matched&&replayed.status==='supplied-evidence-matched'){
  for(const row of replayed.sessions){
   const {fromSource,throughSource}=row.sensitivity;
   const fixed={order:replayed.order,fromSource,throughSource};
   const rerun=await runPrivateItchExecutionSensitivity(root,row.manifest.id,{
    ...fixed,cases:[
     {name:'zero-fee',latencyNs:'0',feeBps:0},
     {name:'one-bp',latencyNs:'0',feeBps:1},
     {name:'after-cutoff',latencyNs:'86400000000000',feeBps:0}
    ]
   });
   const [zero,fee,late]=rerun.cases.map(item=>item.result);
   const fillParity=zero.status==='evaluated'&&fee.status==='evaluated'&&zero.sequence===fee.sequence&&
    isDeepStrictEqual(zero.simulation.fills,fee.simulation.fills);
   const feeMonotonicity=fillParity&&fee.simulation.feeTicks>=zero.simulation.feeTicks;
   controls.push({datasetId:row.manifest.id,period:row.period,evidenceSha256:rerun.evidenceSha256,
    fillParity,feeMonotonicity,postCutoffAbstention:late.status==='arrival-outside-observed-window'});
  }
 }
 const status=!matched?'evidence-mismatch':replayed.status!=='supplied-evidence-matched'?'incomplete':
  controls.every(row=>row.fillParity&&row.feeMonotonicity&&row.postCutoffAbstention)?'controls-passed':'controls-failed';
 const evidence={schemaVersion:1,kind:'private-itch-partition-study-review',status,studySha256:evidenceSha256,
  replayedStudySha256:replayed.evidenceSha256,controls,scope:'deterministic-reproduction-and-execution-controls'};
 return {...evidence,evidenceSha256:fingerprint(evidence)};
}
