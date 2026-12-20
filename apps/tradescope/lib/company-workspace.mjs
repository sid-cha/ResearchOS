/** A single bounded company view, with per-source readiness and provenance.
 * Provider errors are summarized without credentials or upstream response text. */
const validSymbol=/^[A-Z][A-Z0-9.-]{0,11}$/;
const ranges=new Set(['1M','3M','1Y','3Y']);
const statusFor=error=>({503:'NOT_CONFIGURED_OR_UNAVAILABLE',429:'RATE_LIMITED',422:'UNSUPPORTED',400:'UNSUPPORTED',404:'UNSUPPORTED',504:'TIMEOUT'})[error?.status]||'UNAVAILABLE';
export function createCompanyWorkspace({market,sources,now=()=>new Date(),maxActive=4}){
 let active=0;
 return async function load({symbol,range='1Y'}){
  if(!validSymbol.test(symbol||'')||!ranges.has(range))throw Object.assign(Error('Choose a registered symbol and 1M, 3M, 1Y or 3Y'),{status:400});
  if(active>=maxActive)throw Object.assign(Error('Company workspace busy; retry shortly'),{status:429});
  active++;
  try{
   const tasks={price:()=>market.series([symbol],range),financials:()=>market.financials(symbol),filings:()=>sources.filings(symbol),news:()=>sources.news(symbol,20)};
   const parts=await Promise.all(Object.entries(tasks).map(async([name,task])=>{
    try{
     const data=await task();
     if(!data||typeof data!=='object')throw Error();
     const value=name==='price'?data.values?.[symbol]:name==='financials'?data.series:name==='filings'?data.filings:data.events;
     const populated=name==='price'?Array.isArray(value?.bars)&&value.bars.length>0:name==='financials'?value&&Object.values(value).some(rows=>Array.isArray(rows)&&rows.some(row=>Number.isFinite(row?.value))):Array.isArray(value)&&value.length>0;
     return [name,{status:populated?'AVAILABLE':'EMPTY',source:data.source??null,fetchedAt:data.fetchedAt??null,data}];
    }catch(error){return [name,{status:statusFor(error),source:null,fetchedAt:null,data:null}];}
   }));
   return {schemaVersion:1,symbol,range,asOf:now().toISOString(),sections:Object.fromEntries(parts),note:'Independent source availability; IEX daily prices are single-venue, not consolidated or live. SEC facts are reported, not forecasts.'};
  }finally{active--;}
 };
}
