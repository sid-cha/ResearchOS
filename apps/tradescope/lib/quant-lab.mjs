import {fileURLToPath} from 'node:url';
import {evaluateWithPython} from './portfolio-risk-api.mjs';
import {IAN_STUDY_EVENTS} from './hurricane-ian.mjs';

import {SAVED_QUANT_MODES} from './quant-runs.mjs';
import {POTASH_EVENTS} from './potash-case.mjs';

const SCRIPT=fileURLToPath(new URL('../../ml/quant_lab.py',import.meta.url));
const SYMBOL=/^[A-Z][A-Z0-9.-]{0,11}$/;
const CAPTURED=/^(?:USGS|NASA_EONET|FAA_NAS_STATUS):[A-Za-z0-9_.:-]{1,145}$/;
const UTC=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const DAY=86400000;
const east=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const addDays=(day,n)=>new Date(Date.parse(day)+n*DAY).toISOString().slice(0,10);
const failure=(message,status=400)=>Object.assign(new Error(message),{status});
const dayValid=day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&addDays(day,0)===day;

const CASES=Object.freeze([
 {id:'svb-fdic',name:'Silicon Valley Bank closure',group:'Bank failures',episode:'svb',
  anchor:'2023-03-10T16:15:00Z',precision:'occurrence',source:'FDIC',
  url:'https://www.fdic.gov/news/speeches/2023/spmar2923.html',symbol:'KRE',benchmark:'SPY'},
 {id:'svb-fed',name:'Federal Reserve emergency bank funding',group:'Bank failures',episode:'svb',
  anchor:'2023-03-12T22:15:00Z',precision:'release',source:'Federal Reserve',
  url:'https://www.federalreserve.gov/newsevents/pressreleases/monetary20230312a.htm',symbol:'KRE',benchmark:'SPY'},
 {id:'first-republic',name:'First Republic Bank closure',group:'Bank failures',episode:'first-republic',
  anchor:'2023-05-01',precision:'date',source:'FDIC',url:'https://www.fdic.gov/bank-failures/failed-bank-list',symbol:'KRE',benchmark:'SPY'},
 ...IAN_STUDY_EVENTS,
 ...POTASH_EVENTS,
 {id:'fomc-2023-03',name:'March 2023 FOMC decision',group:'FOMC decisions',episode:'fomc-2023-03',
  anchor:'2023-03-22T18:00:00Z',precision:'release',source:'Federal Reserve',
  url:'https://www.federalreserve.gov/newsevents/pressreleases/monetary20230322a.htm',symbol:'TLT',benchmark:'SPY'},
 {id:'fomc-2024-09',name:'September 2024 FOMC decision',group:'FOMC decisions',episode:'fomc-2024-09',
  anchor:'2024-09-18T18:00:00Z',precision:'release',source:'Federal Reserve',
  url:'https://www.federalreserve.gov/newsevents/pressreleases/monetary20240918a.htm',symbol:'TLT',benchmark:'SPY'},
 {id:'enso-2023-06',name:'June 2023 ENSO outlook',group:'Climate outlooks',episode:'enso-2023-06',
  anchor:'2023-06-08',precision:'date',source:'NOAA Climate Prediction Center',
  url:'https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_disc_jun2023/ensodisc.shtml',symbol:'XLB',benchmark:'SPY'},
 {id:'wasde-2024-05',name:'May 2024 crop supply and demand release',group:'Crop outlooks',episode:'wasde-2024-05',
  anchor:'2024-05-10',precision:'date',source:'USDA WASDE',
  url:'https://esmis.nal.usda.gov/sites/default/release-files/3t945q76s/mp48v3615/cz30rh065/wasde0524.pdf',symbol:'XLB',benchmark:'SPY'}
]);
const caseById=new Map(CASES.map(item=>[item.id,item]));
const fields={
 'event-study':['caseId','eventId','cutoff','symbol','benchmark','actual','expectation','expectedAt','consensusSource'],
 stress:['caseId','eventId','cutoff','weights','horizon','lossLimit','shocks','returnBasis','baseCurrency'],
 factors:['asOf','weights','benchmark','sector','factorCsv','momentumCsv'],
 allocation:['asOf','weights','maxWeight','turnoverLimit','costBps','holdoutSessions'],
 strategy:['asOf','symbol','costBps','momentumSessions','reversionZ','includeRobustness','bootstrapBlockSessions','bootstrapSeed'],
 volatility:['asOf','symbol'],
 pairs:['asOf','symbol','benchmark','costBps','borrowBps'],
 options:['spot','strike','days','rate','volatility','dividend','right','style','bid','ask'],
 rates:['asOf','face','coupon','years','yield','shockBps']
};
const bounds=(v,lo,hi,label)=>{
 if(!Number.isFinite(v)||v<lo||v>hi)throw failure(label);
 return v;
};
function normSymbol(v){
 if(typeof v!=='string'||!SYMBOL.test(v))throw failure('Enter a valid registered symbol or supported ETF');
 return v;
}
function weightsOf(weights){
 const entries=weights&&typeof weights==='object'&&!Array.isArray(weights)?Object.entries(weights).sort(([a],[b])=>a.localeCompare(b)):[];
 if(entries.length<1||entries.length>8||entries.some(([s,v])=>!SYMBOL.test(s)||!Number.isFinite(v)||v<=0||v>1)||
    Math.abs(entries.reduce((sum,[,v])=>sum+v,0)-1)>1e-9)throw failure('Enter up to eight unique positions with positive weights totaling 100%');
 return Object.fromEntries(entries);
}
async function readBody(req){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw failure('Send a JSON research request',415);
 const chunks=[];let size=0;
 for await(const part of req.iterator({destroyOnReturn:false})){
  size+=part.length;
  if(size>131072){req.resume();throw failure('Research request is too large',413);}
  chunks.push(part);
 }
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw failure('Invalid JSON research request');}
}
async function selectCase(body,detail,macroRelease){
 if(!body.eventId){
  if(typeof body.caseId==='string'&&/^cpi-\d{4}-\d{2}-\d{2}$/.test(body.caseId)&&macroRelease)
   return macroRelease(body.caseId.slice(4));
  const registered=caseById.get(body.caseId);
  if(!registered)throw failure('Choose a sourced research event');
  return registered;
 }
 if(typeof body.eventId!=='string'||!CAPTURED.test(body.eventId))throw failure('Choose a captured event');
 const cutoff=body.cutoff||null;
 if(cutoff&&(typeof cutoff!=='string'||!UTC.test(cutoff)||!Number.isFinite(Date.parse(cutoff))))throw failure('Use a full UTC cutoff');
 const result=await detail(body.eventId,{asOf:cutoff});
 const entry=result.revisions.at(-1);
 return {id:result.id,name:entry.event.title,source:result.source,url:entry.event.sourceUrl,
  anchor:result.firstObservedAt,precision:'local_capture',group:'Captured source events',episode:result.id,
  sourceEventTime:entry.event.eventTime,revision:entry.version,revisionCapturedAt:entry.capturedAt,cutoff};
}
function checkManualShocks(shocks,weights){
 const entries=shocks&&typeof shocks==='object'&&!Array.isArray(shocks)?Object.entries(shocks):[];
 if(entries.length!==Object.keys(weights).length||entries.some(([s,v])=>!Object.hasOwn(weights,s)||!Number.isFinite(v)||v < -1||v>10))
  throw failure('Enter one shock return for each holding. Returns may range from −100% to +1,000%.');
 return Object.fromEntries(entries);
}
async function inputs(body,{detail,macroRelease,today}){
 if(!body||!Object.hasOwn(fields,body.mode)||Object.keys(body).some(key=>key!=='mode'&&key!=='saveLabel'&&!fields[body.mode].includes(key)))throw failure('Unsupported research tool or request fields');
 const mode=body.mode;
 if(body.saveLabel!==undefined&&(!SAVED_QUANT_MODES.has(mode)||typeof body.saveLabel!=='string'||
   !body.saveLabel.trim()||body.saveLabel.length>100))throw failure('Use a saved run name of up to 100 characters');
 if(mode==='options'){
  const {right,style}=body;
  if(!['call','put'].includes(right)||!['european','american'].includes(style))throw failure('Choose a supported option contract style and right');
  const bid=body.bid==null?null:bounds(body.bid,0,1e8,'Use a nonnegative option bid');
  const ask=body.ask==null?null:bounds(body.ask,0,1e8,'Use a nonnegative option ask');
  if((bid===null)!==(ask===null)||bid!==null&&bid>ask)throw failure('Enter both bid and ask. Ask must be at or above bid.');
  return {mode,right,style,bid,ask,spot:bounds(body.spot,.01,1e7,'Choose a positive spot price'),
   strike:bounds(body.strike,.01,1e7,'Choose a positive strike'),days:bounds(body.days,1,3650,'Choose 1–3,650 calendar days'),
   rate:bounds(body.rate,-.1,.5,'Rate must be between −10% and 50%'),dividend:bounds(body.dividend,0,.5,'Dividend yield must be between 0% and 50%'),
   volatility:bounds(body.volatility,.01,5,'Volatility must be between 1% and 500%')};
 }
 if(mode==='event-study'||mode==='stress'){
  const weights=mode==='stress'?weightsOf(body.weights):undefined;
  if(mode==='stress'){
   if(!['price','total'].includes(body.returnBasis??'price')||!['USD','EUR','GBP'].includes(body.baseCurrency??'USD'))
    throw failure('Choose a supported return basis and base currency');
   if(![1,5,20].includes(body.horizon))throw failure('Choose a 1, 5 or 20 session replay horizon');
   const limit=bounds(body.lossLimit,.001,1,'Loss limit must be between 0.1% and 100%');
   if(body.shocks!=null&&(body.baseCurrency??'USD')!=='USD')throw failure('Custom shocks are defined in USD');
   if(body.shocks!=null)return {mode,weights,horizon:body.horizon,lossLimit:limit,shocks:checkManualShocks(body.shocks,weights)};
  }
  const event=await selectCase(body,detail,macroRelease);
  const eventDay=event.anchor.length===10?event.anchor:east.format(new Date(event.anchor));
  if(!dayValid(eventDay)||eventDay<'2016-01-01'||eventDay>today)throw failure('Event date is outside market coverage');
  const outcomeEnd=addDays(eventDay,35);
  const through=outcomeEnd<today?outcomeEnd:addDays(today,-1);
  if(mode==='stress')return {mode,event,weights,through,horizon:body.horizon,lossLimit:body.lossLimit,returnBasis:body.returnBasis??'price',baseCurrency:body.baseCurrency??'USD',symbols:Object.keys(weights)};
  const symbol=normSymbol(body.symbol||event.symbol),benchmark=normSymbol(body.benchmark||event.benchmark);
  if(symbol===benchmark)throw failure('Choose distinct subject and benchmark symbols');
  const matches=CASES.filter(candidate=>candidate.group===event.group&&candidate.episode!==event.episode&&
    candidate.anchor.slice(0,10)<eventDay);
  const overlapping=CASES.filter(candidate=>candidate.id!==event.id&&
   (candidate.episode===event.episode||Math.abs(Date.parse(candidate.anchor)-Date.parse(event.anchor))<=7*DAY));
  let surprise=event.surprise??null;
  if(body.actual!=null||body.expectation!=null||body.expectedAt||body.consensusSource){
   if(event.precision!=='release'||!UTC.test(body.expectedAt||'')||!Number.isFinite(Date.parse(body.expectedAt))||
      Date.parse(body.expectedAt)>=Date.parse(event.anchor))throw failure('A surprise needs a timestamped expectation before the documented release');
   if(typeof body.consensusSource!=='string'||!body.consensusSource.trim()||body.consensusSource.length>200)
    throw failure('Enter the source of the submitted release and expectation');
   surprise={actual:bounds(body.actual,-1e9,1e9,'Enter the reported value'),expectation:bounds(body.expectation,-1e9,1e9,'Enter the pre-release expectation'),
    expectedAt:body.expectedAt,source:body.consensusSource.trim(),verification:'user-supplied'};
  }
  return {mode,event,through,symbols:[symbol,benchmark],matches,overlapping,surprise};
 }
 const asOf=body.asOf||addDays(today,-1);
 if(!dayValid(asOf)||asOf<'2016-01-01'||asOf>=today)throw failure('Use a completed U.S. Eastern date from 2016 through yesterday');
 if(mode==='rates'){
  if(!Number.isInteger(body.years))throw failure('Use whole years to maturity');
  return {mode,asOf,face:bounds(body.face,1,1e9,'Choose a positive face value'),coupon:bounds(body.coupon,0,.5,'Use a coupon from 0% to 50%'),
   years:bounds(body.years,1,50,'Choose 1–50 years'),yield:bounds(body.yield,-.1,.5,'Yield must be between −10% and 50%'),
   shockBps:bounds(body.shockBps,-1000,1000,'Use a shock from −1000 to +1000 bps')};
 }
 if(mode==='factors'||mode==='allocation'){
  const weights=weightsOf(body.weights);
  if(mode==='allocation'){
   if(body.holdoutSessions!==undefined&&(!Number.isInteger(body.holdoutSessions)||
      body.holdoutSessions<0||body.holdoutSessions>120||body.holdoutSessions===1)){
    throw failure('Choose zero or 2–120 allocation holdout sessions');
   }
   return {mode,through:asOf,weights,symbols:Object.keys(weights),
   ...(body.holdoutSessions?{holdoutSessions:body.holdoutSessions}:{}),
   maxWeight:bounds(body.maxWeight,.05,1,'Maximum weight must be between 5% and 100%'),
   turnoverLimit:bounds(body.turnoverLimit,0,1,'Turnover limit must be between 0% and 100%'),
   costBps:bounds(body.costBps,0,1000,'One-way cost must be between 0 and 1000 bps')};
  }
  if(body.factorCsv!=null){
   if(typeof body.factorCsv!=='string'||body.factorCsv.length<20||body.factorCsv.length>85000||
      body.momentumCsv!=null&&(typeof body.momentumCsv!=='string'||body.momentumCsv.length>25000))
    throw failure('Upload bounded daily Fama–French and optional momentum CSV observations');
   return {mode,through:asOf,weights,symbols:Object.keys(weights),factorCsv:body.factorCsv,momentumCsv:body.momentumCsv||null};
  }
  if(body.momentumCsv!=null)throw failure('Upload the daily five-factor file before momentum');
  const benchmark=normSymbol(body.benchmark),sector=body.sector?normSymbol(body.sector):null;
  if(benchmark===sector)throw failure('Choose distinct market and sector factors');
  return {mode,through:asOf,weights,benchmark,sector,symbols:[...new Set([...Object.keys(weights),benchmark,...(sector?[sector]:[])])]};
 }
 const symbol=normSymbol(body.symbol);
 if(mode==='volatility')return {mode,through:asOf,symbols:[symbol]};
 const costBps=bounds(body.costBps,0,1000,'One-way cost must be between 0 and 1000 bps');
 if(mode==='strategy'){
  const report={mode,through:asOf,symbols:[symbol],costBps};
  if(Object.hasOwn(body,'momentumSessions')){
   const sessions=bounds(body.momentumSessions,2,100,'Momentum window must be 2–100 sessions');
   if(!Number.isInteger(sessions))throw failure('Momentum window must be a whole number of sessions');
   report.momentumSessions=sessions;
  }
  if(Object.hasOwn(body,'reversionZ'))report.reversionZ=bounds(body.reversionZ,0.25,4,'Reversion threshold must be 0.25–4');
  if(body.includeRobustness===true){
   const block=body.bootstrapBlockSessions??5,seed=body.bootstrapSeed??42;
   if(!Number.isInteger(block)||block<1||block>20||!Number.isInteger(seed)||seed<0||seed>4294967295)
    throw failure('Use 1–20 bootstrap sessions and an unsigned 32-bit seed');
   Object.assign(report,{includeRobustness:true,bootstrapBlockSessions:block,bootstrapSeed:seed});
  }else if(body.includeRobustness!==undefined&&body.includeRobustness!==false||
    Object.hasOwn(body,'bootstrapBlockSessions')||Object.hasOwn(body,'bootstrapSeed')){
   throw failure('Enable robustness analysis before supplying bootstrap settings');
  }
  return report;
 }
 const benchmark=normSymbol(body.benchmark);
 if(benchmark===symbol)throw failure('Choose distinct symbols for the two legs');
 return {mode,through:asOf,symbols:[symbol,benchmark],costBps,
  borrowBps:bounds(body.borrowBps,0,10000,'Annual borrow cost must be between 0 and 10,000 bps')};
}

