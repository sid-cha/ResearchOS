import {mboExperimentIdentity} from './mbo-experiment-contract.mjs';
import {createHash} from 'node:crypto';

const scopeId=/^[a-z0-9][a-z0-9-]{0,63}$/;
const fingerprint=/^[a-f0-9]{64}$/;
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const isTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const text=(value,max)=>typeof value==='string'&&Boolean(value.trim())&&value.length<=max;

export async function prepareResearchRunSchema(pool){
 await pool.query(`
 CREATE TABLE IF NOT EXISTS researchos_run_registry (
  workspace text NOT NULL,owner_id text NOT NULL,id text NOT NULL,kind text NOT NULL,
  as_of timestamptz NOT NULL, document text NOT NULL, PRIMARY KEY(workspace,owner_id,id)
 );
 CREATE TABLE IF NOT EXISTS researchos_run_reviews (
  workspace text NOT NULL,owner_id text NOT NULL,run_id text NOT NULL,review_id text NOT NULL,
  document text NOT NULL,digest text NOT NULL, PRIMARY KEY(workspace,owner_id,run_id,review_id),
  FOREIGN KEY(workspace,owner_id,run_id) REFERENCES researchos_run_registry(workspace,owner_id,id)
 );
 `);
}

function reportIdentity(report){
 if(report?.kind==='private-itch-partition-study'){
  const {evidenceSha256,...body}=report;
  if(!Array.isArray(body.sessions)||!fingerprint.test(evidenceSha256??'')||sha(body)!==evidenceSha256)throw fail('Study evidence checksum differs');
  return {kind:'event-execution-study',inputSha256:evidenceSha256,methodVersion:'partition-study-v1',
   result:{status:report.status,training:report.training,holdout:report.holdout}};
 }
 if(report?.kind==='hypothetical-mbo-scenario'){
  const experiment=report.experiment;
  if(!fingerprint.test(experiment?.inputSha256??'')||!text(experiment.methodVersion,100))throw fail('Replay has no input fingerprint');
  const {initialCashTicks,orders,schedule,passive}=report;
  const expected=mboExperimentIdentity({kind:report.kind,manifest:report.manifest,throughSequence:report.throughSequence,
   methodVersion:experiment.methodVersion,frame:experiment.engine?{engineVersion:experiment.engine.version}:null,
   inputs:{initialCashTicks,orders,...(schedule?{schedule}:{}),...(passive?{passiveOrder:passive.settings}:{})}});
  if(expected.inputSha256!==experiment.inputSha256)throw fail('Replay input fingerprint differs');
  return {kind:'replay',inputSha256:experiment.inputSha256,methodVersion:experiment.methodVersion,
   engine:experiment.engine??null,result:{throughSequence:report.throughSequence,pnlTicks:report.pnlTicks}};
 }
 if(['strategy','stress','event-study'].includes(report?.study)&&report.status==='available'&&
    fingerprint.test(report.inputSha256??'')&&text(report.methodVersion,100)){
  const value=report.study==='strategy'?report.net?.totalReturn:report.portfolioReturn;
  return {kind:report.study,inputSha256:report.inputSha256,methodVersion:report.methodVersion,
   result:report.study==='event-study'?{status:report.status}:{return:Number.isFinite(value)?value:null}};
 }
 throw fail('Provide a supported Quant Lab, replay or partition study report');
}

