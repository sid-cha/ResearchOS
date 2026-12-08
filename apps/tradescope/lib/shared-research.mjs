import {createHash} from 'node:crypto';
import {createResearchStore} from './research-store.mjs';
import {createResearchUniverse} from './research-universe.mjs';

const scopeId=/^[a-z0-9][a-z0-9-]{0,63}$/;
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function prepareSharedResearchSchema(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS researchos_shared_research (
  workspace text NOT NULL, owner_id text NOT NULL, domain text NOT NULL, journal text NOT NULL
   CHECK(octet_length(journal)<=16777216),
  PRIMARY KEY(workspace,owner_id,domain)
 )`);
}

export function createSharedResearchStore(pool,{workspaceId,ownerId}){
 const keys=[workspaceId,ownerId];
 if(!keys.every(value=>typeof value==='string'&&scopeId.test(value)))throw fail('Invalid research workspace or owner');
 const where='workspace=$1 AND owner_id=$2 AND domain=$3';
 const select='SELECT journal FROM researchos_shared_research WHERE '+where;
 function backend(domain){
  const scope=[...keys,domain];
  return {
   async read(action){
    const row=(await pool.query(select,scope)).rows[0];
    if(!row)throw fail('Workspace has no staged '+domain+' journal',404);
    return action(JSON.parse(row.journal));
   },
   async write(action){
    const client=await pool.connect();
    let broken;
    try{
     await client.query('BEGIN');
     const row=(await client.query(select+' FOR UPDATE',scope)).rows[0];
     if(!row)throw fail('Workspace has no staged '+domain+' journal',404);
     const journal=JSON.parse(row.journal);
     const result=action(journal);
     const data=JSON.stringify(journal);
     if(data!==row.journal)await client.query('UPDATE researchos_shared_research SET journal=$4 WHERE '+where,[...scope,data]);
     await client.query('COMMIT');
     return result;
    }catch(error){
     try{await client.query('ROLLBACK');}catch(rollbackError){broken=rollbackError;}
     throw error;
    }finally{client.release(broken);}
   }
  };
 }
 const research=createResearchStore(undefined,{backend:backend('research')});
 const universe=createResearchUniverse({backend:backend('universe')});
 const models={research,universe};
 function normalize(domain,journal){
  if(!Object.hasOwn(models,domain))throw fail('Choose the research or universe journal');
  return models[domain].normalizeSnapshot(journal);
 }
 return {
  research,universe,
  async stage(domain,input){
   const document=normalize(domain,input),serialized=JSON.stringify(document);
   const scope=[...keys,domain];
   const result=await pool.query(`INSERT INTO researchos_shared_research VALUES ($1,$2,$3,$4)
    ON CONFLICT(workspace,owner_id,domain) DO UPDATE SET journal=EXCLUDED.journal
    WHERE researchos_shared_research.journal=EXCLUDED.journal RETURNING domain`,[...scope,serialized]);
   if(!result.rowCount)throw fail('Staged research journal differs from the supplied snapshot',409);
   return {domain,snapshotSha256:hash(document)};
  },
  async snapshot(domain){
   if(!Object.hasOwn(models,domain))throw fail('Choose the research or universe journal');
   const document=await backend(domain).read(value=>normalize(domain,value));
   return {domain,document,snapshotSha256:hash(document)};
  }
 };
}

export async function openSharedAlertInvestigation(research,investigations,id){
 const alert=await research.getAlert(id);
 return investigations.create({
  title:alert.ruleName,
  symbol:alert.symbol,
  event:{id:alert.id,source:'RESEARCH_ALERT',headline:alert.ruleName,category:alert.category,
   publishedAt:alert.evaluatedAt,symbols:[alert.symbol],evidenceLevel:'derived_metric_condition'},
  context:{research:{ruleId:alert.ruleId,ruleVersion:alert.ruleVersion,evidence:alert.evidence}}
 },{onceByEvent:true});
}
