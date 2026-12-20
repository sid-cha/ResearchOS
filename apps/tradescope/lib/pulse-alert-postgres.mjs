// Tenant-scoped official event rules, durable inbox, separate delivery outbox.
// Only a rights-confirmed operator worker may write source revisions. No client supplied recipient or content.
import {randomUUID} from 'node:crypto';
import {GLOBAL_EVENT_SOURCES} from './global-event-collector.mjs';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const identity=/^[a-z0-9][a-z0-9-]{0,63}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const providers=GLOBAL_EVENT_SOURCES.map(s=>s.id);
const kinds=['ANY','FIRST_CAPTURE','REVISION'];
const channels=['inbox','email','push'];
const validTime=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v));
export async function preparePulseAlertSchema(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS researchos_pulse_rules (
 id uuid PRIMARY KEY, workspace text NOT NULL, owner_id text NOT NULL, source text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('ANY','FIRST_CAPTURE','REVISION')), channel text NOT NULL CHECK(channel IN ('inbox','email','push')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), disabled_at timestamptz,
 CHECK(workspace ~ '^[a-z0-9][a-z0-9-]{0,63}$' AND owner_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
 UNIQUE(id,workspace,owner_id));
 CREATE UNIQUE INDEX IF NOT EXISTS researchos_pulse_active_rule ON researchos_pulse_rules(workspace,owner_id,source,kind,channel) WHERE disabled_at IS NULL;
 CREATE TABLE IF NOT EXISTS researchos_pulse_event_revisions (
 event_id text NOT NULL, version integer NOT NULL CHECK(version>0), source text NOT NULL,
 title text NOT NULL CHECK(length(title)<=200), captured_at timestamptz NOT NULL,
 PRIMARY KEY(event_id,version));
 CREATE TABLE IF NOT EXISTS researchos_pulse_inbox (
 id uuid PRIMARY KEY, rule_id uuid NOT NULL, workspace text NOT NULL, owner_id text NOT NULL,
 event_id text NOT NULL, version integer NOT NULL, channel text NOT NULL CHECK(channel IN ('inbox','email','push')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), acknowledged_at timestamptz,
 FOREIGN KEY(rule_id,workspace,owner_id) REFERENCES researchos_pulse_rules(id,workspace,owner_id),
 FOREIGN KEY(event_id,version) REFERENCES researchos_pulse_event_revisions(event_id,version),
 UNIQUE(rule_id,event_id,version));
 CREATE INDEX IF NOT EXISTS researchos_pulse_inbox_owner ON researchos_pulse_inbox(workspace,owner_id,created_at DESC);
 CREATE TABLE IF NOT EXISTS researchos_pulse_deliveries (
 id uuid PRIMARY KEY REFERENCES researchos_pulse_inbox(id), state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','accepted','failed','cancelled')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 lease_id uuid, lease_until timestamptz, provider_id text, last_error text, accepted_at timestamptz);
 CREATE INDEX IF NOT EXISTS researchos_pulse_delivery_due ON researchos_pulse_deliveries(state,next_attempt_at);
 `);
}
async function transaction(pool,fn){const c=await pool.connect();let releaseError;try{await c.query('BEGIN');const x=await fn(c);await c.query('COMMIT');return x;}catch(e){try{await c.query('ROLLBACK');}catch(err){releaseError=err;}throw e;}finally{c.release(releaseError);}}
export function createPostgresPulseAlertStore(pool,{workspaceId,ownerId}){
 if(![workspaceId,ownerId].every(x=>typeof x==='string'&&identity.test(x)))throw fail('Invalid alert owner');
 const scope=[workspaceId,ownerId];
 async function snapshot(){
  const [r,n]=await Promise.all([pool.query('SELECT id,source,kind,channel,created_at,disabled_at FROM researchos_pulse_rules WHERE workspace=$1 AND owner_id=$2 ORDER BY created_at DESC LIMIT 100',scope),
   pool.query(`SELECT n.id,n.rule_id,n.channel,n.created_at,n.acknowledged_at,e.event_id,e.version,e.source,e.title,e.captured_at,
   COALESCE(d.state,'inbox') AS delivery_state FROM researchos_pulse_inbox n
   JOIN researchos_pulse_event_revisions e USING(event_id,version) LEFT JOIN researchos_pulse_deliveries d ON d.id=n.id
   WHERE n.workspace=$1 AND n.owner_id=$2 ORDER BY n.created_at DESC,n.id LIMIT 100`,scope)]);
  return {schemaVersion:1,rules:r.rows,notifications:n.rows,deliveryMeaning:'Provider accepted is not proof of delivery or receipt'};
 }
 async function mutate(input){
  if(!input||Array.isArray(input)||typeof input!=='object')throw fail('Invalid alert action');
  if(input.action==='create'&&Object.keys(input).length===4&&['ALL',...providers].includes(input.source)&&kinds.includes(input.kind)&&channels.includes(input.channel)){
   return transaction(pool,async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',scope);
    const count=await c.query('SELECT count(*)::int AS n FROM researchos_pulse_rules WHERE workspace=$1 AND owner_id=$2',scope);
    if(count.rows[0].n>=100)throw fail('Rule limit reached; contact operator for archive',409);
    const id=randomUUID();const r=await c.query(`INSERT INTO researchos_pulse_rules(id,workspace,owner_id,source,kind,channel) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT DO NOTHING RETURNING id`,[id,...scope,input.source,input.kind,input.channel]);
    if(!r.rowCount)throw fail('Equivalent active rule exists',409);return {schemaVersion:1,id};
   });
  }
  if(!['disable','acknowledge'].includes(input.action)||Object.keys(input).length!==2||typeof input.id!=='string'||!uuid.test(input.id))throw fail('Invalid alert action');
  const r=await pool.query(input.action==='disable'?
   'UPDATE researchos_pulse_rules SET disabled_at=clock_timestamp() WHERE workspace=$1 AND owner_id=$2 AND id=$3 AND disabled_at IS NULL RETURNING id':
   'UPDATE researchos_pulse_inbox SET acknowledged_at=COALESCE(acknowledged_at,clock_timestamp()) WHERE workspace=$1 AND owner_id=$2 AND id=$3 RETURNING id',[...scope,input.id]);
  if(!r.rowCount)throw fail('Alert resource unavailable',404);return {schemaVersion:1,id:input.id};
 }
 return {snapshot,mutate};
}
export function createPulseAlertWorkerStore(pool){
 async function ingest({eventId,version,source,title,capturedAt}){
  if(!providers.includes(source)||typeof eventId!=='string'||!eventId.startsWith(source+':')||!/^[A-Za-z0-9_.:-]{1,160}$/.test(eventId)||!Number.isSafeInteger(version)||version<1||version>10000||
    !validTime(capturedAt)||Date.parse(capturedAt)>Date.now()||typeof title!=='string'||!title.trim()||title.length>200)throw fail('Invalid captured source revision');
  return transaction(pool,async c=>{
   // Serialize per event to prevent out-of-order checkpoints; replay verifies immutable data.
   await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[eventId]);
   const existing=(await c.query('SELECT source,title,captured_at FROM researchos_pulse_event_revisions WHERE event_id=$1 AND version=$2',[eventId,version])).rows[0];
   if(existing){if(existing.source!==source||existing.title!==title||new Date(existing.captured_at).getTime()!==Date.parse(capturedAt))throw fail('Archive revision conflict',409);return 0;}
   const prior=(await c.query('SELECT COALESCE(max(version),0)::int AS version FROM researchos_pulse_event_revisions WHERE event_id=$1',[eventId])).rows[0].version;
   if(version!==prior+1)throw fail('Source revision gap',409);
   await c.query('INSERT INTO researchos_pulse_event_revisions(event_id,version,source,title,captured_at) VALUES ($1,$2,$3,$4,$5)',[eventId,version,source,title,capturedAt]);
   const rules=(await c.query(`SELECT id,workspace,owner_id,channel FROM researchos_pulse_rules
    WHERE disabled_at IS NULL AND created_at<$1 AND source IN ('ALL',$2) AND kind IN ('ANY',$3) LIMIT 1001 FOR SHARE`,[capturedAt,source,version===1?'FIRST_CAPTURE':'REVISION'])).rows;
   if(rules.length>1000)throw fail('Fan-out limit exceeded; no revision committed',409);
   for(const r of rules){const id=randomUUID();
    const n=await c.query(`INSERT INTO researchos_pulse_inbox(id,rule_id,workspace,owner_id,event_id,version,channel) VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT DO NOTHING RETURNING id`,[id,r.id,r.workspace,r.owner_id,eventId,version,r.channel]);
    if(n.rowCount&&r.channel!=='inbox')await c.query('INSERT INTO researchos_pulse_deliveries(id) VALUES ($1)',[id]);
   }
   return rules.length;
  });
 }
 async function sync(collector){
  const cutoff=new Date().toISOString(),snapshot=await collector.precursorEvidence({asOf:cutoff});
  if(!Array.isArray(snapshot.events)||snapshot.events.length>2000)throw fail('Archive unavailable',503);
  const latest=(await pool.query('SELECT event_id,max(version)::int AS version FROM researchos_pulse_event_revisions GROUP BY event_id LIMIT 2001')).rows;
  if(latest.length>2000)throw fail('Worker archive capacity; migrate before continuing',409);
  const cursors=new Map(latest.map(r=>[r.event_id,r.version]));let processed=0,notifications=0;
  for(const e of snapshot.events){const previous=cursors.get(e.id)??0;if(previous>e.revisionCount)throw fail('Archive rollback',409);if(previous===e.revisionCount)continue;
   const d=await collector.detail(e.id,{asOf:cutoff});if(d.revisions.length!==e.revisionCount)throw fail('Archive revision mismatch',409);
   for(const r of d.revisions.slice(previous)){notifications+=await ingest({eventId:e.id,version:r.version,source:e.source,title:r.event.title,capturedAt:r.capturedAt});processed++;}
  }
  return {processed,notifications};
 }
 async function claim(){
  return transaction(pool,async c=>{
   // Expired retries or disabled rules are terminal; no indefinite retries across idempotency expiry.
   await c.query(`UPDATE researchos_pulse_deliveries d SET state='cancelled',last_error='RULE_DISABLED',lease_id=NULL,lease_until=NULL
    FROM researchos_pulse_inbox n JOIN researchos_pulse_rules r ON r.id=n.rule_id WHERE d.id=n.id AND r.disabled_at IS NOT NULL AND (d.state='pending' OR (d.state='leased' AND d.lease_until<clock_timestamp()))`);
   await c.query(`UPDATE researchos_pulse_deliveries d SET state='failed',last_error='RETRY_WINDOW_EXPIRED',lease_id=NULL,lease_until=NULL FROM researchos_pulse_inbox n
    WHERE d.id=n.id AND (d.attempts>=6 OR n.created_at<clock_timestamp()-interval '12 hours') AND (d.state='pending' OR (d.state='leased' AND d.lease_until<clock_timestamp()))`);
   const id=randomUUID(),r=await c.query(`WITH due AS (SELECT d.id FROM researchos_pulse_deliveries d JOIN researchos_pulse_inbox n ON d.id=n.id
    JOIN researchos_pulse_rules r ON r.id=n.rule_id WHERE r.disabled_at IS NULL AND d.attempts<6
    AND n.created_at>=clock_timestamp()-interval '12 hours' AND ((d.state='pending' AND d.next_attempt_at<=clock_timestamp()) OR (d.state='leased' AND d.lease_until<clock_timestamp()))
    ORDER BY d.next_attempt_at,d.id FOR UPDATE OF d SKIP LOCKED LIMIT 1)
    UPDATE researchos_pulse_deliveries d SET state='leased',lease_id=$1,lease_until=clock_timestamp()+interval '2 minutes',attempts=d.attempts+1
    FROM due,researchos_pulse_inbox n WHERE d.id=due.id AND n.id=d.id RETURNING d.id,d.lease_id,d.attempts,n.workspace,n.owner_id,n.channel`,[id]);return r.rows[0]??null;
  });
 }
 async function settle(job,result){
  const state=result.accepted?'accepted':result.retry&&job.attempts<6?'pending':'failed';
  const r=await pool.query(`UPDATE researchos_pulse_deliveries SET state=$3,provider_id=$4,last_error=$5,lease_id=NULL,lease_until=NULL,
    next_attempt_at=clock_timestamp()+($6::int*interval '1 second'),accepted_at=CASE WHEN $3='accepted' THEN clock_timestamp() ELSE NULL END
    WHERE id=$1 AND lease_id=$2 AND state='leased'`,[job.id,job.lease_id,state,result.accepted?result.providerId:null,result.accepted?null:result.code??'UNAVAILABLE',Math.min(3600,60*2**job.attempts)]);
  return r.rowCount===1;
 }
 return {ingest,sync,claim,settle};
}
