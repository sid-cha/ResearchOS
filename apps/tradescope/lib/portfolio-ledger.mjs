/** Single-process local USD journal. Whole shares, integer cents, FIFO basis.
 * This is not a broker, tax ledger, or licensed price archive. */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const positive=(x,limit)=>Number.isSafeInteger(x)&&x>0&&x<=limit;
const currentDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function normalizePortfolioTransaction(input,today=currentDay()){
 if(!input||Array.isArray(input)||!day(input.date)||input.date>today||!['DEPOSIT','WITHDRAW','BUY','SELL'].includes(input.type))throw fail('Choose a valid past or current transaction date and type');
 const {date,type}=input;
 if(['DEPOSIT','WITHDRAW'].includes(type)){
  if(Object.keys(input).some(k=>!['date','type','amountCents'].includes(k))||!positive(input.amountCents,1e12))throw fail('Enter a positive cash amount in cents');
  return {date,type,amountCents:input.amountCents};
 }
 if(Object.keys(input).some(k=>!['date','type','symbol','shares','priceCents','feeCents'].includes(k))||
 !/^[A-Z][A-Z0-9.-]{0,11}$/.test(input.symbol||'')||!positive(input.shares,100000)||!positive(input.priceCents,10000000)||
 !Number.isSafeInteger(input.feeCents)||input.feeCents<0||input.feeCents>10000000)throw fail('Enter a valid symbol, whole shares, price in cents and nonnegative fee');
 return {date,type,symbol:input.symbol,shares:input.shares,priceCents:input.priceCents,feeCents:input.feeCents};
}
export function replayPortfolio(entries){
 let cashCents=0,netContributionsCents=0,realizedPLCents=0;
 const lots=new Map();
 for(const {transaction:t} of entries){
  if(t.type==='DEPOSIT'||t.type==='WITHDRAW'){
   const change=t.type==='DEPOSIT'?t.amountCents:-t.amountCents;cashCents+=change;netContributionsCents+=change;
  }else{
   let queue=lots.get(t.symbol)||[];
   if(t.type==='BUY'){
    const cost=t.shares*t.priceCents+t.feeCents;cashCents-=cost;queue.push({shares:t.shares,basisCents:cost});
   }else{
    if(queue.reduce((n,l)=>n+l.shares,0)<t.shares)throw fail('Sale exceeds available shares',409);
    const proceeds=t.shares*t.priceCents-t.feeCents;if(proceeds<0)throw fail('Sale fee exceeds proceeds');
    let remaining=t.shares,basis=0;
    while(remaining){const lot=queue[0],taken=Math.min(remaining,lot.shares);
     const allocated=taken===lot.shares?lot.basisCents:Math.round(lot.basisCents/lot.shares*taken);
     lot.shares-=taken;lot.basisCents-=allocated;basis+=allocated;remaining-=taken;if(!lot.shares)queue.shift();}
    cashCents+=proceeds;realizedPLCents+=proceeds-basis;
   }
   lots.set(t.symbol,queue);
  }
  if(cashCents<0)throw fail('Insufficient cash; record funding first',409);
  if(![cashCents,netContributionsCents,realizedPLCents].every(Number.isSafeInteger))throw fail('Portfolio amount exceeds safe accounting bounds');
 }
 const positions=[...lots.entries()].filter(([,l])=>l.length).map(([symbol,l])=>({symbol,shares:l.reduce((s,r)=>s+r.shares,0),costBasisCents:l.reduce((s,r)=>s+r.basisCents,0)}));
 if(positions.length>10||positions.some(p=>!Number.isSafeInteger(p.costBasisCents)||!positive(p.shares,1000000)))throw fail('Maximum ten open positions and one million shares each',409);
 return {cashCents,netContributionsCents,realizedPLCents,positions};
}
export function createPortfolioLedger({filename,today=currentDay,maxEntries=2000,validateSymbol=async()=>true}={}){
 if(!path.isAbsolute(filename||'')||!positive(maxEntries,5000))throw TypeError('Local ledger requires absolute path and bounded entries');
 let state=null,queue=Promise.resolve();
 async function load(){
  if(state)return state;
  try{
   if((await fs.stat(filename)).size>4e6)throw Error('size');
   const parsed=JSON.parse(await fs.readFile(filename,'utf8'));
   if(parsed.schemaVersion!==1||!Array.isArray(parsed.entries)||parsed.entries.length>maxEntries)throw Error('schema');
   let previous=null,previousDate='';
   for(const [i,e] of parsed.entries.entries()){
    const core={revision:i+1,id:e.id,previousHash:previous,transaction:normalizePortfolioTransaction(e.transaction,today()),recordedAt:e.recordedAt};
    if(!/^[a-f0-9-]{36}$/.test(e.id)||!Number.isFinite(Date.parse(e.recordedAt))||e.transaction.date<previousDate||e.hash!==hash(core)||e.revision!==i+1||e.previousHash!==previous)throw Error('integrity');
    previous=e.hash;previousDate=e.transaction.date;
   }
   replayPortfolio(parsed.entries);state=parsed;
  }catch(e){if(e.code==='ENOENT')state={schemaVersion:1,entries:[]};else throw fail('Portfolio journal integrity or storage unavailable',503);}
  return state;
 }
 const snapshot=async()=>{await queue;const s=await load();return structuredClone({schemaVersion:1,revision:s.entries.length,...replayPortfolio(s.entries),entries:s.entries});};
 function append({expectedRevision,transaction,id}={}){
  const work=queue.then(async()=>{
   const s=await load(),t=normalizePortfolioTransaction(transaction,today());
   if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw fail('A unique transaction ID is required');
   const prior=s.entries.find(e=>e.id===id);
   if(prior){if(hash(prior.transaction)!==hash(t))throw fail('Transaction ID conflict',409);return structuredClone({revision:s.entries.length,entry:prior,duplicate:true});}
   if(expectedRevision!==s.entries.length)throw fail('Journal changed; refresh and retry',409);
   if(s.entries.length>=maxEntries||t.date<(s.entries.at(-1)?.transaction.date||''))throw fail('Journal full or transaction date precedes existing history',409);
   if(t.symbol&&!await validateSymbol(t.symbol))throw fail('Register the issuer before recording trades');
   const core={revision:s.entries.length+1,id,previousHash:s.entries.at(-1)?.hash??null,transaction:t,recordedAt:new Date().toISOString()};
   const entry={...core,hash:hash(core)},next={schemaVersion:1,entries:[...s.entries,entry]};
   replayPortfolio(next.entries);
   const temp=filename+'.'+randomUUID()+'.tmp';
   try{await fs.mkdir(path.dirname(filename),{recursive:true,mode:0o700});await fs.writeFile(temp,JSON.stringify(next),{mode:0o600,flag:'wx',flush:true});await fs.rename(temp,filename);}
   catch{throw fail('Could not persist portfolio journal',503);}
   finally{await fs.rm(temp,{force:true}).catch(()=>{});}
   state=next;return structuredClone({revision:next.entries.length,entry,duplicate:false});
  });
  queue=work.catch(()=>{});return work;
 }
 return {snapshot,append};
}

