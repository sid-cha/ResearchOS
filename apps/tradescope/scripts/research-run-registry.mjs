import {basename,dirname,join,resolve} from 'node:path';
import pg from 'pg';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {createInvestigationEvidenceStore} from '../lib/investigation-evidence.mjs';
import {createResearchRunRegistry,prepareResearchRunSchema} from '../lib/research-run-registry.mjs';

async function run([operation,workspaceId,ownerId,...args]){
 const arity={register:1,get:1,list:1,review:1,decide:4,decisions:1};
 if(!Object.hasOwn(arity,operation)||!workspaceId||!ownerId||args.length!==arity[operation]){
  throw new Error('Usage: research-run-registry.mjs register WORKSPACE OWNER PRIVATE_JSON | list WORKSPACE OWNER KIND | {get,review,decisions} WORKSPACE OWNER RUN_ID | decide WORKSPACE OWNER RUN_ID REVIEW_ID DISPOSITION NOTE_FILE');
 }
 const connectionString=process.env.RESEARCHOS_INVESTIGATION_STAGING_DATABASE_URL;
 if(!connectionString)throw new Error('Configure the private research staging database URL');
 const pool=new pg.Pool({connectionString,connectionTimeoutMillis:5000,statement_timeout:10000});
 const scope={workspaceId,ownerId};
 const store=createResearchRunRegistry(pool,createInvestigationEvidenceStore(pool,scope),scope);
 const read=async(filename,limit)=>{
  const absolute=resolve(filename);
  return (await boundedRead(join(await privateRoot(dirname(absolute)),basename(absolute)),limit)).toString('utf8');
 };
 try{
  if(operation==='register'){
   const input=JSON.parse(await read(args[0],4*1024*1024));
   await prepareResearchRunSchema(pool);
   return await store.register(input);
  }
  if(operation==='decide')return await store.decide(...args.slice(0,3),await read(args[3],2048));
  return await store[operation](args[0]);
 }finally{await pool.end();}
}
try{process.stdout.write(JSON.stringify(await run(process.argv.slice(2)))+'\n');}
catch(error){
 process.stderr.write('Research run operation failed: '+(error.code??(error instanceof SyntaxError?'Invalid JSON':error.message))+'\n');
 process.exitCode=1;
}
