import {randomUUID} from 'node:crypto';
import {link,open,rm} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {createQuantRunStore,encodeQuantRunJournal} from '../lib/quant-runs.mjs';
import {createPostgresQuantRunStore,prepareQuantStudySchema} from '../lib/quant-study-postgres.mjs';

async function privateFile(filename){
 const path=resolve(filename);
 return join(await privateRoot(dirname(path)),basename(path));
}

async function restoreJournal(filename,snapshot){
 const target=await privateFile(filename);
 const temporary=target+'.'+randomUUID()+'.tmp';
 const file=await open(temporary,'wx',0o600);
 try{
  try{await file.writeFile(encodeQuantRunJournal(snapshot.runs));await file.sync();}
  finally{await file.close();}
  const staged=await createQuantRunStore(temporary,{requireExisting:true}).exportSnapshot();
  if(staged.snapshotSha256!==snapshot.snapshotSha256)throw new Error('Restored journal differs from the approved snapshot');
  await link(temporary,target);
 }finally{await rm(temporary,{force:true});}
}

async function withStagingDatabase(action){
 const connectionString=process.env.RESEARCHOS_STUDY_STAGING_DATABASE_URL;
 if(!connectionString)throw new Error('Set RESEARCHOS_STUDY_STAGING_DATABASE_URL to a private staging database');
 const {default:{Pool}}=await import('pg');
 const pool=new Pool({connectionString,connectionTimeoutMillis:5000,statement_timeout:5000});
 try{return await action(pool);}
 finally{await pool.end();}
}

async function run([operation,...args]){
 if((operation==='export'&&args.length===1)||(operation==='import'&&args.length===2)){
  const [journal,transfer]=args;
  const store=createQuantRunStore(await privateFile(journal));
  return operation==='export'?store.exportSnapshot():
   store.importSnapshot(JSON.parse(await boundedRead(await privateFile(transfer),4*1024*1024+512)));
 }
 if((operation==='stage'||operation==='verify')&&args.length===3){
  const [journal,workspaceId,ownerId]=args;
  const source=createQuantRunStore(await privateFile(journal),{requireExisting:true});
  const snapshot=await source.exportSnapshot();
  return withStagingDatabase(async pool=>{
   const target=createPostgresQuantRunStore(pool,{workspaceId,ownerId},{requireExisting:operation==='verify'});
   if(operation==='stage'){
    await prepareQuantStudySchema(pool);
    return await target.importSnapshot(snapshot);
   }
   const staged=await target.exportSnapshot();
   if(staged.snapshotSha256!==snapshot.snapshotSha256)throw new Error('Staged journal differs from the local journal');
   return {verified:true,count:snapshot.runs.length,snapshotSha256:snapshot.snapshotSha256};
  });
 }
 if(operation==='inspect-stage'&&args.length===2){
  const [workspaceId,ownerId]=args;
  return withStagingDatabase(async pool=>{
   const snapshot=await createPostgresQuantRunStore(pool,{workspaceId,ownerId},{requireExisting:true}).exportSnapshot();
   return {count:snapshot.runs.length,snapshotSha256:snapshot.snapshotSha256};
  });
 }
 if(operation==='restore'&&args.length===4){
  const [journal,workspaceId,ownerId,expected]=args;
  if(!/^[a-f0-9]{64}$/.test(expected))throw new Error('Supply the approved staged snapshot SHA-256');
  return withStagingDatabase(async pool=>{
   const snapshot=await createPostgresQuantRunStore(pool,{workspaceId,ownerId},{requireExisting:true}).exportSnapshot();
   if(snapshot.snapshotSha256!==expected)throw new Error('Staged snapshot changed or does not match the approved checksum');
   await restoreJournal(journal,snapshot);
   return {restored:true,count:snapshot.runs.length,snapshotSha256:snapshot.snapshotSha256};
  });
 }
 throw new Error('Usage: quant-study-transfer.mjs export JOURNAL | import JOURNAL TRANSFER_JSON | stage JOURNAL WORKSPACE OWNER | verify JOURNAL WORKSPACE OWNER | inspect-stage WORKSPACE OWNER | restore NEW_JOURNAL WORKSPACE OWNER SNAPSHOT_SHA256');
}

try{
 const result=await run(process.argv.slice(2));
 process.stdout.write(JSON.stringify(result)+'\n');
}catch(error){
 const message=error instanceof SyntaxError?'Invalid JSON':
  error.code?'Storage operation failed ('+error.code+')':error.message;
 process.stderr.write('Saved-study transfer failed: '+message+'\n');
 process.exitCode=1;
}
