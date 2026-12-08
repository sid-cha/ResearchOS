import {prepareInvestigationEvidenceSchema,indexInvestigationEvidence} from './investigation-evidence.mjs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {createCaseRepository,STATUSES} from './cases.mjs';

const scopeId=/^[a-z0-9][a-z0-9-]{0,63}$/;
export const investigationId=/^CASE-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const maxBytes=16*1024*1024;
const empty={schema:1,cases:[]};
const fault=(message,status)=>Object.assign(new Error(message),{status});
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function validateInvestigationJournal(journal){
 if(journal?.schema!==1||!Array.isArray(journal.cases)||journal.cases.length>1000||
    Buffer.byteLength(JSON.stringify(journal))>maxBytes)throw fault('Invalid investigation journal',422);
 const ids=new Set();
 for(const row of journal.cases){
  if(!row||typeof row.id!=='string'||!investigationId.test(row.id)||ids.has(row.id)||
     !Number.isSafeInteger(row.revision)||row.revision<1||!STATUSES.has(row.status)||
     ![row.title,row.symbol,row.event?.source,row.event?.headline].every(value=>typeof value==='string')||
     !Number.isFinite(Date.parse(row.updatedAt))||!Number.isFinite(Date.parse(row.createdAt))||
     ![row.evidence,row.notes,row.audit].every(Array.isArray)){
   throw fault('Invalid investigation record or duplicate ID',422);
  }
  ids.add(row.id);
 }
 return journal;
}

export function investigationSnapshot(journal){
 const {cases}=validateInvestigationJournal(journal);
 const core={schemaVersion:1,kind:'researchos-investigation-transfer',cases};
 return {...core,snapshotSha256:digest(core)};
}

export async function prepareInvestigationSchema(pool){
 await pool.query(`
 CREATE TABLE IF NOT EXISTS researchos_investigation_journals (
  workspace text NOT NULL, owner_id text NOT NULL, journal text NOT NULL,
  PRIMARY KEY(workspace,owner_id)
 );
 ALTER TABLE researchos_investigation_journals
  ADD COLUMN IF NOT EXISTS hosted_writes boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS authority_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS authority_snapshot_sha256 text;
 CREATE TABLE IF NOT EXISTS researchos_investigation_revisions (
  workspace text NOT NULL, owner_id text NOT NULL, case_id text NOT NULL, revision bigint NOT NULL,
  document text NOT NULL, digest text NOT NULL,
  PRIMARY KEY(workspace,owner_id,case_id,revision),
  FOREIGN KEY(workspace,owner_id) REFERENCES researchos_investigation_journals(workspace,owner_id)
 );
 `);
 await prepareInvestigationEvidenceSchema(pool);
}

