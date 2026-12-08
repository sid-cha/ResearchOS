import {createResearchApi} from '../lib/research-api.mjs';
import {createSharedResearchStore} from '../lib/shared-research.mjs';
import {RESEARCH_SYMBOLS} from '../lib/research-catalog.mjs';
import {prepareResearchJobsSchema,createResearchJobQueue,runResearchJob} from '../lib/research-jobs.mjs';
import {createInvestigationEvidenceStore} from '../lib/investigation-evidence.mjs';
import {randomUUID} from 'node:crypto';
import {link,open,rm} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import pg from 'pg';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {investigationSnapshot,prepareInvestigationSchema,createPostgresInvestigationStore} from '../lib/investigation-postgres.mjs';

async function privateFile(filename){
 const absolute=resolve(filename);
 return join(await privateRoot(dirname(absolute)),basename(absolute));
}

async function readJson(filename,overhead=0){
 return JSON.parse(await boundedRead(await privateFile(filename),16*1024*1024+overhead));
}

async function restore(filename,snapshot){
 const target=await privateFile(filename);
 const temp=target+'.'+randomUUID()+'.tmp';
 const file=await open(temp,'wx',0o600);
 try{
  try{await file.writeFile(JSON.stringify({schema:1,cases:snapshot.cases}));await file.sync();}
  finally{await file.close();}
  if(investigationSnapshot(await readJson(temp)).snapshotSha256!==snapshot.snapshotSha256)throw new Error('Restored checksum differs');
  await link(temp,target);
 }finally{await rm(temp,{force:true});}
}

async function run([command,...args]){
 if(command==='export-local'&&args.length===1)return investigationSnapshot(await readJson(args[0]));
 const arity={stage:3,verify:3,'export-stage':2,restore:4,history:3,revision:4,compare:5,authority:2,activate:3,pause:3,'backfill-evidence':2,'search-evidence':3,'enqueue-backfill':3,'run-job':2,'list-jobs':2,'cancel-job':3,'schedule-screen':4,'pause-screen':3,'tick-jobs':2};
 if(!Object.hasOwn(arity,command)||args.length!==arity[command]){
  throw new Error('Usage: investigation-transfer.mjs export-local FILE | {stage,verify} WORKSPACE OWNER FILE | export-stage WORKSPACE OWNER | restore WORKSPACE OWNER NEW_FILE SHA256 | history WORKSPACE OWNER CASE | revision WORKSPACE OWNER CASE REV | compare WORKSPACE OWNER CASE FROM TO | authority WORKSPACE OWNER | {activate,pause} WORKSPACE OWNER SHA256 | backfill-evidence WORKSPACE OWNER | search-evidence WORKSPACE OWNER AS_OF | enqueue-backfill WORKSPACE OWNER KEY | {run-job,list-jobs} WORKSPACE OWNER | cancel-job WORKSPACE OWNER ID | schedule-screen WORKSPACE OWNER SCREEN MINUTES | pause-screen WORKSPACE OWNER ID | tick-jobs WORKSPACE OWNER');
 }
 const connectionString=process.env.RESEARCHOS_INVESTIGATION_STAGING_DATABASE_URL;
 if(!connectionString)throw new Error('Configure the private investigation staging database URL');
 const [workspaceId,ownerId,value,...extra]=args;
 const pool=new pg.Pool({connectionString,connectionTimeoutMillis:5000,statement_timeout:10000});
 try{
  const store=createPostgresInvestigationStore(pool,{workspaceId,ownerId});
  if(['enqueue-backfill','run-job','list-jobs','cancel-job','schedule-screen','pause-screen','tick-jobs'].includes(command)){
   const jobs=createResearchJobQueue(pool,{workspaceId,ownerId});
   if(command==='enqueue-backfill'){
    await prepareResearchJobsSchema(pool);
    return await jobs.enqueueEvidenceBackfill(value);
   }
   if(command==='list-jobs')return await jobs.list();
   if(command==='cancel-job')return await jobs.cancel(value);
   if(command==='pause-screen')return await jobs.pauseSchedule(value);
   const scope={workspaceId,ownerId};
   const {research}=createSharedResearchStore(pool,scope);
   if(command==='schedule-screen'){
    await prepareResearchJobsSchema(pool);
    const screen=await research.getScreen(value);
    const symbols=screen.symbols??RESEARCH_SYMBOLS;
    if(!symbols.length||symbols.some(symbol=>!RESEARCH_SYMBOLS.includes(symbol)))throw new Error('Use supported pilot symbols');
    return await jobs.scheduleScreen({screen,symbols},Number(extra[0]));
   }
   if(command==='tick-jobs')await jobs.dispatchDueScreen();
   const api=createResearchApi({filename:'/unused/research.json',store:research});
   return await runResearchJob(jobs,{archive:createInvestigationEvidenceStore(pool,scope),
    runScreen:api.runSavedScreenMonitor});
  }
  if(command==='backfill-evidence'||command==='search-evidence'){
   const evidence=createInvestigationEvidenceStore(pool,{workspaceId,ownerId});
   if(command==='search-evidence')return await evidence.search({asOf:value});
   await prepareInvestigationSchema(pool);
   return await evidence.backfill();
  }
  if(command==='stage'){
   const snapshot=JSON.parse(await boundedRead(await privateFile(value),16*1024*1024+512));
   await prepareInvestigationSchema(pool);
   return await store.importSnapshot(snapshot);
  }
  if(command==='authority')return await store.authority();
  if(command==='activate'||command==='pause')return await store.setAuthority(command==='activate',value);
  if(command==='history')return await store.history(value);
  if(command==='revision')return await store.revision(value,Number(extra[0]));
  if(command==='compare')return await store.compare(value,Number(extra[0]),Number(extra[1]));
  const snapshot=command==='restore'?null:await store.exportSnapshot({requireExisting:true});
  if(command==='export-stage')return snapshot;
  if(command==='verify'){
   if(investigationSnapshot(await readJson(value)).snapshotSha256!==snapshot.snapshotSha256)throw new Error('Local and staged journals differ');
   return {verified:true,count:snapshot.cases.length,snapshotSha256:snapshot.snapshotSha256};
  }
  return await store.withPausedSnapshot(extra[0],async approved=>{
   await restore(value,approved);
   return {restored:true,count:approved.cases.length,snapshotSha256:approved.snapshotSha256};
  });
 }finally{await pool.end();}
}
try{process.stdout.write(JSON.stringify(await run(process.argv.slice(2)))+'\n');}
catch(error){
 process.stderr.write('Investigation operation failed: '+(error.code??(error instanceof SyntaxError?'Invalid JSON':error.message))+'\n');
 process.exitCode=1;
}
