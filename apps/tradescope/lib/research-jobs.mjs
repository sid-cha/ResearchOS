import {randomUUID} from 'node:crypto';

const scoped=/^[a-z0-9][a-z0-9-]{0,63}$/;
const jobKey=/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const leaseSeconds=60;
const maxAttempts=3;

export async function prepareResearchJobsSchema(pool){
 await pool.query(`
 CREATE TABLE IF NOT EXISTS researchos_jobs (
  workspace text NOT NULL, owner_id text NOT NULL, id uuid NOT NULL, kind text NOT NULL,
  idempotency_key text NOT NULL, status text NOT NULL DEFAULT 'queued'
   CHECK (status IN ('queued','running','complete','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz, lease_token uuid, result jsonb, last_error text,
  PRIMARY KEY(workspace,owner_id,id), UNIQUE(workspace,owner_id,kind,idempotency_key)
 );
 CREATE INDEX IF NOT EXISTS researchos_jobs_claim
  ON researchos_jobs(workspace,owner_id,status,available_at,lease_until);
 `);
}

const jobFields='id,kind,status,attempts,available_at,lease_until,result,last_error';

export function createResearchJobQueue(pool,{workspaceId,ownerId}){
 if(![workspaceId,ownerId].every(value=>typeof value==='string'&&scoped.test(value)))throw new Error('Invalid job workspace or owner');
 const keys=[workspaceId,ownerId],where='workspace=$1 AND owner_id=$2';
 return {
  async enqueueEvidenceBackfill(idempotencyKey){
   if(!jobKey.test(idempotencyKey??''))throw new Error('Choose a valid idempotency key');
   const result=await pool.query(`INSERT INTO researchos_jobs(workspace,owner_id,id,kind,idempotency_key)
    VALUES ($1,$2,$3,'evidence-backfill',$4)
    ON CONFLICT(workspace,owner_id,kind,idempotency_key) DO UPDATE SET idempotency_key=EXCLUDED.idempotency_key
    RETURNING ${jobFields}`,[...keys,randomUUID(),idempotencyKey]);
   return result.rows[0];
  },
  async claim(){
   await pool.query(`UPDATE researchos_jobs SET status='failed',lease_until=NULL,lease_token=NULL,last_error='lease-expired'
    WHERE ${where} AND status='running' AND lease_until<=now() AND attempts>=$3`,[...keys,maxAttempts]);
   const result=await pool.query(`WITH next AS (
    SELECT id FROM researchos_jobs WHERE ${where} AND attempts<$3
     AND (status='queued' AND available_at<=now() OR status='running' AND lease_until<=now())
    ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
   )
   UPDATE researchos_jobs SET status='running',attempts=attempts+1,lease_token=$4,
    lease_until=now()+$5*interval '1 second'
   WHERE ${where} AND id IN (SELECT id FROM next) RETURNING ${jobFields},lease_token`,
   [...keys,maxAttempts,randomUUID(),leaseSeconds]);
   return result.rows[0]??null;
  },
  async heartbeat(job){
   const result=await pool.query(`UPDATE researchos_jobs SET lease_until=now()+$5*interval '1 second'
    WHERE ${where} AND id=$3 AND lease_token=$4 AND status='running' AND lease_until>now()`,
   [...keys,job.id,job.lease_token,leaseSeconds]);
   return result.rowCount===1;
  },
  async finish(job,report){
   const result=await pool.query(`UPDATE researchos_jobs SET status='complete',result=$5,lease_until=NULL,lease_token=NULL,last_error=NULL
    WHERE ${where} AND id=$3 AND lease_token=$4 AND status='running' AND lease_until>now() RETURNING ${jobFields}`,
   [...keys,job.id,job.lease_token,JSON.stringify(report)]);
   return result.rows[0]??null;
  },
  async retry(job){
   const result=await pool.query(`UPDATE researchos_jobs SET
    status=CASE WHEN attempts>=$5 THEN 'failed' ELSE 'queued' END,
    available_at=now()+attempts*interval '15 seconds',lease_until=NULL,lease_token=NULL,last_error='execution-failed'
    WHERE ${where} AND id=$3 AND lease_token=$4 AND status='running' AND lease_until>now() RETURNING ${jobFields}`,
   [...keys,job.id,job.lease_token,maxAttempts]);
   return result.rows[0]??null;
  },
  async cancel(id){
   if(!uuid.test(id??''))throw new Error('Invalid job ID');
   const result=await pool.query(`UPDATE researchos_jobs SET status='cancelled',lease_until=NULL,lease_token=NULL
    WHERE ${where} AND id=$3 AND status IN ('queued','running') RETURNING ${jobFields}`,[...keys,id]);
   return result.rows[0]??null;
  },
  async list(){
   return (await pool.query(`SELECT ${jobFields} FROM researchos_jobs WHERE ${where}
    ORDER BY available_at DESC,id LIMIT 100`,keys)).rows;
  }
 };
}

export async function runEvidenceJob(queue,archive){
 const job=await queue.claim();
 if(!job)return null;
 try{
  if(job.kind!=='evidence-backfill')throw new Error('Unsupported job kind');
  let nextHeartbeat=Date.now();
  const report=await archive.backfill({checkpoint:async()=>{
   if(Date.now()<nextHeartbeat)return;
   if(!await queue.heartbeat(job))throw new Error('Evidence job lease lost');
   nextHeartbeat=Date.now()+15_000;
  }});
  return await queue.finish(job,report);
 }catch{
  return queue.retry(job);
 }
}