export function createPostgresInvestigationStore(pool,{workspaceId,ownerId},{requireActive=false}={}){
 if(![workspaceId,ownerId].every(value=>typeof value==='string'&&scopeId.test(value)))throw fault('Invalid workspace or owner',422);
 const keys=[workspaceId,ownerId];
 const where='workspace=$1 AND owner_id=$2';
 const select='SELECT journal,hosted_writes,authority_changed_at,authority_snapshot_sha256 FROM researchos_investigation_journals WHERE '+where;
 const decode=row=>row?validateInvestigationJournal(JSON.parse(row.journal)):structuredClone(empty);
 async function read(action){
  return action(decode((await pool.query(select,keys)).rows[0]));
 }
 async function write(action,{requireExisting=false}={}){
  const client=await pool.connect();
  let releaseError;
  try{
   await client.query('BEGIN');
   if(!requireExisting)await client.query('INSERT INTO researchos_investigation_journals (workspace,owner_id,journal) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
    [...keys,JSON.stringify(empty)]);
   const row=(await client.query(select+' FOR UPDATE',keys)).rows[0];
   if(!row)throw fault('Investigation workspace has no staged journal',404);
   if(requireActive&&row.hosted_writes!==true)throw fault('Hosted investigation writes are paused',403);
   const current=decode(row);
   const before=new Map(current.cases.map(row=>[row.id,structuredClone(row)]));
   const result=await action(current,{client,row});
   validateInvestigationJournal(current);
   let changed=false;
   for(const row of current.cases){
    const previous=before.get(row.id);
    if(isDeepStrictEqual(row,previous))continue;
    await client.query('INSERT INTO researchos_investigation_revisions VALUES ($1,$2,$3,$4,$5,$6)',
     [...keys,row.id,row.revision,JSON.stringify(row),digest(row)]);
    await indexInvestigationEvidence(client,keys,row);
    changed=true;
   }
   if(changed)await client.query('UPDATE researchos_investigation_journals SET journal=$3 WHERE '+where,
    [...keys,JSON.stringify(current)]);
   await client.query('COMMIT');
   return result;
  }catch(error){
   try{await client.query('ROLLBACK');}catch(rollbackError){releaseError=rollbackError;}
   throw error;
  }finally{client.release(releaseError);}
 }
 async function revision(id,value){
  if(!Number.isSafeInteger(value)||value<1)throw fault('Invalid investigation revision',400);
  const result=await pool.query('SELECT document,digest FROM researchos_investigation_revisions WHERE '+where+
   ' AND case_id=$3 AND revision=$4',[...keys,id,value]);
  const row=result.rows[0];
  if(!row)throw fault('Investigation revision not found',404);
  const document=JSON.parse(row.document);
  if(digest(document)!==row.digest||document.id!==id||document.revision!==value)throw fault('Investigation revision integrity failed',503);
  return {document,sha256:row.digest};
 }
 return {
  ...createCaseRepository({read,write}),
  revision,
  async authority(){
   const row=(await pool.query(select,keys)).rows[0];
   if(!row)throw fault('Investigation workspace has no staged journal',404);
   const snapshot=investigationSnapshot(decode(row));
   return {active:row.hosted_writes,changedAt:row.authority_changed_at,
    authoritySnapshotSha256:row.authority_snapshot_sha256,snapshotSha256:snapshot.snapshotSha256,count:snapshot.cases.length};
  },
  async withPausedSnapshot(expectedSha256,action){
   return write(async(journal,{row})=>{
    if(row.hosted_writes)throw fault('Pause hosted writes before restoring a local journal',409);
    const snapshot=investigationSnapshot(journal);
    if(snapshot.snapshotSha256!==expectedSha256)throw fault('Staged snapshot differs from the approved checksum',409);
    return action(snapshot);
   },{requireExisting:true});
  },
  async setAuthority(active,expectedSha256){
   if(typeof active!=='boolean'||typeof expectedSha256!=='string'||!/^[a-f0-9]{64}$/.test(expectedSha256)){
    throw fault('Supply the approved staged snapshot SHA-256',422);
   }
   return write(async(journal,{client,row})=>{
    const snapshot=investigationSnapshot(journal);
    if(!row||snapshot.snapshotSha256!==expectedSha256)throw fault('Staged journal changed since approval',409);
    if(row.hosted_writes!==active){
     await client.query('UPDATE researchos_investigation_journals SET hosted_writes=$3, authority_changed_at=now(), authority_snapshot_sha256=$4 WHERE '+where,
      [...keys,active,expectedSha256]);
    }
    return {active,snapshotSha256:expectedSha256,count:snapshot.cases.length};
   },{requireExisting:true});
  },
  async compare(id,from,to){
   if(from>=to)throw fault('Choose increasing investigation revisions',400);
   const [left,right]=await Promise.all([revision(id,from),revision(id,to)]);
   return {from,to,fromSha256:left.sha256,toSha256:right.sha256,
    changedFields:[...new Set([...Object.keys(left.document),...Object.keys(right.document)])].filter(key=>!isDeepStrictEqual(left.document[key],right.document[key])),
    evidenceAdded:right.document.evidence.filter(row=>!left.document.evidence.some(prior=>prior.id===row.id)).map(row=>row.id)};
  },
  async history(id){
   const result=await pool.query('SELECT revision,digest FROM researchos_investigation_revisions WHERE '+where+
    ' AND case_id=$3 ORDER BY revision DESC LIMIT 100',[...keys,id]);
   if(!result.rowCount)throw fault('Investigation history not found',404);
   return result.rows.map(row=>({revision:Number(row.revision),sha256:row.digest}));
  },
  async exportSnapshot({requireExisting=false}={}){
   const {rows}=await pool.query(select,keys);
   if(requireExisting&&!rows.length)throw fault('Investigation workspace has no staged journal',404);
   return investigationSnapshot(decode(rows[0]));
  },
  async importSnapshot(snapshot){
   const copy=investigationSnapshot({schema:1,cases:snapshot?.cases});
   if(!isDeepStrictEqual(copy,snapshot))throw fault('Investigation snapshot checksum or format mismatch',422);
   return write((journal,{row})=>{
    if(row.hosted_writes)throw fault('Pause hosted writes before staging investigations',409);
    const before=new Map(journal.cases.map(row=>[row.id,row]));
    const added=[];
    for(const row of copy.cases){
     const current=before.get(row.id);
     if(current&&!isDeepStrictEqual(current,row))throw fault('Conflicting investigation '+row.id,409);
     if(!current)added.push(structuredClone(row));
    }
    journal.cases.push(...added);
    return {imported:added.length,alreadyPresent:copy.cases.length-added.length};
   });
  }
 };
}
