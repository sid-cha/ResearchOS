import {basename,dirname,join,resolve} from 'node:path';
import pg from 'pg';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {createSharedResearchStore,openSharedAlertInvestigation,prepareSharedResearchSchema} from '../lib/shared-research.mjs';
import {createPostgresInvestigationStore} from '../lib/investigation-postgres.mjs';

async function run([operation,workspaceId,ownerId,...args]){
 const arity={stage:2,export:1,'acknowledge-alert':2,'open-alert-case':1};
 if(!Object.hasOwn(arity,operation)||!workspaceId||!ownerId||args.length!==arity[operation]){
  throw new Error('Usage: shared-research.mjs stage WORKSPACE OWNER {research,universe} FILE | export WORKSPACE OWNER DOMAIN | acknowledge-alert WORKSPACE OWNER ALERT REVISION | open-alert-case WORKSPACE OWNER ALERT');
 }
 const connectionString=process.env.RESEARCHOS_INVESTIGATION_STAGING_DATABASE_URL;
 if(!connectionString)throw new Error('Configure the private staging database URL');
 const scope={workspaceId,ownerId};
 const pool=new pg.Pool({connectionString,connectionTimeoutMillis:5000,statement_timeout:10000});
 try{
  const store=createSharedResearchStore(pool,scope);
  if(operation==='stage'){
   const absolute=resolve(args[1]);
   const source=await boundedRead(join(await privateRoot(dirname(absolute)),basename(absolute)),16*1024*1024);
   await prepareSharedResearchSchema(pool);
   return await store.stage(args[0],JSON.parse(source));
  }
  if(operation==='export')return await store.snapshot(args[0]);
  if(operation==='acknowledge-alert'){
   return await store.research.updateAlert(args[0],{expectedRevision:Number(args[1]),status:'acknowledged'});
  }
  return await openSharedAlertInvestigation(store.research,
   createPostgresInvestigationStore(pool,scope,{requireActive:true}),args[0]);
 }finally{await pool.end();}
}
try{process.stdout.write(JSON.stringify(await run(process.argv.slice(2)))+'\n');}
catch(error){
 process.stderr.write('Shared research operation failed: '+(error.code??(error instanceof SyntaxError?'Invalid JSON':error.message))+'\n');
 process.exitCode=1;
}