// Revalue positions using the raw dated provider closes, never adjusted prices
// against unadjusted recorded share counts. No forward fill or inferred cash flows.
export async function portfolioHistory({ledger,sources,start,end,today=currentDay()}){
 if(!day(start)||!day(end)||start>end||end>=today||Date.parse(end)-Date.parse(start)>366*86400000)throw fail('Choose a completed historical date range of up to 367 days');
 const snapshot=await ledger.snapshot(),entries=snapshot.entries.filter(e=>e.transaction.date<=end);
 const relevant=entries.filter(e=>e.transaction.date>=start),before=entries.filter(e=>e.transaction.date<start);
 const symbols=[...new Set([...replayPortfolio(before).positions.map(p=>p.symbol),...relevant.map(e=>e.transaction.symbol).filter(Boolean)])];
 if(symbols.length>10)throw fail('Historical window exceeds ten distinct held or traded issuers; narrow the interval');
 const series=new Map(),dates=new Set(relevant.map(e=>e.transaction.date));
 for(const symbol of symbols){
  const result=await sources.researchBars(symbol,{start,end,feed:'iex',adjustment:'raw'});
  if(result.source!=='ALPACA_IEX'||result.adjustment!=='raw'||result.partialHistory||result.hasMore||!Array.isArray(result.bars)||result.bars.length>2000)throw fail('Complete raw IEX history unavailable',503);
  const rows=new Map();
  for(const b of result.bars){const date=new Date(Date.parse(b.t));if(!Number.isFinite(date.getTime())||!Number.isFinite(b.c)||b.c<=0)continue;
   const d=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
   if(d<start||d>end)continue;if(rows.has(d))throw fail('Duplicate market session',502);
   rows.set(d,b.c);dates.add(d);}
  series.set(symbol,rows);
 }
 const points=[...dates].sort().map(date=>{
  const state=replayPortfolio(entries.filter(e=>e.transaction.date<=date));
  const marks=state.positions.map(p=>({symbol:p.symbol,close:series.get(p.symbol)?.get(date)}));
  const complete=marks.every(m=>Number.isFinite(m.close));
  const navCents=complete?state.cashCents+state.positions.reduce((s,p,i)=>s+Math.round(p.shares*marks[i].close*100),0):null;
  return {date,navCents,netContributionsCents:state.netContributionsCents,realizedPLCents:state.realizedPLCents,
   economicPLCents:complete?navCents-state.netContributionsCents:null,missingSymbols:marks.filter(m=>!Number.isFinite(m.close)).map(m=>m.symbol)};
 });
 return {schemaVersion:1,revision:snapshot.revision,source:'ALPACA_IEX_RAW',points,status:points.length?'OBSERVED_SESSIONS_AND_TRANSACTION_DATES':'EMPTY',
  note:'Recorded trades and cash flows plus raw completed single-venue closes. Missing marks withhold NAV. No dividend/split processing, tax lots, verified full session coverage or time-weighted return.'};
}
