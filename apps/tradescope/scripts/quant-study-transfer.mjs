import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {createQuantRunStore} from '../lib/quant-runs.mjs';
import {createPostgresQuantRunStore,prepareQuantStudySchema} from '../lib/quant-study-postgres.mjs';

async function privateFile(filename){
 const path=resolve(filename);
 return join(await privateRoot(dirname(path)),basename(path));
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
  const connectionString=process.env.RESEARCHOS_STUDY_STAGING_DATABASE_URL;
  if(!connectionString)throw new Error('Set RESEARCHOS_STUDY_STAGING_DATABASE_URL to a private staging database');
  const source=createQuantRunStore(await privateFile(journal),{requireExisting:true});
  const snapshot=await source.exportSnapshot();
  const {default:{Pool}}=await import('pg');
  const pool=new Pool({connectionString,connectionTimeoutMillis:5000});
  try{
   const target=createPostgresQuantRunStore(pool,{workspaceId,ownerId});
   if(operation==='stage'){
    await prepareQuantStudySchema(pool);
    return await target.importSnapshot(snapshot);
   }
   const staged=await target.exportSnapshot();
   if(staged.snapshotSha256!==snapshot.snapshotSha256)throw new Error('Staged journal differs from the local journal');
   return {verified:true,count:snapshot.runs.length,snapshotSha256:snapshot.snapshotSha256};
  }finally{await pool.end();}
 }
 throw new Error('Usage: quant-study-transfer.mjs export JOURNAL | import JOURNAL TRANSFER_JSON | stage JOURNAL WORKSPACE OWNER | verify JOURNAL WORKSPACE OWNER');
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
