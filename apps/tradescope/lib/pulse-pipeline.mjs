import {runCrisisStudies} from './crisis-event-study.mjs';
import {evaluateScenarioCalibration} from './scenario-calibration.mjs';
// Local single-writer processing journal. No automatic investment actions or external delivery.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {GLOBAL_EVENT_SOURCES} from './global-event-collector.mjs';
import {localRequest,workflowBody} from './local-workflow-api.mjs';
import {compareEventOutcomes,createEarthquakeResearch} from './event-analogues.mjs';
import {assessPrecursorEvidence} from './precursor-intelligence.mjs';
import {checkAlpacaEntitlements} from './alpaca-entitlement.mjs';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const iso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const sourceIds=GLOBAL_EVENT_SOURCES.map(s=>s.id);
const eventID=x=>typeof x==='string'&&x.length<=160&&sourceIds.some(s=>x.startsWith(s+':'))&&/^[A-Za-z0-9_.:-]+$/.test(x);
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const pulseCompanies=['AAPL','MSFT','NVDA','AMZN','AMD','META','TSLA','PLTR'];
export function createPulsePipeline({filename,collector,exposureView=null,enabled=false,now=()=>new Date().toISOString(),intervalMs=60000}){
 if(!path.isAbsolute(filename)||!Number.isInteger(intervalMs)||intervalMs<60000||intervalMs>3600000)throw TypeError('Invalid pulse pipeline configuration');
 let queue=Promise.resolve(),timer=null,running=false,closed=false,lastFailure=null;
 const empty=()=>({schemaVersion:1,rules:[],notifications:[],cursors:{},lastProcessedAt:null,exposureSnapshot:null});
 const load=async()=>{try{const stat=await fs.stat(filename);if(stat.size>6000000)throw Error();const d=JSON.parse(await fs.readFile(filename,'utf8'));const {integrity,...core}=d;if(integrity!==hash(core)||core.schemaVersion!==1||!Array.isArray(core.rules)||!Array.isArray(core.notifications)||!core.cursors||typeof core.cursors!=='object'||core.rules.length>50||core.notifications.length>5000)throw Error();return core;}catch(e){if(e.code==='ENOENT')return empty();throw fail('Pulse journal cannot be verified',503);}};
 const save=async d=>{const serialized=JSON.stringify({...d,integrity:hash(d)});if(Buffer.byteLength(serialized)>6000000)throw fail('Pulse journal full; archive before continuing',409);await fs.mkdir(path.dirname(filename),{recursive:true,mode:0o700});const tmp=filename+'.'+randomUUID()+'.tmp';try{await fs.writeFile(tmp,serialized,{mode:0o600,flag:'wx',flush:true});await fs.rename(tmp,filename);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}};
 const serial=fn=>{const work=queue.then(async()=>fn(await load()));queue=work.catch(()=>{});return work;};
 const status=()=>serial(d=>({schemaVersion:1,enabled,rules:d.rules,notifications:d.notifications.slice(-100).reverse(),notificationCount:d.notifications.length,processedEventCount:Object.keys(d.cursors).length,lastProcessedAt:d.lastProcessedAt,exposureSnapshot:d.exposureSnapshot??null,lastFailure,delivery:'LOCAL_DURABLE_INBOX_ONLY'}));
 const addRule=({source,kind})=>serial(async d=>{if(!enabled)throw fail('Pulse pipeline disabled',403);if(!['ALL',...sourceIds].includes(source)||!['FIRST_CAPTURE','REVISION','ANY'].includes(kind))throw fail('Invalid rule');if(d.rules.length>=50)throw fail('Rule capacity reached',409);if(d.rules.some(r=>r.active&&r.source===source&&r.kind===kind))throw fail('Equivalent active rule already exists',409);const rule={id:randomUUID(),source,kind,createdAt:now(),active:true};d.rules.push(rule);await save(d);return rule;});
 const disableRule=id=>serial(async d=>{if(!enabled)throw fail('Pulse pipeline disabled',403);const r=d.rules.find(x=>x.id===id&&x.active);if(!r)throw fail('Active rule not found',404);r.active=false;r.disabledAt=now();await save(d);return r;});
 const tick=()=>serial(async d=>{if(!enabled||closed)return;const cutoff=now();if(!iso(cutoff))throw fail('Invalid clock',503);const snapshot=await collector.precursorEvidence({asOf:cutoff});
  if(!Array.isArray(snapshot.events)||snapshot.events.length>2000)throw fail('Invalid archive projection',503);
  const pending=[];
  for(const e of snapshot.events){if(!eventID(e.id)||!Number.isSafeInteger(e.revisionCount)||e.revisionCount<1)throw fail('Invalid event revision index',503);const previous=Object.hasOwn(d.cursors,e.id)?d.cursors[e.id]:0;if(previous>e.revisionCount)throw fail('Archive rollback detected',409);if(previous===e.revisionCount)continue;
   const detail=await collector.detail(e.id,{asOf:cutoff});if(detail.revisions.length!==e.revisionCount)throw fail('Archive revision mismatch',503);
   for(const revision of detail.revisions.slice(previous)){const at=revision.capturedAt,kind=revision.version===1?'FIRST_CAPTURE':'REVISION';if(!iso(at)||Date.parse(at)>Date.parse(cutoff)||!Number.isSafeInteger(revision.version)||revision.version<1)throw fail('Invalid revision clock',503);
    for(const rule of d.rules){if(!rule.active||Date.parse(at)<=Date.parse(rule.createdAt)||rule.source!=='ALL'&&rule.source!==e.source||rule.kind!=='ANY'&&rule.kind!==kind)continue;
     pending.push({id:hash([rule.id,e.id,revision.version]),ruleId:rule.id,eventId:e.id,source:e.source,kind,version:revision.version,capturedAt:at,processedAt:cutoff,title:String(revision.event?.title??'Captured event').slice(0,200)});
    }
   }
   d.cursors[e.id]=e.revisionCount;
  }
  if(d.notifications.length+pending.length>5000)throw fail('Pulse notification capacity reached; cursor not committed',409);
  d.notifications.push(...pending);
  // Persist only exact archived event-linked candidate paths; never promote a graph edge to verified impact.
  if(exposureView){try{const graph=await exposureView({asOf:cutoff});if(!Array.isArray(graph.paths))throw Error();const eligible=graph.paths.filter(p=>typeof p.originNodeId==='string'&&p.originNodeId.startsWith('event:')&&Object.hasOwn(d.cursors,p.originNodeId.slice(6)));d.exposureSnapshot={asOf:cutoff,status:'CAPTURED_CANDIDATES_ONLY',paths:eligible.slice(0,50).map(p=>({id:String(p.id).slice(0,80),eventId:p.originNodeId.slice(6),siteId:p.siteNodeId??null,issuerId:p.issuerNodeId??null,openProofGates:Array.isArray(p.openProofGates)?p.openProofGates.slice(0,15):[],linkStatus:p.linkStatus??null})),partial:eligible.length>50,verifiedCausality:false};}catch{d.exposureSnapshot={asOf:cutoff,status:'UNAVAILABLE',paths:[],partial:true,verifiedCausality:false};}}
  d.lastProcessedAt=cutoff;await save(d);lastFailure=null;
 }).catch(e=>{lastFailure=e.status===409?'CAPACITY_OR_ARCHIVE_CONFLICT':'PROCESSING_UNAVAILABLE';throw e;});
 const schedule=()=>{if(running||closed)return;running=true;void tick().catch(()=>{}).finally(()=>{running=false;});};
 const start=()=>{if(!enabled||timer||closed)return;timer=setInterval(schedule,intervalMs);timer.unref?.();schedule();};
 const close=async()=>{closed=true;if(timer)clearInterval(timer);await queue;};
 return {status,addRule,disableRule,tick,start,close};
}
export async function historicalPulseStudy({collector,sources,eventId,symbol,now=()=>Date.now()}){
 if(!eventID(eventId)||!pulseCompanies.includes(symbol))throw fail('Choose captured official event and supported company');
 const event=await collector.detail(eventId),clock=now(),first=event.firstObservedAt;
 if(!iso(first)||Date.parse(first)>clock||Date.parse(first)<Date.UTC(2016,0,20))throw fail('Captured observation is outside supported market history');
 // Use the first local observation, not the event occurrence time or a later revised narrative.
 const start=new Date(Date.parse(first)-15*86400000).toISOString().slice(0,10),end=new Date(Math.min(clock,Date.parse(first)+45*86400000)).toISOString().slice(0,10);
 const [stock,benchmark]=await Promise.all([symbol,'SPY'].map(s=>sources.researchBars(s,{start,end,feed:'iex',adjustment:'split'})));
 const valid=(v,s)=>v?.symbol===s&&v.source==='ALPACA_IEX'&&v.feed==='iex'&&v.adjustment==='split'&&v.hasMore===false&&v.partialHistory===false&&Array.isArray(v.bars);
 if(!valid(stock,symbol)||!valid(benchmark,'SPY'))throw fail('Complete comparable licensed market bars required',503);
 return {schemaVersion:1,symbol,eventId,knowledgeAnchor:first,source:'ALPACA_IEX',adjustment:'split',retrievedAt:stock.fetchedAt,study:compareEventOutcomes(first,stock.bars,benchmark.bars,{now:clock})};
}
export async function precursorReplay({collector,asOf,windows=12}){
 if(!iso(asOf)||!Number.isInteger(windows)||windows<1||windows>24||Date.parse(asOf)>Date.now())throw fail('Choose nonfuture cutoff and 1–24 windows');
 const end=Math.floor(Date.parse(asOf)/21600000)*21600000,rows=[];
 for(let i=windows-1;i>=0;i--){const cutoff=new Date(end-i*21600000).toISOString();const evidence=await collector.precursorEvidence({asOf:cutoff});const result=assessPrecursorEvidence({evidence,asOf:cutoff});for(const r of result.evaluations)rows.push({cutoff,source:r.source,eligible:r.eligible,status:r.status,count:r.eligible?r.counts.current:null});}
 return {schemaVersion:1,rows,eligible:rows.filter(r=>r.eligible).length,thresholdHits:rows.filter(r=>r.eligible&&r.status==='INVESTIGATE_OBSERVED_ACTIVITY').length,precision:null,recall:null,calibratedProbability:null,note:'Historical as-of replay of activity heuristic, not labeled downstream outcomes.'};
}
// Only prospectively registered, independently verified outcomes can qualify a calibration dataset.
export async function calibrationReadiness(validation){
 try{const d=await validation.datasetRows({});const rows=Array.isArray(d.rows)?d.rows:[];const verified=rows.filter(r=>r.groundTruthVerified===true&&r.reviewerIdentityVerified===true&&r.sourceDocumentSemanticsVerified===true&&iso(r.registeredAt)&&iso(r.horizonEndsAt)&&iso(r.reviewCompletedAt)&&Date.parse(r.registeredAt)<Date.parse(r.horizonEndsAt)&&Date.parse(r.horizonEndsAt)<=Date.parse(r.reviewCompletedAt));return {status:verified.length?"ABSTAIN_INDEPENDENT_HOLDOUT_REQUIRED":"ABSTAIN_UNVERIFIED_OUTCOMES",registeredRows:rows.length,verifiedRows:verified.length,holdout:evaluateScenarioCalibration(rows),probability:null,reason:"Prospective probability records, independent chronology, calibration and holdout qualification required."};}catch{return {status:"ABSTAIN_DATASET_UNAVAILABLE",registeredRows:null,verifiedRows:null,probability:null};}
}
export function createPulsePhase2Api({host,pipeline,collector,sources,desk,validation,earthquakes=createEarthquakeResearch(),entitlements=checkAlpacaEntitlements,providerProbe=null,longHistory=null,marketEnabled=false}){
 const prefix='/api/v1/local/pulse/';let busy=false;
 return async(req,res,u)=>{if(!u.pathname.startsWith(prefix))return false;let code=200,data;
  try{localRequest(req,host);const route=u.pathname.slice(prefix.length);
   if(req.method==='GET'&&!u.search&&route==='status')data={schemaVersion:1,pipeline:await pipeline.status(),providers:await collector.status(),agent:{enabled:desk.config().enabled,localModelEnabled:desk.config().localModel?.enabled===true},marketEnabled,calibration:await calibrationReadiness(validation),validation:await validation.report()};
   else if(req.method==='POST'&&!u.search){const b=await workflowBody(req);if(busy)throw fail('Another pulse operation is running',429);busy=true;
    try{
     if(route==='rule'&&Object.keys(b).every(k=>['source','kind'].includes(k)))data=await pipeline.addRule(b);
     else if(route==='disable-rule'&&typeof b.id==='string'&&Object.keys(b).length===1)data=await pipeline.disableRule(b.id);
     else if(route==='briefing'&&Object.keys(b).every(k=>['eventId','asOf','mode'].includes(k))&&eventID(b.eventId))data=await desk.run(b);
     else if(route==='study'&&marketEnabled&&Object.keys(b).every(k=>['eventId','symbol'].includes(k)))data=await historicalPulseStudy({collector,sources,...b});
     else if(route==='precursor-replay'&&Object.keys(b).every(k=>['asOf','windows'].includes(k)))data=await precursorReplay({collector,...b});
     else if(route==='analogues'&&Object.keys(b).length===1&&eventID(b.eventId)&&b.eventId.startsWith('USGS:')){await collector.detail(b.eventId);data=await earthquakes.findAnalogues({eventId:b.eventId.slice(5),limit:5});}
     else if(route==='crisis-studies'&&marketEnabled&&Object.keys(b).length===0)data=await runCrisisStudies({sources,longHistory});
     else if(route==='gdelt-probe'&&providerProbe&&Object.keys(b).length===0)data=await providerProbe('gdelt');
     else if(route==='entitlements'&&marketEnabled&&Object.keys(b).length===0)data=await entitlements();
     else throw fail('Unsupported or disabled pulse operation',400);
    }finally{busy=false;}
   }else throw fail('Unknown pulse operation',404);
  }catch(e){code=[400,403,404,409,413,415,429,503,504].includes(e.status)?e.status:503;data={error:code===503?'Pulse source or journal unavailable':e.message};}
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));return true;
 };
}
