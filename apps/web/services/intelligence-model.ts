import type {PulseData,PulseEvent} from "./pulse-model.ts";
import {eventHypothesis} from "./pulse-model.ts";

type RecordValue=Record<string,unknown>;
const obj=(v:unknown):RecordValue=>v&&typeof v==="object"&&!Array.isArray(v)?v as RecordValue:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const txt=(v:unknown,n=220)=>typeof v==="string"?v.slice(0,n):"";
const count=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0?Number(v):null;
const num=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:null;
const day=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))?v:null;
const instant=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=Date.now()+10000?v:null;
export const sectorProxies=[["XLK","Technology"],["XLF","Financials"],["XLE","Energy"],["XLV","Healthcare"],["XLI","Industrials"],["XLP","Consumer staples"],["XLY","Consumer discretionary"],["XLB","Materials"],["XLU","Utilities"],["XLRE","Real estate"]] as const;
export const marketProxies=[["SPY","S&P 500"],["QQQ","Nasdaq 100"],["DIA","Dow 30"],["IWM","Russell 2000"]] as const;
export const companyProxies=[["AAPL","Apple"],["MSFT","Microsoft"],["NVDA","NVIDIA"],["AMZN","Amazon"],["AMD","AMD"],["META","Meta"],["TSLA","Tesla"],["PLTR","Palantir"]] as const;
export function normalizeHeatmap(rawSector:unknown,rawMarket:unknown,rawCompany?:unknown){
 const groups=[[sectorProxies,rawSector],[marketProxies,rawMarket],[companyProxies,rawCompany]] as const;
 return groups.flatMap(([catalog,raw])=>{
  const data=obj(raw),valid=data.source==="ALPACA_IEX"&&data.feed==="iex"&&data.adjustment==="SPLIT_ONLY_NOT_DIVIDENDS"&&data.completeCurrentSessionExcluded===true&&data.hasMore===false;
  return catalog.map(([symbol,label])=>{
   const row=obj(obj(data.values)[symbol]),asOf=valid&&row.symbol===symbol?day(row.asOf):null;
   const bars=arr(row.bars),last=obj(bars.at(-1)),previous=obj(bars.at(-2));
   const lastClose=num(last.close),priorClose=num(previous.close),previousDate=day(previous.date);
   const change=asOf&&day(last.date)===asOf&&previousDate&&previousDate<asOf&&lastClose!==null&&priorClose!==null&&lastClose>0&&priorClose>0?100*(lastClose/priorClose-1):null;
   return {symbol,label,asOf,change};
  });
 });
}
export function normalizeIntelligence({graph,precursors,atlas,validation,signals,sector,market,company,benchmark}:{graph?:unknown;precursors?:unknown;atlas?:unknown;validation?:unknown;signals?:unknown;sector?:unknown;market?:unknown;company?:unknown;benchmark?:unknown}={}){
 const g=obj(graph),validGraph=g.schemaVersion===1&&Array.isArray(g.paths),nodes=new Map(arr(g.nodes).slice(0,150).map(x=>{const n=obj(x);return [txt(n.id,180),txt(n.title)]}));
 const paths=validGraph?arr(g.paths).slice(0,50).flatMap(raw=>{const p=obj(raw),id=txt(p.id,80),originId=txt(p.originNodeId,180);return id&&originId?[{id,originId,origin:nodes.get(originId)||originId,site:nodes.get(txt(p.siteNodeId,180))||txt(p.siteNodeId,180),issuer:p.issuerNodeId?(nodes.get(txt(p.issuerNodeId,180))||txt(p.issuerNodeId,180)):null,method:txt(p.method,80),description:txt(p.methodDescription,400),linkStatus:txt(p.linkStatus,100),openGates:arr(p.openProofGates).map(v=>txt(v,100)).filter(Boolean).slice(0,15)}]:[];}):[];
 const p=obj(precursors),precursorAvailable=p.schemaVersion===1&&Array.isArray(p.evaluations);
 const early=precursorAvailable?arr(p.evaluations).slice(0,10).map(x=>{const r=obj(x),eligible=r.eligible===true;return {source:txt(r.source,60),status:eligible?txt(r.status,80):"ABSTAIN_COVERAGE",eligible,windowEnd:instant(obj(r.evaluationWindow).endAt),count:eligible?count(obj(r.counts).current):null,interpretation:txt(r.interpretation,400)};}):[];
 const a=obj(atlas),atlasAvailable=a.schemaVersion===1&&Array.isArray(a.cases);
 const cases=atlasAvailable?arr(a.cases).slice(0,25).flatMap(x=>{const c=obj(x),id=txt(c.id,100),title=txt(c.title);return /^[a-z0-9-]+$/.test(id)&&title?[{id,title,kind:txt(c.kind,40),date:day(c.anchorDate),sectors:arr(c.affectedSectors).map(x=>txt(x,80)).filter(Boolean).slice(0,12)}]:[];}):[];
 const v=obj(validation),validationAvailable=v.schemaVersion===1&&count(v.registered)!==null;
 const validationCounts=validationAvailable?{registered:count(v.registered),awaiting:count(v.awaitingTwoReviewers),disputed:count(v.disputed),agreed:count(v.agreedUnverified)}:null;
 const s=obj(signals),signalAvailable=s.schemaVersion===1&&Array.isArray(s.records);
 const alerts=signalAvailable?arr(s.records).slice(0,100).flatMap(raw=>{const r=obj(raw),observed=instant(r.observedAt),symbol=txt(r.symbol,12),id=txt(r.id,80);return observed&&id&&/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)&&["SIGNAL_CHANGE","BAR_REVISION"].includes(String(r.type))?[{id,observed,symbol,type:txt(r.type,40),signals:arr(r.signals).map(x=>txt(x,80)).filter(Boolean).slice(0,10)}]:[];}):[];
 const b=obj(obj(benchmark).validationAcceptance),benchmarkAvailable=b.schemaVersion===1&&b.source==="ALPACA_IEX"&&b.feed==="iex"&&b.partialHistory===false&&b.status==="NOT_PRODUCTION_QUALIFIED";
 const horizons=benchmarkAvailable?arr(b.horizons).slice(0,5).flatMap(raw=>{const h=obj(raw),n=count(h.horizon);if(n===null||n<1||n>5)return [];const comparable=h.chronology===true&&h.status==="EXPLORATORY_OOS"&&(count(h.scoredN)??0)>0&&(num(h.brierPattern)??-1)>=0&&(num(h.brierPattern)??2)<=1&&(num(h.brierUnconditional)??0)>0&&(num(h.brierUnconditional)??2)<=1;return [{horizon:n,scored:count(h.scoredN),skill:comparable?1-num(h.brierPattern)!/num(h.brierUnconditional)!:null}];}):[];
 return {paths,graphAvailable:validGraph,graphPartial:g.partial===true,early,precursorAvailable,cases,atlasAvailable,validationCounts,alerts,signalAvailable,signalStatus:txt(s.status,40),heatmap:normalizeHeatmap(sector,market,company),horizons,benchmarkAvailable,benchmarkAt:benchmarkAvailable?instant(b.retrievedAt):null};
}
export type IntelligenceData=ReturnType<typeof normalizeIntelligence>;
export function observedThemes(pulse:PulseData){
 const themes=new Map<string,{theme:string;current:number;prior:number;providers:Set<string>}>();
 const end=Date.parse(pulse.asOf??"");if(!Number.isFinite(end))return [];
 for(const e of pulse.events){const age=end-Date.parse(e.observed);if(age<0||age>14*86400000)continue;const theme=eventHypothesis(e).theme,row=themes.get(theme)??{theme,current:0,prior:0,providers:new Set<string>()};if(age<7*86400000)row.current++;else row.prior++;row.providers.add(e.provider);themes.set(theme,row);}
 return Array.from(themes.values()).map(r=>({...r,providers:r.providers.size})).sort((a,b)=>b.current-a.current||a.theme.localeCompare(b.theme));
}
export function scenarioBranches(event:PulseEvent){
 const h=eventHypothesis(event);
 return [{label:"Disruption intensifies",condition:h.next,mechanism:h.mechanism,exposure:h.exposure},
 {label:"Disruption contained",condition:h.alternative,mechanism:"Monitor evidence that the initial mechanism is absent, reversed or offset.",exposure:"No verified financial exposure"},
 {label:"Inconclusive / mixed",condition:"Evidence is incomplete or conflicting; wait for independent corroboration.",mechanism:"Maintain competing explanations; do not infer market direction.",exposure:"Unknown"}];
}
export function eventNotices(pulse:PulseData){
 return pulse.events.flatMap(e=>[{id:e.id+"|first",time:e.observed,title:e.title,provider:e.provider,type:"First captured"},...(e.revisionAt&&Date.parse(e.revisionAt)>Date.parse(e.observed)?[{id:e.id+"|"+e.revisionAt,time:e.revisionAt,title:e.title,provider:e.provider,type:"Source revision"}]:[])]).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)).slice(0,25);
}
export function relatedCases(event:PulseEvent|undefined,cases:IntelligenceData["cases"]){
 if(!event)return cases.filter(c=>c.date!==null);
 const theme=eventHypothesis(event).theme;
 const regex=theme==="Physical disruption"?/hurricane|wildfire|snow|enso|insurance|climate/i:theme==="Transport disruption"?/pandemic|travel|transport|supply/i:theme==="Trade & supply"?/potash|fertil|supply|trade|agricult/i:/financial|pandemic|credit/i;
 return cases.filter(c=>regex.test(c.title+" "+c.sectors.join(" ")));
}
