export type PulseEvent={id:string;title:string;provider:string;category:string;observed:string;status:string;url:string|null;symbol?:string;location?:[number,number];revisionAt?:string;eventTime?:string};
export type PulseRow={symbol:string;status:string;close:number|null;aboveSma20:boolean|null;relativeVolume:number|null;signals:string[];lastBarStart:string|null};
export type PulseData={events:PulseEvent[];rows:PulseRow[];sources:{source:string;available:boolean;partial:boolean;count:number}[];eventStatus:"available"|"unavailable";evaluationStatus:"available"|"unavailable";transportStatus:string;asOf:string|null;partial:boolean};
const text=(x:unknown,n=200)=>typeof x==="string"?x.slice(0,n):"";
const rec=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const stamp=(x:unknown)=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&Date.parse(x)<=Date.now()+10000?x:null;
const finite=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)?x:null;
function sourceLink(x:unknown){try{const u=new URL(String(x));return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function normalizePulse(radar:unknown,evaluation:unknown):PulseData{
 const a=rec(radar),b=rec(evaluation),eventStatus=a.schemaVersion===1&&Array.isArray(a.items)?"available":"unavailable",evaluationStatus=b.schemaVersion===1&&Array.isArray(b.rows)?"available":"unavailable";
 const events=eventStatus==="available"?(a.items as unknown[]).slice(0,400).flatMap(raw=>{
  const x=rec(raw),observed=stamp(x.observed),id=text(x.id,240),title=text(x.title,300);
  return observed&&id&&title?[{id,title,observed,provider:text(x.provider,70)||"Unknown",category:text(x.category,80)||"Other",status:text(x.status,80)||"Unverified",url:sourceLink(x.url),location:id.startsWith("official-events|")&&Array.isArray(x.location)&&x.location.length===2&&x.location.every(v=>typeof v==="number"&&Number.isFinite(v))&&Math.abs(x.location[0])<=180&&Math.abs(x.location[1])<=90?x.location as [number,number]:undefined,revisionAt:stamp(x.revisionAt)??undefined,eventTime:stamp(x.eventTime)??undefined,symbol:/^[A-Z][A-Z0-9.-]{0,11}$/.test(String(x.symbol))?String(x.symbol):undefined}]:[];
 }):[];
 const rows=evaluationStatus==="available"?(b.rows as unknown[]).slice(0,100).flatMap(raw=>{
  const x=rec(raw),symbol=text(x.symbol,12),status=text(x.status,40),ready=status==="READY";
  return /^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)?[{symbol,status,close:ready?finite(x.close):null,aboveSma20:ready&&typeof x.aboveSma20==="boolean"?x.aboveSma20:null,relativeVolume:ready?finite(x.relativeVolume):null,signals:ready&&Array.isArray(x.signals)?x.signals.filter(v=>typeof v==="string").slice(0,5).map(v=>text(v,60)):[],lastBarStart:stamp(x.lastBarStart)}]:[];
 }):[];
 const sources=eventStatus==="available"&&Array.isArray(a.sources)?a.sources.slice(0,10).map(raw=>{const x=rec(raw);return {source:text(x.source,50),available:x.available===true,partial:x.partial===true,count:Number.isSafeInteger(x.count)&&Number(x.count)>=0?Number(x.count):0};}):[];
 return {events,rows,sources,eventStatus,evaluationStatus,transportStatus:evaluationStatus==="available"?text(b.transportStatus,40)||"unknown":"unavailable",asOf:stamp(a.asOf),partial:a.partial===true};
}
export function eventHypothesis(event:Pick<PulseEvent,"category"|"title"|"provider">){
 const value=(event.category+" "+event.title+" "+event.provider).toLowerCase();
 if(/earthquake|usgs|wildfire|storm|hazard|flood|volcan|climate|eonet/.test(value))return {theme:"Physical disruption",mechanism:"Facility, transport or agricultural disruption → possible supply or operating cost changes",exposure:"Insurance, utilities, agriculture, logistics",next:"Confirm affected geography, facility exposure, damage reports and supply interruptions.",alternative:"Event may be remote from commercial assets; no material disruption may occur."};
 if(/aviation|faa|airport/.test(value))return {theme:"Transport disruption",mechanism:"Airport restrictions → delayed passengers or cargo → possible operating cost changes",exposure:"Airlines, logistics, travel",next:"Check advisory duration, cancellation counts, affected routes and airline disclosures.",alternative:"Temporary delays may be absorbed without significant financial impact."};
 if(/sanction|tariff|export|commodity|fertiliz|potash|energy|supply|trade/.test(value))return {theme:"Trade & supply",mechanism:"Policy or supply change → input availability and costs → possible margin changes",exposure:"Commodity producers, industrials, downstream buyers",next:"Verify policy effective dates, trade volumes, inventories and actual input prices.",alternative:"Substitution, inventories or alternative suppliers may offset disruption."};
 return {theme:"Corporate / macro research",mechanism:"New information → potential changes in revenue, costs or discount rates",exposure:"Issuer and sector exposure not established",next:"Check source corroboration, issuer disclosures, historical analogues and market response.",alternative:"Information may already be priced in or have no economic significance."};
}
