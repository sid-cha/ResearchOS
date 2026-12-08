import {investigationId} from './investigation-postgres.mjs';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {boundedRead,privateRoot} from './private-mbo-store.mjs';

const limit=4096;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const identifier=/^[a-z0-9][a-z0-9-]{0,63}$/;
const digest=/^[a-f0-9]{64}$/;
const studyId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const actionValid=record=>{
 const {operation,runId,studyOwnerId,investigationOwnerId}=record;
 if(['investigations','investigation-evidence','research-records','research-runs','research-operations'].includes(operation)){
  return studyOwnerId===undefined&&typeof investigationOwnerId==='string'&&identifier.test(investigationOwnerId)&&
   (runId===null||typeof runId==='string'&&(operation==='research-runs'?digest:investigationId).test(runId));
 }
 if(investigationOwnerId!==undefined)return false;
 if(operation==='saved-studies'){
  return typeof studyOwnerId==='string'&&identifier.test(studyOwnerId)&&
   (runId===null||typeof runId==='string'&&studyId.test(runId));
 }
 return studyOwnerId===undefined&&(operation==='catalog'?runId===null:
  operation==='run-summary'&&typeof runId==='string'&&digest.test(runId));
};

async function auditPath(filename) {
 if(typeof filename!=='string'||!isAbsolute(filename))throw new Error('An absolute private audit path is required');
 return join(await privateRoot(dirname(filename)),basename(filename));
}

async function inspect(filename,{allowMissing=false}={}) {
 let bytes;
 try {bytes=await boundedRead(filename);}
 catch(error){if(allowMissing&&error.code==='ENOENT')return {entries:0,head:null};throw error;}
 if(!bytes.length)return {entries:0,head:null};
 const text=bytes.toString('utf8');
 if(!text.endsWith('\n'))throw new Error('Private audit contains a partial record');
 const rows=text.slice(0,-1).split('\n');
 if(rows.length>limit)throw new Error('Private audit exceeds its record limit');
 let head=null;
 for(const [index,line] of rows.entries()) {
  const {recordSha256,...core}=JSON.parse(line);
  if(core.schemaVersion!==1||core.sequence!==index+1||core.previousSha256!==head||
     typeof core.workspaceId!=='string'||!identifier.test(core.workspaceId)||
     typeof core.at!=='string'||!Number.isFinite(Date.parse(core.at))||!actionValid(core)||
     recordSha256!==hash(core))throw new Error('Private audit integrity check failed');
  head=recordSha256;
 }
 return {entries:rows.length,head};
}

export async function verifyPrivateWorkspaceAudit(filename) {
 return {schemaVersion:1,kind:'private-workspace-audit-verification',...await inspect(await auditPath(filename))};
}

export function createPrivateWorkspaceAudit(filename,{now=()=>new Date()}={}) {
 let queue=Promise.resolve();
 return entry=>{
  const task=queue.then(async()=>{
   const target=await auditPath(filename);
   const {entries,head}=await inspect(target,{allowMissing:true});
   if(entries>=limit)throw new Error('Private audit has reached capacity');
   if(typeof entry.workspaceId!=='string'||!identifier.test(entry.workspaceId)||!actionValid(entry)) {
    throw new Error('Invalid private audit entry');
   }
   const core={schemaVersion:1,sequence:entries+1,previousSha256:head,workspaceId:entry.workspaceId,
    operation:entry.operation,runId:entry.runId,at:now().toISOString(),
    ...(entry.studyOwnerId===undefined?{}:{studyOwnerId:entry.studyOwnerId}),
    ...(entry.investigationOwnerId===undefined?{}:{investigationOwnerId:entry.investigationOwnerId})};
   const file=await open(target,constants.O_WRONLY|constants.O_APPEND|constants.O_CREAT|
    (constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0),0o600);
   try {
    const info=await file.stat();
    if(!info.isFile()||(process.platform!=='win32'&&(info.mode&0o077)!==0))throw new Error('Private audit file must be operator-only');
    await file.writeFile(JSON.stringify({...core,recordSha256:hash(core)})+'\n');
    await file.sync();
   }finally{await file.close();}
  });
  queue=task.catch(()=>{});
  return task;
 };
}