export function createResearchRunRegistry(pool,archive,{workspaceId,ownerId}){
 const keys=[workspaceId,ownerId],where='workspace=$1 AND owner_id=$2';
 if(!keys.every(value=>typeof value==='string'&&scopeId.test(value)))throw fail('Invalid run workspace or owner');
 function decode(row,id){
  const document=JSON.parse(row.document);
  if(sha(document)!==id)throw fail('Research run integrity failed',503);
  return {id,...document};
 }
 async function get(id){
  if(!fingerprint.test(id??''))throw fail('Invalid research run ID');
  const {rows}=await pool.query('SELECT document FROM researchos_run_registry WHERE '+where+' AND id=$3',[...keys,id]);
  if(!rows.length)throw fail('Research run missing',404);
  return decode(rows[0],id);
 }
 return {
  get,
  async list(kind='',caseFilter=''){
   if(kind&&!['replay','strategy','stress','event-study','event-execution-study'].includes(kind))throw fail('Invalid research run type');
   const {rows}=await pool.query('SELECT id,document FROM researchos_run_registry WHERE '+where+
    " AND ($3='' OR kind=$3) AND ($4='' OR EXISTS (SELECT 1 FROM jsonb_array_elements(document::jsonb->'evidence') link WHERE link->>'caseId'=$4)) ORDER BY as_of DESC,id LIMIT 50",[...keys,kind,caseFilter]);
   return rows.map(row=>decode(row,row.id));
  },
  async register({name,asOf,report,evidence=[]}={}){
   if(!text(name,160)||!isTime(asOf)||!Array.isArray(evidence)||evidence.length>20)throw fail('Invalid research run metadata');
   const identity=reportIdentity(report);
   const links=[];
   const seen=new Set();
   for(const reference of evidence){
    const row=await archive.get(reference?.caseId,reference?.caseRevision,reference?.ordinal);
    if(row.fingerprint!==reference?.fingerprint||seen.has(row.fingerprint))throw fail('Invalid or duplicate evidence reference');
    seen.add(row.fingerprint);
    links.push({caseId:row.caseId,caseRevision:row.caseRevision,ordinal:row.ordinal,
     fingerprint:row.fingerprint,availableAt:row.availableAt});
   }
   const record={schemaVersion:1,name,asOf,...identity,reportSha256:sha(report),evidence:links};
   const id=sha(record);
   await pool.query('INSERT INTO researchos_run_registry VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
    [...keys,id,identity.kind,asOf,JSON.stringify(record)]);
   return get(id);
  },
  async review(id){
   const {evidence,asOf}=await get(id);
   const checks=[];
   for(const link of evidence){
    const row=await archive.get(link.caseId,link.caseRevision,link.ordinal);
    checks.push({fingerprint:link.fingerprint,integrity:row.fingerprint===link.fingerprint,
     availableAtCutoff:row.availableAt===link.availableAt&&row.availableAt<=asOf});
   }
   const status=checks.length&&checks.every(row=>row.integrity&&row.availableAtCutoff)?'evidence-checks-passed':'needs-review';
   const review={schemaVersion:1,runId:id,asOf,status,checks};
   return {...review,reviewId:sha(review)};
  },
  async decide(id,reviewId,disposition,note){
   if(!['accept-for-research','reject'].includes(disposition)||!text(note,500))throw fail('A valid research disposition and note are required');
   const review=await this.review(id);
   if(review.reviewId!==reviewId)throw fail('Review changed since approval',409);
   const document={review,disposition,note:note.trim()};
   const serialized=JSON.stringify(document),digest=sha(document);
   const result=await pool.query(`INSERT INTO researchos_run_reviews VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT(workspace,owner_id,run_id,review_id) DO UPDATE SET digest=EXCLUDED.digest
    WHERE researchos_run_reviews.digest=EXCLUDED.digest RETURNING digest`,[...keys,id,reviewId,serialized,digest]);
   if(!result.rowCount)throw fail('This review already has a different decision',409);
   return {...document,sha256:digest};
  },
  async decisions(id){
   await get(id);
   const {rows}=await pool.query('SELECT document,digest FROM researchos_run_reviews WHERE '+where+' AND run_id=$3 ORDER BY review_id',[...keys,id]);
   return rows.map(row=>{
    const document=JSON.parse(row.document);
    if(sha(document)!==row.digest)throw fail('Run decision integrity failed',503);
    return {...document,sha256:row.digest};
   });
  }
 };
}
