import {createHash} from 'node:crypto';

const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const scopeId=/^[a-z0-9][a-z0-9-]{0,63}$/;
const caseId=/^CASE-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const fail=(message,status=400)=>Object.assign(new Error(message),{status});

export async function prepareInvestigationEvidenceSchema(pool){
 await pool.query(`
 CREATE TABLE IF NOT EXISTS researchos_investigation_evidence (
  workspace text NOT NULL, owner_id text NOT NULL, case_id text NOT NULL, case_revision bigint NOT NULL,
  ordinal int NOT NULL, evidence_id text NOT NULL, symbol text NOT NULL, source text NOT NULL,
  available_at timestamptz NOT NULL, fingerprint text NOT NULL, document text NOT NULL,
  PRIMARY KEY(workspace,owner_id,case_id,case_revision,ordinal),
  FOREIGN KEY(workspace,owner_id,case_id,case_revision)
   REFERENCES researchos_investigation_revisions(workspace,owner_id,case_id,revision)
 );
 CREATE INDEX IF NOT EXISTS researchos_investigation_evidence_cutoff
  ON researchos_investigation_evidence(workspace,owner_id,available_at DESC);
 `);
}

export function projectInvestigationEvidence(record){
 const revisionAt=timestamp(record.updatedAt);
 return record.evidence.flatMap((item,ordinal)=>{
  if(!item||typeof item.id!=='string'||!item.id.length||item.id.length>160||
     typeof item.source!=='string'||typeof item.label!=='string')return [];
  const times=[revisionAt,timestamp(item.addedAt),timestamp(item.archive?.firstObservedAt),timestamp(item.archive?.capturedAt)]
   .filter(Boolean).sort();
  if(!times.length)return [];
  const evidence={schemaVersion:1,caseId:record.id,caseRevision:record.revision,caseTitle:record.title,
   eventId:record.event?.id??null,symbol:record.symbol,availableAt:times.at(-1),item};
  return [{ordinal,evidence,fingerprint:sha(evidence)}];
 });
}

export async function indexInvestigationEvidence(client,keys,record){
 const rows=projectInvestigationEvidence(record);
 if(!rows.length)return 0;
 const values=rows.flatMap(({ordinal,evidence,fingerprint})=>[
  ordinal,evidence.item.id,evidence.symbol,evidence.item.source,evidence.availableAt,fingerprint,JSON.stringify(evidence)
 ]);
 const slots=rows.map((_,i)=>'($1,$2,$3,$4,'+Array.from({length:7},(_,j)=>'$'+(5+i*7+j)).join(',')+')');
 const result=await client.query(`INSERT INTO researchos_investigation_evidence
  (workspace,owner_id,case_id,case_revision,ordinal,evidence_id,symbol,source,available_at,fingerprint,document)
  VALUES ${slots.join(',')} ON CONFLICT DO NOTHING`,[...keys,record.id,record.revision,...values]);
 return result.rowCount;
}

export function createInvestigationEvidenceStore(pool,{workspaceId,ownerId}){
 const keys=[workspaceId,ownerId];
 if(!keys.every(value=>typeof value==='string'&&scopeId.test(value)))throw fail('Invalid workspace or owner',422);
 const scoped='workspace=$1 AND owner_id=$2';
 function decode(row){
  const evidence=JSON.parse(row.document);
  if(sha(evidence)!==row.fingerprint)throw fail('Investigation evidence integrity failed',503);
  return {...evidence,ordinal:row.ordinal,fingerprint:row.fingerprint};
 }
 return {
  async backfill({checkpoint}={}){
   let inserted=0,seen=0,cursor=null,revision=0;
   while(true){
    const result=await pool.query('SELECT case_id,revision,document,digest FROM researchos_investigation_revisions WHERE '+scoped+
     ' AND ($3::text IS NULL OR (case_id,revision)>($3,$4::bigint)) ORDER BY case_id,revision LIMIT 25',
    [...keys,cursor,revision]);
    if(!result.rowCount)break;
    for(const row of result.rows){
     if(checkpoint)await checkpoint();
     const record=JSON.parse(row.document);
     if(sha(record)!==row.digest||record.id!==row.case_id||String(record.revision)!==row.revision){
      throw fail('Investigation revision integrity failed',503);
     }
     inserted+=await indexInvestigationEvidence(pool,keys,record);
     seen++;
     cursor=row.case_id;
     revision=row.revision;
    }
   }
   return {revisionsScanned:seen,evidenceIndexed:inserted};
  },
  async get(id,revision,ordinal){
   if(typeof id!=='string'||!caseId.test(id)||!Number.isSafeInteger(revision)||revision<1||
      !Number.isSafeInteger(ordinal)||ordinal<0||ordinal>199)throw fail('Invalid evidence reference');
   const result=await pool.query('SELECT ordinal,document,fingerprint FROM researchos_investigation_evidence WHERE '+scoped+
    ' AND case_id=$3 AND case_revision=$4 AND ordinal=$5',[...keys,id,revision,ordinal]);
   if(!result.rowCount)throw fail('Evidence revision unavailable',404);
   return decode(result.rows[0]);
  },
  async search({asOf,symbol='',source='',eventId='',caseFilter='',limit=50}={}){
   const cutoff=timestamp(asOf);
   if(!cutoff||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(asOf)||
      (caseFilter!==''&&!caseId.test(caseFilter))||
      ![symbol,source,eventId].every(value=>typeof value==='string'&&value.length<=160)||
      !Number.isInteger(limit)||limit<1||limit>100)throw fail('Invalid evidence search filters');
   const result=await pool.query(`
    WITH eligible AS (
      SELECT DISTINCT ON (case_id,evidence_id) case_id,case_revision,ordinal,document,fingerprint,available_at
      FROM researchos_investigation_evidence
      WHERE ${scoped} AND available_at<=$3 AND ($4='' OR symbol=$4)
       AND ($5='' OR source=$5) AND ($6='' OR document::jsonb->>'eventId'=$6) AND ($8='' OR case_id=$8)
      ORDER BY case_id,evidence_id,case_revision DESC,ordinal
    )
    SELECT ordinal,document,fingerprint FROM eligible
    ORDER BY available_at DESC,case_id,case_revision DESC,ordinal LIMIT $7
   `,[...keys,cutoff,symbol,source,eventId,limit+1,caseFilter]);
   return {asOf:cutoff,truncated:result.rows.length>limit,evidence:result.rows.slice(0,limit).map(decode)};
  }
 };
}
