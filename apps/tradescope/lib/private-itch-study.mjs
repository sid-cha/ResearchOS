import {createHash} from 'node:crypto';

const idPattern=/^[a-z0-9][a-z0-9-]{0,63}$/;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

export function parsePrivateItchStudy(plan){
 if(!exact(plan,['schemaVersion','sessions','holdoutFrom'])||plan.schemaVersion!==1||
    !Array.isArray(plan.sessions)||plan.sessions.length<3||plan.sessions.length>5){
  throw new Error('Specify a version 1 study with three to five sessions');
 }
 const ids=new Set();
 for(const input of plan.sessions){
  if(!exact(input,['datasetId','capture','metadata','reference'])||
     typeof input.datasetId!=='string'||!idPattern.test(input.datasetId)||ids.has(input.datasetId)||
     [input.capture,input.metadata,input.reference].some(path=>typeof path!=='string'||!path.trim())){
   throw new Error('Each session requires a unique dataset ID, capture, metadata and reference');
  }
  ids.add(input.datasetId);
 }
 const holdoutIndex=plan.sessions.findIndex(session=>session.datasetId===plan.holdoutFrom);
 if(holdoutIndex<1)throw new Error('Choose a holdout start after at least one training session');
 return {inputs:plan.sessions,holdoutIndex};
}

export async function validatePrivateItchStudy(plan,{load,validate}){
 const {inputs,holdoutIndex}=parsePrivateItchStudy(plan);
 const sessions=[];
 let instrument;
 let previousEnd=-Infinity;
 for(const input of inputs){
  const stored=await load(input.datasetId);
  const {manifest}=stored;
  const {id,venue,currency,tickSize}=manifest.instrument;
  const identity={id,venue,currency,tickSize};
  const {startsAt,endsAt}=manifest.session;
  const start=Date.parse(startsAt),end=Date.parse(endsAt);
  if(instrument&&Object.keys(identity).some(key=>identity[key]!==instrument[key])){
   throw new Error('All study sessions must use the same instrument and venue');
  }
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||start<previousEnd){
   throw new Error('Study sessions must be chronological and non-overlapping');
  }
  instrument=identity;
  previousEnd=end;
  const period=sessions.length<holdoutIndex?'training':'holdout';
  sessions.push({input,stored,startsAt,endsAt,period});
 }

 const reports=[];
 for(const {input,stored,startsAt,endsAt,period} of sessions){
  let report;
  try{
   report=await validate(input,stored);
  }catch{
   reports.push({datasetId:input.datasetId,datasetSha256:stored.manifest.datasetSha256,startsAt,endsAt,period,
    status:'validation-unavailable',validation:null});
   continue;
  }
  reports.push({datasetId:input.datasetId,datasetSha256:stored.manifest.datasetSha256,startsAt,endsAt,period,
   status:report.status,validation:report});
 }
 const matchedSessions=reports.filter(row=>row.status==='supplied-evidence-matched').length;
 const evidence={schemaVersion:1,kind:'private-itch-study',instrument,sessions:reports,matchedSessions,
  status:matchedSessions===reports.length?'supplied-evidence-matched':'incomplete',
  scope:'supplied-captures-and-checkpoints'};
 return {...evidence,evidenceSha256:createHash('sha256').update(JSON.stringify(evidence)).digest('hex')};
}