export function createQuantLabApi({series,detail,macro,macroRelease,fx,savedRuns,now=()=>new Date(),evaluate=request=>
 evaluateWithPython(request,{script:SCRIPT,label:'Quant research',maxOutput:196608})}={}){
 let active=0;
 return async(req,res,url)=>{
  if(!url.pathname.startsWith('/api/quant-lab/'))return false;
  const reply=(status,data)=>{
   if(res.destroyed)return;
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(JSON.stringify(data));
  };
  try{
   if(url.pathname==='/api/quant-lab/saved'&&req.method==='GET'){
    if(!savedRuns)throw failure('Saved studies are available on the local backend',503);
    const query=url.searchParams;
    if(query.size!==1||(!query.has('mode')&&!query.has('id')))throw failure('Specify one saved study ID or mode');
    reply(200,query.has('id')?await savedRuns.get(query.get('id')):{runs:await savedRuns.list(query.get('mode'))});return true;
   }
   if(url.searchParams.size)throw failure('Unexpected research query');
   if(url.pathname==='/api/quant-lab/catalog'&&req.method==='GET'){
    reply(200,{schemaVersion:1,cases:CASES,modes:Object.keys(fields),savedRunsEnabled:Boolean(savedRuns)});return true;
   }
   if(url.pathname!=='/api/quant-lab/run'||req.method!=='POST')throw failure('Research endpoint or method unavailable',405);
   const body=await readBody(req);
   if(body?.saveLabel!==undefined){
    if(!savedRuns)throw failure('Saved studies require the local backend',503);
    if(req.headers['sec-fetch-site']==='cross-site'||req.headers['x-tradescope-research']!=='save-study')
     throw failure('Save requires an explicit local research request',403);
   }
   if(active>=2)throw failure('Quant research is busy. Try again shortly.',429);
   active++;
   try{
    const started=performance.now();
    const request=await inputs(body,{detail,macroRelease,today:east.format(now())});
    if(request.symbols){
     const adjusted=Boolean(request.factorCsv)||request.returnBasis==='total';
     const history=await series(request.symbols,'3Y',{through:request.through,...(adjusted?{adjustment:'all'}:{})});
     if(history.hasMore)throw failure('Provider history is truncated',503);
     if(adjusted&&history.adjustment!=='ALL_CORPORATE_ACTIONS')
      throw failure('This study requires dividend- and split-adjusted market closes',502);
     request.history={requestedFrom:history.requestedFrom,fetchedAt:history.fetchedAt,source:history.source,
      feed:history.feed,adjustment:history.adjustment,prices:Object.fromEntries(request.symbols.map(symbol=>
       [symbol,(history.values[symbol]?.bars||[]).map(({date,close})=>[date,close])]))};
    }
    if(request.baseCurrency&&request.baseCurrency!=='USD'){
     if(!fx)throw failure('FX provider unavailable',503);
     request.fx=await fx(request.baseCurrency,request.event.anchor.slice(0,10),request.through);
    }
    if(request.mode==='rates'&&macro){
     const latest=east.format(now()),years=Math.min(10,Math.max(1,new Date(latest).getUTCFullYear()-new Date(request.asOf).getUTCFullYear()+1));
     const seriesIds=['DGS2','DGS10'];
     const paths=await Promise.allSettled(seriesIds.map(id=>macro(id,years)));
     const eligible=paths.map(result=>result.status==='fulfilled'?result.value.history.filter(row=>row.date<=request.asOf):[]);
     const common=new Set(eligible[0].map(row=>row.date));
     const date=eligible[1].filter(row=>common.has(row.date)).at(-1)?.date;
     request.curve=date?{date,source:'FRED Treasury constant maturity · current series revision',
      twoYear:eligible[0].find(row=>row.date===date).value,tenYear:eligible[1].find(row=>row.date===date).value}:null;
    }
    const ready=performance.now(),result=await evaluate(request);
    const report={...result,timing:{dataMs:Math.round(ready-started),calculationMs:Math.round(performance.now()-ready)}};
    if(body.saveLabel&&report.status==='available')report.savedRun=await savedRuns.append(body.saveLabel,report);
    reply(200,report);
   }finally{active--;}
  }catch(error){
   const status=[400,403,404,405,413,415,422,429,502,503,504].includes(error?.status)?error.status:502;
   reply(status,{error:error?.status===status?error.message:'Quant research unavailable'});
  }
  return true;
 };
}
