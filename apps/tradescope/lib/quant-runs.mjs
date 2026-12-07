import {createHash,randomUUID} from 'node:crypto';
import {mkdir,rename,rm,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {boundedRead} from './private-mbo-store.mjs';

const MAX_BYTES=4*1024*1024;
const fault=(message,status=400)=>Object.assign(new Error(message),{status});
export const SAVED_QUANT_MODES=new Set(['strategy','stress']);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function validateTransferRuns(runs) {
 if(!Array.isArray(runs)||runs.length>100)throw fault('Invalid saved-study transfer records');
 const ids=new Set();
 for(const run of runs){
  if(!run||!uuid.test(run.id??'')||ids.has(run.id)||typeof run.name!=='string'||!run.name.trim()||run.name.length>100||
     !SAVED_QUANT_MODES.has(run.mode)||run.report?.study!==run.mode||run.report?.status!=='available'||
     typeof run.savedAt!=='string'||!Number.isFinite(Date.parse(run.savedAt))||
     new Date(run.savedAt).toISOString()!==run.savedAt||!/^[a-f0-9]{64}$/.test(run.report.inputSha256??'')){
   throw fault('Invalid saved-study record, duplicate ID, or missing input fingerprint');
  }
  ids.add(run.id);
 }
}

export function createQuantRunStore(filename,{requireExisting=false,...options}={}){
 let queue=Promise.resolve();
 async function read(){
  try{
   const doc=JSON.parse((await boundedRead(filename,MAX_BYTES)).toString('utf8'));
   if(doc.schemaVersion!==1||!Array.isArray(doc.runs)||doc.runs.length>100)throw fault('Invalid research journal schema',503);
   return doc.runs;
  }catch(error){
   if(error.code==='ENOENT'&&!requireExisting)return [];
   throw error.status?error:fault('Unable to read the local research journal',503);
  }
 }
 function write(action){
  const task=queue.then(action);
  queue=task.catch(()=>{});
  return task;
 }
 async function publish(runs){
  const payload=encodeQuantRunJournal(runs);
  const tmp=filename+'.'+randomUUID()+'.tmp';
  await mkdir(dirname(filename),{recursive:true,mode:0o700});
  try{await writeFile(tmp,payload,{flag:'wx',mode:0o600});await rename(tmp,filename);}
  finally{await rm(tmp,{force:true});}
 }
 return createQuantRunRepository({
  async read(){await queue;return read();},
  update(action){return write(async()=>action(await read(),publish));}
 },options);
}

export function encodeQuantRunJournal(runs){
 const payload=JSON.stringify({schemaVersion:1,runs});
 if(runs.length>100||Buffer.byteLength(payload)>MAX_BYTES)throw fault('The local journal has reached its storage limit',422);
 return payload;
}

export function createQuantRunRepository({read,update},{now=()=>new Date()}={}){
 async function append(label,report){
  if(typeof label!=='string'||!label.trim()||label.length>100||!SAVED_QUANT_MODES.has(report?.study)||
     report.status!=='available')throw fault('Save an available strategy or stress result with a name of up to 100 characters');
  const run={id:randomUUID(),name:label.trim(),mode:report.study,savedAt:now().toISOString(),report};
  return update(async(runs,publish)=>{
   await publish([run,...runs]);
   return {id:run.id,name:run.name,savedAt:run.savedAt};
  });
 }
 return {
  append,
  async exportSnapshot(){
   const runs=await read();
   validateTransferRuns(runs);
   const snapshot={schemaVersion:1,kind:'researchos-quant-study-transfer',runs};
   return {...snapshot,snapshotSha256:digest(snapshot)};
  },
  async importSnapshot(snapshot){
   if(!snapshot||snapshot.schemaVersion!==1||snapshot.kind!=='researchos-quant-study-transfer'){
    throw fault('Invalid saved-study transfer format');
   }
   const {snapshotSha256,...payload}=snapshot;
   if(Object.keys(payload).length!==3||snapshotSha256!==digest(payload))throw fault('Saved-study transfer checksum mismatch');
   validateTransferRuns(payload.runs);
   const incoming=structuredClone(payload.runs);
   return update(async(current,publish)=>{
    validateTransferRuns(current);
    const known=new Map(current.map(run=>[run.id,run]));
    const added=[];
    for(const run of incoming){
     const existing=known.get(run.id);
     if(existing&&!isDeepStrictEqual(existing,run))throw fault('Saved study differs for existing ID '+run.id,409);
     if(!existing)added.push(run);
    }
    if(added.length){
     const merged=current.length?[...current,...added].sort((a,b)=>b.savedAt.localeCompare(a.savedAt)):added;
     await publish(merged);
    }
    return {imported:added.length,alreadyPresent:incoming.length-added.length};
   });
  },
  async list(mode){
   if(!SAVED_QUANT_MODES.has(mode))throw fault('Choose strategy or stress');
   return (await read()).filter(run=>run.mode===mode).map(run=>({
    id:run.id,name:run.name,savedAt:run.savedAt,mode:run.mode,version:run.report.methodVersion,
    source:run.report.coverage?.provider??run.report.scenario,inputs:run.report.inputs,
    result:mode==='strategy'?run.report.net?.totalReturn:run.report.portfolioReturn,hash:run.report.inputSha256
   }));
  },
  async get(id){
   if(!/^[a-f0-9-]{36}$/.test(id??''))throw fault('Unknown research run',404);
   const run=(await read()).find(row=>row.id===id);
   if(!run)throw fault('Unknown research run',404);
   return run;
  }
 };
}
