import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile,stat} from 'node:fs/promises';
import {dirname} from 'node:path';

const MAX_BYTES=4*1024*1024;
const fault=(message,status=400)=>Object.assign(new Error(message),{status});
export const SAVED_QUANT_MODES=new Set(['strategy','stress']);

export function createQuantRunStore(filename,{now=()=>new Date()}={}){
 let queue=Promise.resolve();
 async function read(){
  try{
   if((await stat(filename)).size>MAX_BYTES)throw fault('Saved research journal exceeds its storage limit',503);
   const doc=JSON.parse(await readFile(filename,'utf8'));
   if(doc.schemaVersion!==1||!Array.isArray(doc.runs)||doc.runs.length>100)throw fault('Invalid research journal schema',503);
   return doc.runs;
  }catch(error){
   if(error.code==='ENOENT')return [];
   throw error.status?error:fault('Unable to read the local research journal',503);
  }
 }
 async function append(label,report){
  if(typeof label!=='string'||!label.trim()||label.length>100||!SAVED_QUANT_MODES.has(report?.study)||
     report.status!=='available')throw fault('Save an available strategy or stress result with a name of up to 100 characters');
  const run={id:randomUUID(),name:label.trim(),mode:report.study,savedAt:now().toISOString(),report};
  const task=queue.then(async()=>{
   const runs=await read();
   const payload=JSON.stringify({schemaVersion:1,runs:[run,...runs]});
   if(runs.length>=100||Buffer.byteLength(payload)>MAX_BYTES)throw fault('The local journal has reached its storage limit',422);
   const tmp=filename+'.'+run.id+'.tmp';
   await mkdir(dirname(filename),{recursive:true,mode:0o700});
   try{await writeFile(tmp,payload,{flag:'wx',mode:0o600});await rename(tmp,filename);}
   finally{await rm(tmp,{force:true});}
   return {id:run.id,name:run.name,savedAt:run.savedAt};
  });
  queue=task.catch(()=>{});return await task;
 }
 return {
  append,
  async list(mode){
   if(!SAVED_QUANT_MODES.has(mode))throw fault('Choose strategy or stress');
   await queue;
   return (await read()).filter(run=>run.mode===mode).map(run=>({
    id:run.id,name:run.name,savedAt:run.savedAt,mode:run.mode,version:run.report.methodVersion,
    source:run.report.coverage?.provider??run.report.scenario,inputs:run.report.inputs,
    result:mode==='strategy'?run.report.net?.totalReturn:run.report.portfolioReturn,hash:run.report.inputSha256
   }));
  },
  async get(id){
   if(!/^[a-f0-9-]{36}$/.test(id??''))throw fault('Unknown research run',404);
   await queue;
   const run=(await read()).find(row=>row.id===id);
   if(!run)throw fault('Unknown research run',404);
   return run;
  }
 };
}
