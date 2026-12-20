import {localRequest} from './local-workflow-api.mjs';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const utc=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x.replace(/(?<=:\d\d)Z$/,'.000Z');
const link=x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}};
export async function researchRadar({globalEvents,corporatePrecursor,mechanismRadar,climateNumeric,asOf,now=new Date().toISOString()}){
 const cutoff=asOf||now;
 if(!utc(cutoff)||Date.parse(cutoff)>Date.parse(now))throw fail('Choose a nonfuture UTC cutoff');
 const t=new Date(cutoff).toISOString(),sources=[
  ['official-events',()=>globalEvents.list({asOf:t,limit:100}),d=>d.events.map(e=>({id:e.id,provider:e.source,title:e.title,category:e.family,observed:e.firstObservedAt,revisionAt:e.lastRevisionCapturedAt,url:e.sourceUrl,status:'OFFICIAL_SOURCE_OBSERVATION',location:Array.isArray(e.location)&&e.location.length===2&&e.location.every(Number.isFinite)&&Math.abs(e.location[0])<=180&&Math.abs(e.location[1])<=90?e.location:null,eventTime:utc(e.eventTime)&&Date.parse(e.eventTime)<=Date.parse(t)?e.eventTime:null})),d=>d.isPartial],
  ['corporate',()=>corporatePrecursor.view({asOf:t}),d=>d.items.map(e=>({id:e.symbol+'|'+e.id,provider:e.source,title:e.headline,category:e.categories.join(', ')||'corporate',observed:e.localFirstObservedAt,revisionAt:e.localLastObservedAt,url:e.url,status:e.sourceClaimStatus,symbol:e.symbol}))],
  ['mechanisms',()=>mechanismRadar.view({asOf:t}),d=>d.results.flatMap(g=>g.observations.map(e=>({id:g.id+'|'+e.id,provider:e.provider,title:e.title||e.label||g.title,category:g.id,observed:e.localFirstSeenAt,url:e.sourceUrl,status:'MECHANISM_LEAD_ONLY'})))],
  ['climate',()=>climateNumeric.view({asOf:t}),d=>d.metrics.map(e=>({id:e.metricId,provider:'NUMERIC_CLIMATE',title:e.label,category:e.signal,observed:e.capturedAt,url:e.sourceUrl,status:'CLIMATE_CAPTURE_ONLY'}))]
 ];
 const settled=await Promise.allSettled(sources.map(async ([name,get,project,partial])=>{
  const raw=await get(),rows=project(raw),map=new Map();let rejected=0;
  for(const r of rows){
   if(!r.id||!r.title||!utc(r.observed)||Date.parse(r.observed)>Date.parse(t)||r.revisionAt&&(!utc(r.revisionAt)||Date.parse(r.revisionAt)>Date.parse(t))){rejected++;continue;}
   const key=name+'|'+r.provider+'|'+r.id,previous=map.get(key);
   if(!previous||Date.parse(r.observed)<Date.parse(previous.observed))map.set(key,{...r,id:key,url:link(r.url)});
  }
  const items=[...map.values()].sort((a,b)=>Date.parse(b.observed)-Date.parse(a.observed)||a.id.localeCompare(b.id));
  return {source:name,available:true,partial:!!partial?.(raw)||items.length>100||rejected>0,rejected,count:items.length,items:items.slice(0,100)};
 }));
 const projected=settled.map((r,i)=>r.status==='fulfilled'?r.value:{source:sources[i][0],available:false,partial:true,count:0,items:[]});
 return {schemaVersion:1,asOf:t,partial:projected.some(r=>r.partial),sources:projected.map(({items,...coverage})=>coverage),
  items:projected.flatMap(r=>r.items).sort((a,b)=>Date.parse(b.observed)-Date.parse(a.observed)||a.id.localeCompare(b.id)),
  note:'Local source observations only. Source-specific identity retained; cross-source corroboration, verified issuer exposure and forecasts are not inferred.'};
}
export function createResearchOverviewApi({host,globalEvents,corporatePrecursor,mechanismRadar,climateNumeric,dynamicExposure,validation}){
 return async(req,res,u)=>{
  const prefix='/api/v1/local/intelligence/',op=u.pathname.slice(prefix.length);
  if(!u.pathname.startsWith(prefix)||!['radar','exposure','validation'].includes(op))return false;
  let status=200,data;try{
   localRequest(req,host);if(req.method!=='GET')throw fail('Read only',405);
   const allowed=op==='radar'?['asOf']:op==='exposure'?['asOf','themeId','symbol']:[];
   if([...u.searchParams.keys()].some(k=>!allowed.includes(k)||u.searchParams.getAll(k).length!==1))throw fail('Invalid query');
   const asOf=u.searchParams.get('asOf')||null;
   if(op==='radar')data=await researchRadar({globalEvents,corporatePrecursor,mechanismRadar,climateNumeric,asOf});
   else if(op==='validation')data={schemaVersion:1,...await validation.report()};
   else {const graph=await dynamicExposure.view({asOf,themeId:u.searchParams.get('themeId')||null});const symbol=u.searchParams.get('symbol');if(symbol&&!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol))throw fail('Invalid issuer symbol');const candidates=symbol?graph.paths.filter(p=>graph.nodes.some(n=>n.id===p.issuerNodeId&&Array.isArray(n.tickers)&&n.tickers.includes(symbol))):graph.paths;const paths=candidates.slice(0,50),ids=new Set(paths.flatMap(p=>[p.originNodeId,p.siteNodeId,p.issuerNodeId]).filter(Boolean));data={schemaVersion:1,asOf:graph.asOf,metrics:graph.metrics,replayDigest:graph.replayDigest,antiAgent:graph.antiAgent,paths,nodes:(graph.nodes||[]).filter(n=>ids.has(n.id)).map(n=>({id:n.id,title:n.title,type:n.type,proofStatus:n.proofStatus})),partial:candidates.length>50,...(symbol?{symbol}: {})};}
  }catch(e){status=[400,403,405,409,503].includes(e.status)?e.status:503;data={error:status===503?'Local research archive unavailable':e.message};}
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));return true;
 };
}
