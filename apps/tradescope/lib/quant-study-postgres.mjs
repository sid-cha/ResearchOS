import {createQuantRunRepository,encodeQuantRunJournal} from './quant-runs.mjs';

export async function prepareQuantStudySchema(pool){
 await pool.query(`
  CREATE TABLE IF NOT EXISTS researchos_quant_study_journals (
   workspace_id text NOT NULL,
   owner_id text NOT NULL,
   journal text NOT NULL CHECK (octet_length(journal) <= 4194304),
   PRIMARY KEY (workspace_id, owner_id)
  )
 `);
}

// Scope comes from a trusted caller. The staging CLI explicitly assigns the owner.
export function createPostgresQuantRunStore(pool,{workspaceId,ownerId},{requireExisting=false,...options}={}){
 const scope=[workspaceId,ownerId];
 if(!scope.every(value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:@-]{0,127}$/.test(value))){
  throw new Error('A valid workspace and owner are required');
 }
 const where='WHERE workspace_id=$1 AND owner_id=$2';
 const select='SELECT journal FROM researchos_quant_study_journals '+where;
 function decode(result){
  if(!result.rowCount){
   if(requireExisting)throw new Error('No staged journal exists for this workspace and owner');
   return [];
  }
  const doc=JSON.parse(result.rows[0].journal);
  if(doc.schemaVersion!==1||!Array.isArray(doc.runs)||doc.runs.length>100){
   throw new Error('Invalid research journal schema');
  }
  return doc.runs;
 }
 return createQuantRunRepository({
  async read(){return decode(await pool.query(select,scope));},
  async update(action){
   const client=await pool.connect();
   let releaseError;
   try{
    await client.query('BEGIN');
    await client.query(
     'INSERT INTO researchos_quant_study_journals (workspace_id,owner_id,journal) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
     [...scope,encodeQuantRunJournal([])]
    );
    const runs=decode(await client.query(select+' FOR UPDATE',scope));
    const result=await action(runs,async next=>{
     await client.query('UPDATE researchos_quant_study_journals SET journal=$3 '+where,
      [...scope,encodeQuantRunJournal(next)]);
    });
    await client.query('COMMIT');
    return result;
   }catch(error){
    try{await client.query('ROLLBACK');}
    catch(rollbackError){releaseError=rollbackError;}
    throw error;
   }finally{client.release(releaseError);}
  }
 },options);
}
