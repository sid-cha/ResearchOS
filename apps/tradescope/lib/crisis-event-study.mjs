// Retrospective benchmark-only study. Curated anchor dates are not first-known news timestamps.
import {createCrisisAtlas} from './crisis-atlas.mjs';
import {normalizeBenchmark} from './historical-backtest.mjs';
import {EODHD_SOURCE} from './long-history-market.mjs';
const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export function crisisWindow({anchorDate,bars}){
 if(!day(anchorDate)||!Array.isArray(bars)||bars.length>900||bars.some((b,i)=>!day(b.date)||!Number.isFinite(b.close)||b.close<=0||i>0&&(bars[i-1].date>=b.date||Date.parse(b.date)-Date.parse(bars[i-1].date)>8*86400000)))throw Error('Invalid chronological benchmark window');
 const pre=bars.filter(b=>b.date<anchorDate).at(-1),post=bars.filter(b=>b.date>anchorDate);
 if(!pre||Date.parse(anchorDate)-Date.parse(pre.date)>7*86400000||!post.length||Date.parse(post[0].date)-Date.parse(anchorDate)>7*86400000)return {status:'INSUFFICIENT_COVERAGE',referenceDate:null,horizons:[]};
 return {status:'RETROSPECTIVE_OBSERVED',referenceDate:pre.date,horizons:[1,5,20].map(n=>{const b=post[n-1];return {sessions:n,endDate:b?.date??null,returnPct:b?100*(b.close/pre.close-1):null};})};
}
export async function runCrisisStudies({sources,longHistory,atlas=createCrisisAtlas(),now=()=>new Date()}){
 const today=now().toISOString().slice(0,10),cases=atlas.list().cases.filter(c=>day(c.anchorDate)&&c.anchorDate<today).slice(0,8),rows=[];
 for(const c of cases){
  const base={caseId:c.id,title:c.title,anchorDate:c.anchorDate,source:null,basis:null,status:'UNAVAILABLE',horizons:[]};
  const start=shift(c.anchorDate,-45),end=shift(c.anchorDate,45)<today?shift(c.anchorDate,45):shift(today,-1);
  try{
   if(c.anchorDate<'2016-01-01'){
    if(!longHistory?.catalog?.().enabled)throw Object.assign(Error(),{status:503});
    const r=await longHistory.history({start,end});if(r.source!==EODHD_SOURCE||!Array.isArray(r.bars))throw Error();
    rows.push({...base,source:r.source,basis:'CURRENT_REVISED_SPLIT_DIVIDEND_ADJUSTED',...crisisWindow({anchorDate:c.anchorDate,bars:r.bars})});
   }else{
    const r=await sources.researchBars('SPY',{start,end,feed:'iex',adjustment:'split'});if(r.symbol!=='SPY'||r.hasMore!==false||r.partialHistory!==false)throw Error();
    rows.push({...base,source:'ALPACA_IEX',basis:'SPLIT_ADJUSTED_PRICE_ONLY',...crisisWindow({anchorDate:c.anchorDate,bars:normalizeBenchmark(r)})});
   }
  }catch(e){rows.push({...base,status:e.status===429?'RATE_LIMITED':e.status===503?'ENTITLEMENT_OR_CONFIGURATION':'SOURCE_UNAVAILABLE'});}
 }
 // Report sample descriptive statistics only within a common price basis; this curated list is not an independent predictive cohort.
 const groups=new Map();for(const r of rows)if(r.status==='RETROSPECTIVE_OBSERVED'&&r.source){const key=r.source+'|'+r.basis,g=groups.get(key)??{source:r.source,basis:r.basis,rows:[]};g.rows.push(r);groups.set(key,g);}
 const comparisons=Array.from(groups.values(),g=>({source:g.source,basis:g.basis,caseCount:g.rows.length,horizons:[1,5,20].map(sessions=>{const values=g.rows.flatMap(r=>r.horizons.filter(h=>h.sessions===sessions&&h.returnPct!==null).map(h=>h.returnPct)).sort((a,b)=>a-b);return {sessions,n:values.length,medianPct:values.length>=2?(values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2:null};})}));
 return {schemaVersion:1,rows,comparisons,calibratedProbability:null,causalInference:false,note:'Curated retrospective SPY outcomes; pre-anchor completed close to 1/5/20 completed sessions strictly after anchor. No event-day timing assumptions, cross-basis pooling, p-values, company attribution or predictive accuracy.'};
}
