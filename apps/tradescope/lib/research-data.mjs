import {addDays,eastern,fault,isoDay,sourceJson,sourceText} from './research-provider.mjs';

const symbolOk=value=>/^[A-Z][A-Z0-9.\-]{0,11}$/.test(value??'');
const numeric=value=>['number','string'].includes(typeof value)&&String(value).trim()!==''&&Number.isFinite(Number(value))?Number(value):null;
const dateTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null;

export function normalizeOptionChain(payload,underlying,expiry){
 if(!payload?.snapshots||typeof payload.snapshots!=='object'||Array.isArray(payload.snapshots))
  throw fault('Alpaca returned an unexpected chain response',502);
 const rows=Object.entries(payload.snapshots).flatMap(([symbol,item])=>{
  const parts=/^([A-Z0-9.]+)(\d{6})([CP])(\d{8})$/.exec(symbol);
  if(!parts||parts[1]!==underlying||parts[2]!==expiry.slice(2).replaceAll('-',''))return [];
  const quote=item?.latestQuote??{},greeks=item?.greeks??{},bid=numeric(quote.bp),ask=numeric(quote.ap),at=dateTime(quote.t);
  const quoteValid=at&&bid!==null&&ask!==null&&bid>=0&&ask>0&&bid<=ask;
  const iv=numeric(item?.impliedVolatility),delta=numeric(greeks.delta);
  return [{symbol,strike:Number(parts[4])/1000,right:parts[3],bid:quoteValid?bid:null,ask:quoteValid?ask:null,
   quoteAt:quoteValid?at:null,iv:iv>0&&iv<20?iv:null,delta:delta!==null&&Math.abs(delta)<=1?delta:null}];
 }).sort((a,b)=>a.strike-b.strike||a.right.localeCompare(b.right));
 const nearest=right=>rows.filter(row=>row.right===right&&row.quoteAt&&row.bid>0&&row.iv!==null&&row.delta!==null&&
  Math.abs(Math.abs(row.delta)-.25)<=.10).sort((a,b)=>Math.abs(Math.abs(a.delta)-.25)-Math.abs(Math.abs(b.delta)-.25))[0];
 const call=nearest('C'),put=nearest('P');
 const skew=call&&put&&Math.abs(Date.parse(call.quoteAt)-Date.parse(put.quoteAt))<=300000?
  {put:put.symbol,call:call.symbol,putMinusCallVolPoints:(put.iv-call.iv)*100}:null;
 return {rows,skew,partial:Boolean(payload.next_page_token)};
}
export function normalizeFuturesStatistics(text,start,end){
 const sorted=new Map();
 for(const line of text.trim().split('\n').filter(Boolean)){
  let row;try{row=JSON.parse(line);}catch{throw fault('Databento returned invalid statistics JSON',502);}
  const kind=Number(row.stat_type),ref=dateTime(row.ts_ref);
  if(![3,9].includes(kind)||!ref)continue;
  const day=ref.slice(0,10);
  if(!isoDay(day)||day<start||day>end)continue;
  const received=dateTime(row.ts_recv)||dateTime(row.hd?.ts_event);
  const value=numeric(kind===3?row.price:row.quantity);
  // A delete supersedes the prior publication. Its sentinel value is inapplicable.
  const removed=Number(row.update_action)===2;
  if(!received||!removed&&(value===null||value<0||value>=2147483647||kind===3&&value===0))continue;
  const key=day+':'+kind,previous=sorted.get(key);
  if(!previous||Date.parse(received)>=Date.parse(previous.received))
   sorted.set(key,{day,kind,value:removed?null:value,received,flags:row.stat_flags??null});
 }
 const days=[...new Set([...sorted.values()].map(row=>row.day))].sort();
 return days.map(day=>{
  const settlement=sorted.get(day+':3'),oi=sorted.get(day+':9');
  return {day,settlement:settlement?.value??null,settlementFlags:settlement?.flags??null,settlementReceivedAt:settlement?.received??null,
   openInterest:oi?.value??null,openInterestReceivedAt:oi?.received??null};
 });
}
export function createResearchDataApi({series,benchmark,vintage,fred,macro,derivatives=true,fetchImpl=fetch,env=process.env,now=()=>new Date()}={}){
 let active=0;
 const clean=error=>error?.status?{status:error.status,error:error.message}:{status:502,error:'Source unavailable'};
 const outcome=result=>result.status==='fulfilled'?{status:'available',...result.value}:{status:'unavailable',...{reason:clean(result.reason).error}};
 return async(req,res,url)=>{
  if(!url.pathname.startsWith('/api/research-data/'))return false;
  const route=url.pathname.slice('/api/research-data/'.length),params=url.searchParams;
  const reply=(status,payload)=>{
   if(res.destroyed)return;
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(JSON.stringify(payload));
  };
  try{
   const allowed={coverage:['symbol','date'],'release-index':[],release:['date'],options:['symbol','expiry'],futures:['symbol','date']};
   if(req.method!=='GET')throw fault('Research data endpoints are read only',405);
   if(!Object.hasOwn(allowed,route))throw fault('Unknown research data endpoint',404);
   if([...params.keys()].some(key=>!allowed[route].includes(key)||params.getAll(key).length!==1))throw fault('Unsupported research data query');
   if(active>=3)throw fault('Research sources are busy. Retry shortly.',429);
   active++;
   try{
    const date=params.get('date'),symbol=params.get('symbol'),today=eastern.format(now());
    if(route==='release-index'){
     reply(200,{source:'BLS CPI release archive',releases:await macro.list()});return true;
    }
    if(route==='release'){
     reply(200,await macro.get(date));return true;
    }
    if(route==='coverage'){
     if(!symbolOk(symbol)||!isoDay(date)||date<'1993-02-15'||date>=today)throw fault('Choose a symbol and past date since February 1993');
     const probes=await Promise.allSettled([
      date<'2016-01-01'?Promise.reject(fault('This IEX connector covers dates from 2016')):series([symbol],'1M',{through:date}).then(data=>{
       const bars=data.values[symbol]?.bars||[];
       return {provider:data.source,feed:data.feed,adjustment:data.adjustment,truncated:data.hasMore,sessions:bars.length,
        first:bars[0]?.date??null,last:bars.at(-1)?.date??null,requestedFrom:data.requestedFrom,requestedThrough:date,
        gaps:bars.length>0&&bars.at(-1)?.date!==date?'Selected calendar date has no close. Check trading calendar and provider coverage.':null};
      }),
      fred('SP500',addDays(date,-7),date).then(data=>{
       if(!data.rates.length)throw fault('No FRED S&P 500 close in the requested week');
       return {provider:data.source,sessions:data.rates.length,first:data.rates[0][0],last:data.rates.at(-1)[0]};
      }),
      vintage?vintage(date).then(data=>{
       const observations=data.observations.filter(row=>row.status==='available');
       if(!observations.length)throw fault('No verified observations returned for the ALFRED vintage');
       return {provider:data.source,asOf:data.asOf,observations:observations.length,semantics:data.asOfSemantics};
      }):null,
      date<'2016-01-01'?benchmark.history({start:addDays(date,-14),end:addDays(date,0)}).then(data=>({provider:data.source,sessions:data.bars.length,
       first:data.coverage.start,last:data.coverage.end,scope:'SPY benchmark outcome prices'})):null
     ]);
     if(probes[0].status==='fulfilled'&&!probes[0].value.sessions)probes[0]={status:'rejected',reason:fault('Zero eligible market closes returned')};
     reply(200,{symbol,date,iex:outcome(probes[0]),fred:outcome(probes[1]),
      alfred:probes[2].value===null?null:outcome(probes[2]),benchmark:probes[3].value===null?null:outcome(probes[3])});return true;
    }
    if(!derivatives)throw fault('Derivatives research is available on the local backend',503);
    if(route==='options'){
     const expiry=params.get('expiry');
     if(!symbolOk(symbol)||!isoDay(expiry)||expiry<today||expiry>addDays(today,800))throw fault('Choose a symbol and supported future expiry');
     if(env.OPTIONS_INTERNAL_RESEARCH_ENABLED!=='true'||!env.APCA_API_KEY_ID||!env.APCA_API_SECRET_KEY)
      throw fault('Enable licensed options research with Alpaca OPRA credentials',503);
     const request=new URL('https://data.alpaca.markets/v1beta1/options/snapshots/'+encodeURIComponent(symbol));
     request.search=new URLSearchParams({feed:'opra',expiration_date:expiry,limit:'250'});
     const payload=await sourceJson(fetchImpl,request,{label:'Alpaca OPRA option chain',
      headers:{'APCA-API-KEY-ID':env.APCA_API_KEY_ID,'APCA-API-SECRET-KEY':env.APCA_API_SECRET_KEY},max:1000000});
     reply(200,{underlying:symbol,expiry,source:'Alpaca OPRA',asOf:now().toISOString(),...normalizeOptionChain(payload,symbol,expiry)});return true;
    }
    if(!/^ES[HMUZ]\d{1,2}$/.test(symbol??'')||!isoDay(date)||date>=today||date<addDays(today,-90))
     throw fault('Choose an E-mini S&P contract and completed date in the past 90 days');
    if(env.FUTURES_INTERNAL_RESEARCH_ENABLED!=='true'||!env.DATABENTO_API_KEY)
     throw fault('Enable Databento futures research with licensed GLBX.MDP3 access',503);
    const start=addDays(date,-7),end=addDays(date,1);
    const body=new URLSearchParams({dataset:'GLBX.MDP3',symbols:symbol,schema:'statistics',start:start+'T00:00:00Z',
     end:end+'T00:00:00Z',encoding:'json',compression:'none',pretty_ts:'true',pretty_px:'true',stype_in:'raw_symbol',limit:'4096'});
    const [stats,cash]=await Promise.allSettled([
     sourceText(fetchImpl,new URL('https://hist.databento.com/v0/timeseries.get_range'),{label:'Databento futures statistics',method:'POST',body,
      headers:{Authorization:'Basic '+Buffer.from(env.DATABENTO_API_KEY+':').toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},max:1300000}),
     fred('SP500',start,date)
    ]);
    if(stats.status==='rejected')throw stats.reason;
    const cashByDay=new Map(cash.status==='fulfilled'?cash.value.rates:[]);
    const rows=normalizeFuturesStatistics(stats.value,start,date).map(row=>{
     const indexClose=cashByDay.get(row.day)??null;
     return {...row,indexClose,basis:indexClose!==null&&row.settlement!==null?row.settlement-indexClose:null};
    });
    reply(200,{symbol,source:'Databento GLBX.MDP3 exchange statistics',cashSource:cash.status==='fulfilled'?cash.value.source:null,
     rows,basisNote:'Same-date settlement minus S&P 500 cash close, in index points. Publication and close times can differ.'});
   }finally{active--;}
  }catch(error){const result=clean(error);reply(result.status,{error:result.error});}
  return true;
 };
}
