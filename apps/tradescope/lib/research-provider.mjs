export const fault=(message,status=400)=>Object.assign(new Error(message),{status});
export const isoDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
 Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export const addDays=(day,count)=>new Date(Date.parse(day)+count*86400000).toISOString().slice(0,10);
export const eastern=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});

export async function sourceText(fetchImpl,url,{label,headers={},method='GET',body,max=650000}){
 try{
  const res=await fetchImpl(url,{headers,method,body,redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!res.ok){
   await res.body?.cancel?.();
   const status=res.status===429?429:[401,402,403].includes(res.status)?503:res.status===404?404:502;
   throw fault(label+' returned HTTP '+res.status,status);
  }
  const reader=res.body?.getReader();
  if(!reader)throw fault(label+' returned an empty stream',502);
  const chunks=[];let size=0;
  try{
   for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>max){await reader.cancel();throw fault(label+' response exceeded its size limit',502);}
    chunks.push(Buffer.from(value));
   }
  }finally{reader.releaseLock();}
  return Buffer.concat(chunks).toString('utf8');
 }catch(error){
  if(error?.status)throw error;
  throw fault(label+(error.name==='TimeoutError'?' timed out':' is unavailable'),error.name==='TimeoutError'?504:502);
 }
}
export async function sourceJson(fetchImpl,url,options){
 const text=await sourceText(fetchImpl,url,options);
 try{return JSON.parse(text);}catch{throw fault(options.label+' supplied invalid JSON',502);}
}
export function createFredResearchObservations({fetchImpl=fetch,env=process.env}={}){
 const ids={EUR:'DEXUSEU',GBP:'DEXUSUK',SP500:'SP500'};
 return async (symbol,start,end)=>{
  if(!Object.hasOwn(ids,symbol)||!isoDay(start)||!isoDay(end)||start>end||Date.parse(end)-Date.parse(start)>120*86400000)
   throw fault('Unsupported fixed FRED series or date range');
  if(!/^[a-z0-9]{32}$/.test(env.FRED_API_KEY||''))throw fault('FRED_API_KEY is required for this data',503);
  const url=new URL('https://api.stlouisfed.org/fred/series/observations');
  url.search=new URLSearchParams({series_id:ids[symbol],api_key:env.FRED_API_KEY,file_type:'json',
   observation_start:start,observation_end:end});
  const payload=await sourceJson(fetchImpl,url,{label:'FRED'});
  if(!Array.isArray(payload.observations)||payload.observations.length>125)throw fault('Unexpected FRED observation schema',502);
  const seen=new Set(),rates=[];
  for(const item of payload.observations){
   if(!isoDay(item.date)||item.date<start||item.date>end||seen.has(item.date))throw fault('Invalid FRED observation date',502);
   seen.add(item.date);
   if(item.value!=='.'&&typeof item.value==='string'&&Number(item.value)>0&&Number.isFinite(Number(item.value)))
    rates.push([item.date,Number(item.value)]);
  }
  return {source:'FRED '+ids[symbol]+' current revision',series:ids[symbol],rates};
 };
}
