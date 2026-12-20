import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {link,unlink,writeFile,readdir} from 'node:fs/promises';
import {privateRoot,boundedRead} from './private-mbo-store.mjs';
import {localRequest,workflowBody} from './local-workflow-api.mjs';

const fail=(code,status=502)=>Object.assign(new Error(code),{code,status});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const providers={
 alpaca:{name:'Alpaca IEX',coverage:'single-venue IEX; REST daily bars; existing streaming adapter',license:'https://alpaca.markets/data',keys:['APCA_API_KEY_ID','APCA_API_SECRET_KEY'],kind:'history'},
 massive:{name:'Massive',coverage:'vendor daily bars; free plan may be end-of-day and history-limited',license:'https://massive.com/pricing',keys:['MASSIVE_API_KEY'],kind:'history'},
 finnhub:{name:'Finnhub',coverage:'quote snapshot; exchange coverage and delay unverified',license:'https://finnhub.io/pricing',keys:['FINNHUB_API_KEY'],kind:'quote'},
 yahoo:{name:'Yahoo Finance / yfinance',coverage:'operator-authorized local daily export only',license:'https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html',keys:[],kind:'history'},
 nasdaq:{name:'Nasdaq ITCH',coverage:'historical sample, existing private binary decoder; not live',license:'https://www.nasdaqtrader.com/Trader.aspx?id=ITCH',keys:[],kind:'offline'},
 exchange:{name:'Direct exchange delayed data',coverage:'research only; no verified free machine-readable feed or display license',license:'https://www.nyse.com/market-data',keys:[],kind:'investigation'},
 bls:{name:'BLS CPI',coverage:'monthly CPI index; not real-time market data',license:'https://www.bls.gov/developers/',keys:[],kind:'macro'},
 treasury:{name:'US Treasury Fiscal Data',coverage:'daily recorded public debt; not live trading data',license:'https://fiscaldata.treasury.gov/api-documentation/',keys:[],kind:'macro'}
};
const date=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const et=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const marketDay=v=>{const p=Object.fromEntries(et.formatToParts(new Date(v)).map(p=>[p.type,p.value]));return [p.year,p.month,p.day].join('-');};
const symbolOk=v=>typeof v==='string'&&/^[A-Z][A-Z0-9.-]{0,11}$/.test(v);
const num=v=>typeof v==='number'&&Number.isFinite(v);
const statuses={401:'AUTHORIZATION_FAILED',403:'ENTITLEMENT_DENIED',429:'RATE_LIMITED'};
export function rights(env,id,action='research'){
 if(env.VERCEL||env.RESEARCHOS_HOSTED_PRIVATE_ONLY==='1'||env.FREE_DATA_PRIVATE_RESEARCH_ENABLED!=='1')return false;
 if(!Object.hasOwn(providers,id))return false;
 if(providers[id].kind==='macro'&&action==='research')return true;
 try{
  const all=JSON.parse(env.FREE_DATA_RIGHTS_JSON||'{}'),record=Object.hasOwn(all,id)?all[id]:null;
  return typeof record?.reference==='string'&&record.reference.trim().length>0&&record.reference.length<=256&&record.research===true&&
   (action==='research'||action==='capture'&&record.capture===true);
 }catch{return false;}
}
export function validateHistory({symbol,start,end},now=Date.now()){
 if(!symbolOk(symbol)||!date(start)||!date(end)||start>end||start<'2016-01-01'||end>=marketDay(now)||Date.parse(end)-Date.parse(start)>730*86400000)throw fail('INVALID_COMPLETED_DAILY_RANGE',400);
}
function bars(raw,request,toBar){
 if(!Array.isArray(raw)||!raw.length||raw.length>1000)throw fail('EMPTY_OR_MALFORMED_HISTORY');
 let prev='';
 return raw.map(row=>{
  const b=toBar(row);
  if(!date(b.date)||b.date<=prev||b.date<request.start||b.date>request.end||![b.open,b.high,b.low,b.close,b.volume].every(num)||
    b.low<=0||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)||b.volume<0)throw fail('INVALID_BAR');
  prev=b.date;return b;
 });
}
async function fetchJson(fetchImpl,url,headers={}){
 const signal=AbortSignal.timeout(12000);
 let response;try{response=await fetchImpl(url,{headers:{Accept:'application/json',...headers},signal,redirect:'error'});}catch{throw fail('NETWORK_UNAVAILABLE');}
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw fail(statuses[response.status]||'UPSTREAM_HTTP_ERROR',response.status===429?429:502);}
 if(!response.body?.getReader)throw fail('INVALID_RESPONSE');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024){await reader.cancel();throw fail('RESPONSE_TOO_LARGE');}chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch(e){throw fail(e.code==='RESPONSE_TOO_LARGE'?e.code:'INVALID_RESPONSE');}finally{reader.releaseLock();}
}
export function createFreeDataGateway({env=process.env,fetchImpl=fetch,now=Date.now}={}){
 const catalog=()=>Object.entries(providers).map(([id,p])=>({id,name:p.name,coverage:p.coverage,license:p.license,kind:p.kind,
  configured:!['offline','investigation'].includes(p.kind)&&p.keys.every(k=>Boolean(env[k]))&&(id!=='yahoo'||Boolean(env.FREE_DATA_YAHOO_ROOT)),researchAllowed:rights(env,id),captureAllowed:rights(env,id,'capture'),
  commercialDisplayAllowed:false,redistributionAllowed:false}));
 const recent=new Map(),cache=new Map(),active=new Set(),cooldown=new Map();
 const clock=()=>new Date(now()).toISOString();
 async function call(id,request){
  const p=providers[id];
  if(!rights(env,id))throw fail('RIGHTS_NOT_CONFIRMED',403);
  if(!p.keys.every(k=>Boolean(env[k])))throw fail('CREDENTIALS_MISSING',503);
  if(id==='exchange'||id==='nasdaq')throw fail('OFFLINE_OR_UNVERIFIED_FEED',503);
  const key=JSON.stringify([id,request]),cached=cache.get(key);
  if(cached&&cached.until>now())return cached.value;
  if(active.has(id)||now()<(cooldown.get(id)||0))throw fail('LOCAL_RATE_LIMIT',429);
  active.add(id);cooldown.set(id,now()+(id==='massive'?13000:2000));const started=now();
  try{
   let rows,data;
   if(id==='massive'){
    data=await fetchJson(fetchImpl,'https://api.massive.com/v2/aggs/ticker/'+encodeURIComponent(request.symbol)+'/range/1/day/'+request.start+'/'+request.end+'?adjusted=false&sort=asc&limit=5000',{Authorization:'Bearer '+env.MASSIVE_API_KEY});
    if(data.ticker!==request.symbol||data.next_url||!['OK','DELAYED'].includes(data.status))throw fail('UNVERIFIED_OR_TRUNCATED_RESPONSE');
    rows=bars(data.results,request,r=>({date:num(r.t)?marketDay(r.t):null,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v}));
   }else if(id==='alpaca'){
    const q=new URLSearchParams({timeframe:'1Day',start:request.start+'T00:00:00Z',end:request.end+'T23:59:59Z',feed:'iex',adjustment:'raw',limit:'1000',sort:'asc'});
    data=await fetchJson(fetchImpl,'https://data.alpaca.markets/v2/stocks/'+encodeURIComponent(request.symbol)+'/bars?'+q,{'APCA-API-KEY-ID':env.APCA_API_KEY_ID,'APCA-API-SECRET-KEY':env.APCA_API_SECRET_KEY});
    if(data.symbol!==request.symbol||data.next_page_token)throw fail('UNVERIFIED_OR_TRUNCATED_RESPONSE');
    rows=bars(data.bars,request,r=>({date:typeof r.t==='string'&&Number.isFinite(Date.parse(r.t))?marketDay(r.t):null,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v}));
   }else if(id==='yahoo'){
    if(!env.FREE_DATA_YAHOO_ROOT)throw fail('LOCAL_EXPORT_MISSING',503);
    const file=join(await privateRoot(env.FREE_DATA_YAHOO_ROOT),request.symbol+'.json');
    try{data=JSON.parse((await boundedRead(file,2*1024*1024)).toString('utf8'));}catch{throw fail('LOCAL_EXPORT_UNAVAILABLE',503);}
    if(data.symbol!==request.symbol||data.adjustment!=='auto_adjust_false'||!Array.isArray(data.bars)||!date(data.start)||!date(data.end)||data.start>request.start||data.end<request.end||!Number.isFinite(Date.parse(data.exportedAt)))throw fail('INVALID_EXPORT');
    rows=bars(data.bars.filter(r=>r.date>=request.start&&r.date<=request.end),request,r=>({date:r.date,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume}));
   }else if(id==='finnhub'){
    data=await fetchJson(fetchImpl,'https://finnhub.io/api/v1/quote?'+new URLSearchParams({symbol:request.symbol}),{'X-Finnhub-Token':env.FINNHUB_API_KEY});
    if(!num(data.c)||data.c<=0||!Number.isSafeInteger(data.t)||data.t<=0||data.t*1000>now()+60000)throw fail('EMPTY_OR_INVALID_QUOTE');
   }else if(id==='bls'){
    data=await fetchJson(fetchImpl,'https://api.bls.gov/publicAPI/v2/timeseries/data/CUUR0000SA0');
    const series=data.Results?.series?.[0];
    if(data.status!=='REQUEST_SUCCEEDED'||series?.seriesID!=='CUUR0000SA0'||!Array.isArray(series.data))throw fail('INVALID_MACRO_RESPONSE');
    const row=series.data.find(r=>/^\d{4}$/.test(r.year)&&/^M(0[1-9]|1[0-2])$/.test(r.period)&&typeof r.value==='string'&&r.value.trim()&&Number.isFinite(Number(r.value)));
    if(!row)throw fail('EMPTY_MACRO_RESPONSE');data={period:row.year+'-'+row.period.slice(1),value:Number(row.value),unit:'CPI-U index, not seasonally adjusted'};
   }else if(id==='treasury'){
    data=await fetchJson(fetchImpl,'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page%5Bsize%5D=1&fields=record_date%2Ctot_pub_debt_out_amt');
    const r=data.data?.[0];if(!date(r?.record_date)||typeof r.tot_pub_debt_out_amt!=='string'||!/^\d+(\.\d{1,2})?$/.test(r.tot_pub_debt_out_amt))throw fail('INVALID_MACRO_RESPONSE');
    data={period:r.record_date,value:r.tot_pub_debt_out_amt,unit:'USD (decimal string)'};
   }else throw fail('UNKNOWN_PROVIDER',400);
   const result={provider:id,coverage:p.coverage,scope:'PRIVATE_RESEARCH',observedAt:clock(),...(rows?{symbol:request.symbol,request,
    adjustment:id==='yahoo'?'vendor_auto_adjust_false':'raw',sourceExportedAt:id==='yahoo'?data.exportedAt:null,firstDay:rows[0].date,lastDay:rows.at(-1).date,bars:rows,coverageUnverified:true}:
    id==='finnhub'?{symbol:request.symbol,quote:{price:data.c,sourceTime:new Date(data.t*1000).toISOString(),ageSeconds:Math.max(0,Math.floor((now()-data.t*1000)/1000)),freshness:'unverified'}}:{observation:data})};
   recent.set(id,{status:'RESPONSE_VALIDATED',checkedAt:clock(),latencyMs:now()-started});cache.set(key,{until:now()+60000,value:result});if(cache.size>32)cache.delete(cache.keys().next().value);return result;
  }catch(e){const code=typeof e.code==='string'&&/^[A-Z_]+$/.test(e.code)&&e.status?e.code:'PROVIDER_UNAVAILABLE';recent.set(id,{status:code,checkedAt:clock(),latencyMs:now()-started});throw fail(code,e.status||502);}
  finally{active.delete(id);}
 }
 async function history(request,{primary='massive',allowAlternate=false}={}){
  validateHistory(request,now());
  if(!['massive','alpaca','yahoo'].includes(primary)||typeof allowAlternate!=='boolean')throw fail('INVALID_PROVIDER',400);
  const ids=allowAlternate?[primary,...['massive','alpaca','yahoo'].filter(i=>i!==primary)]:[primary],attempts=[];
  for(const id of ids){try{const result=await call(id,request);return {...result,attempts:[...attempts,{provider:id,status:'RESPONSE_VALIDATED'}],alternateCoverage:id!==primary};}catch(e){attempts.push({provider:id,status:e.code||'PROVIDER_UNAVAILABLE'});}}
  return {scope:'PRIVATE_RESEARCH',status:'UNAVAILABLE',attempts};
 }
 async function probe(id){
  if(!Object.hasOwn(providers,id))throw fail('UNKNOWN_PROVIDER',400);
  const today=marketDay(now()),offset=days=>new Date(Date.parse(today)-days*86400000).toISOString().slice(0,10);
  try{
   const p=providers[id],req=p.kind==='history'?{symbol:'NVDA',start:offset(9),end:offset(1)}:p.kind==='quote'?{symbol:'NVDA'}:{};
   const result=await call(id,req);
   return {id,...recent.get(id),observedAt:result.observedAt,latest:result.lastDay||result.quote?.sourceTime||result.observation?.period||null};
  }catch(e){return {id,status:e.code||'PROVIDER_UNAVAILABLE',checkedAt:clock()};}
 }
 return {catalog:()=>catalog().map(p=>({...p,lastProbe:recent.get(p.id)||null})),history,probe,quote:async symbol=>{if(!symbolOk(symbol))throw fail('INVALID_SYMBOL',400);return call('finnhub',{symbol});}};
}
export async function archiveFreeHistory(root,result,env=process.env){
 if(!result?.bars?.length||!rights(env,result.provider,'capture'))throw fail('CAPTURE_RIGHTS_NOT_CONFIRMED',403);
 validateHistory(result.request);
 if(!['massive','alpaca','yahoo'].includes(result.provider)||result.symbol!==result.request.symbol||result.scope!=='PRIVATE_RESEARCH')throw fail('INVALID_ARCHIVE',400);
 bars(result.bars,result.request,r=>r);
 const folder=await privateRoot(root),entries=await readdir(folder);
 if(entries.length>=2048)throw fail('WAREHOUSE_CAPACITY',503);
 const bytes=Buffer.from(JSON.stringify({schemaVersion:1,scope:'PRIVATE_RESEARCH',result}));if(bytes.length>2*1024*1024)throw fail('ARCHIVE_TOO_LARGE');
 const digest=sha(bytes),target=join(folder,digest+'.json'),temp=join(folder,'.'+randomUUID()+'.tmp');
 await writeFile(temp,bytes,{mode:0o600,flag:'wx'});
 try{await link(temp,target);}catch(e){if(e.code!=='EEXIST'||sha(await boundedRead(target,2*1024*1024))!==digest)throw e;}finally{await unlink(temp);}
 return {sha256:digest,provider:result.provider,rows:result.bars.length};
}
export function createFreeDataApi({host,gateway,env=process.env}){
 return async(req,res,url)=>{
  const prefix='/api/v1/local/free-data/';if(!url.pathname.startsWith(prefix))return false;
  let status=200,data;
  try{
   localRequest(req,host);if(env.VERCEL||env.RESEARCHOS_HOSTED_PRIVATE_ONLY==='1')throw fail('LOCAL_ONLY',403);
   const route=url.pathname.slice(prefix.length);if(url.search)throw fail('INVALID_QUERY',400);
   if(route==='catalog'&&req.method==='GET')data={providers:gateway.catalog()};
   else if(req.method==='POST'&&['probe','history','quote'].includes(route)){
    const b=await workflowBody(req);
    if(route==='probe'){if(Object.keys(b).some(k=>k!=='id'))throw fail('INVALID_REQUEST',400);data=await gateway.probe(b.id);}
    else if(route==='quote'){if(Object.keys(b).some(k=>k!=='symbol'))throw fail('INVALID_REQUEST',400);data=await gateway.quote(b.symbol);}
    else{if(Object.keys(b).some(k=>!['symbol','start','end','primary','allowAlternate'].includes(k)))throw fail('INVALID_REQUEST',400);data=await gateway.history({symbol:b.symbol,start:b.start,end:b.end},{primary:b.primary,allowAlternate:b.allowAlternate});}
   }else throw fail('METHOD_OR_ROUTE_NOT_ALLOWED',405);
  }catch(e){status=e.status||502;data={error:e.code&&/^[A-Z_]+$/.test(e.code)?e.code:'FREE_DATA_REQUEST_FAILED'};}
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));return true;
 };
}
