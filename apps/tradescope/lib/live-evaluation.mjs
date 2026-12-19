import {liveIndicators,descriptiveSignals} from './live-indicators.mjs';
import {classifyCandlePattern} from './predictive-baseline.mjs';
import {createLiveSignalStore} from './live-signal-store.mjs';
import {validEventTimestamp} from './market-events.mjs';

const MINUTE=60000;
const MAX_AGE=180000;
const average=xs=>xs.reduce((s,x)=>s+x,0)/xs.length;

/** Bounded descriptive evaluations of completed, contiguous live IEX minute bars.
 * Optional bounded historical backfill; no trading instructions or implied predictive accuracy.
 * A transport interruption discards incomplete continuity; optional provider
 * revisions replace known recent bars only, never creating new continuity. */
export function createLiveEvaluation({stream,now=Date.now,maxBars=201,backfill=null,signalStore=createLiveSignalStore()}={}){
 if(!stream||!Number.isInteger(maxBars)||maxBars<20||maxBars>1000)throw new TypeError('Invalid live evaluation bounds');
 const symbols=new Set(stream.getHealth().symbols||[]);
 const windows=new Map(), recovery=new Map(), lastAttempt=new Map(), lastSignals=new Map();
 let generation=0,closed=false,activeRecovery=0;
 let health=stream.getHealth();
 let interrupted=0,correctionsApplied=0;
 function onHealth(next){
  if(health.status==='streaming'&&next.status!=='streaming'){
   windows.clear();lastSignals.clear();recovery.clear();lastAttempt.clear();generation++;interrupted++;
  }
  health=next;
 }
 function metrics(bars){
  const last=bars.at(-1),volumes=bars.slice(-21,-1).map(b=>b.volume);
  const baseline=volumes.length===20&&volumes.every(v=>v!==null)?average(volumes):null;
  const indicators=liveIndicators(bars),relativeVolume=baseline>0&&last?.volume!=null?last.volume/baseline:null;
  return {...indicators,relativeVolume,signals:descriptiveSignals(indicators,relativeVolume)};
 }
 function recordSignals(symbol,bars,reason){
  if(bars.length<20||recovery.get(symbol)==='RECOVERING')return;
  const {signals}=metrics(bars),previous=lastSignals.get(symbol)||[];
  lastSignals.set(symbol,signals);
  if(JSON.stringify(previous)===JSON.stringify(signals))return;
  signalStore.append({type:'SIGNAL_CHANGE',symbol,barStart:bars.at(-1).time,observedAt:new Date(now()).toISOString(),reason,previous,signals});
 }
 function recover(symbol,target){
  if(typeof backfill!=='function'||activeRecovery>=4||recovery.get(symbol)==='RECOVERING'||now()-(lastAttempt.get(symbol)??-Infinity)<60000)return;
  lastAttempt.set(symbol,now());const epoch=generation;
  const first=target-(Math.min(maxBars-1,239))*MINUTE;
  recovery.set(symbol,'RECOVERING');activeRecovery++;
  Promise.resolve().then(()=>backfill(symbol,{start:new Date(first).toISOString(),end:new Date(target).toISOString()})).then(payload=>{
   if(closed||generation!==epoch||health.status!=='streaming')return;
   if(payload?.symbol!==symbol||payload.feed!=='iex'||payload.adjustment!=='raw'||!Array.isArray(payload.bars)||payload.bars.length>300)throw Error('Invalid recovery response');
   const merged=new Map();
   for(const b of payload.bars){
    const t=Date.parse(b?.t);
    if(!Number.isFinite(t)||t%MINUTE||t<first||t>=target||![b.o,b.h,b.l,b.c].every(x=>Number.isFinite(x)&&x>0)||b.l>Math.min(b.o,b.c)||b.h<Math.max(b.o,b.c)||!Number.isFinite(b.v)||b.v<0)continue;
    if(merged.has(t))throw Error('Duplicate recovery timestamp');
    merged.set(t,{time:new Date(t).toISOString(),open:b.o,high:b.h,low:b.l,close:b.c,volume:b.v});
   }
   const current=windows.get(symbol)||[];
   for(const b of current)merged.set(Date.parse(b.time),b);
   const latest=Date.parse(current.at(-1)?.time),suffix=[];
   for(let t=latest;merged.has(t)&&suffix.length<maxBars;t-=MINUTE)suffix.unshift(merged.get(t));
   if(suffix.length>current.length)windows.set(symbol,suffix);
   recovery.set(symbol,suffix.length>current.length?'RECOVERED_CONTIGUOUS_SUFFIX':'NO_CONTIGUOUS_BACKFILL');
  }).catch(()=>{if(!closed&&generation===epoch)recovery.set(symbol,'FAILED');}).finally(()=>{activeRecovery--;});
 }
 function observation(event,revision=false){
  if(health.status!=='streaming'||event?.mode!=='LIVE'||event.feed!=='iex'||
     event.eventType!=='bar'||!symbols.has(event.symbol)||!validEventTimestamp(event.exchangeEventTime)||
     event.quality?.outOfOrder||!event.bar)return;
  const start=Date.parse(event.exchangeEventTime);
  const received=Date.parse(event.receivedAt);
  if(start%MINUTE!==0||!Number.isFinite(received)||start+MINUTE>received||received>now()||
     received-start-MINUTE>MAX_AGE||now()-start-MINUTE>MAX_AGE)return;
  const {open,high,low,close,volume}=event.bar;
  if(![open,high,low,close].every(x=>Number.isFinite(x)&&x>0)||low>Math.min(open,close)||high<Math.max(open,close))return;
  let bars=windows.get(event.symbol)||[];
  const prior=bars.at(-1);
  const item={time:new Date(start).toISOString(),open,high,low,close,volume:Number.isFinite(volume)&&volume>=0?volume:null};
  if(revision){
   const index=bars.findIndex(b=>b.time===item.time);
   if(index<0||JSON.stringify(bars[index])===JSON.stringify(item))return;
   const previous=bars[index];bars[index]=item;correctionsApplied++;
   signalStore.append({type:'BAR_REVISION',symbol:event.symbol,barStart:item.time,observedAt:new Date(now()).toISOString(),previous,revised:item});
   recordSignals(event.symbol,bars,'BAR_REVISION');return;
  }
  if(prior&&start<=Date.parse(prior.time))return;
  const gap=!prior||start-Date.parse(prior.time)!==MINUTE;
  if(gap){bars=[];lastSignals.delete(event.symbol);}
  bars.push(item);
  if(bars.length>maxBars)bars.shift();
  windows.set(event.symbol,bars);
  if(gap||bars.length<20)recover(event.symbol,start);
  recordSignals(event.symbol,bars,'COMPLETED_LIVE_BAR');
 }
 const onRevision=event=>observation(event,true);
 stream.on('health',onHealth);stream.on('observation',observation);stream.on('bar-revision',onRevision);
 function snapshot(){
  const asOf=now();
  return {schemaVersion:1,methodVersion:'live-iex-descriptive-v3',asOf:new Date(asOf).toISOString(),
   feed:'iex',coverage:'single-venue',transportStatus:health.status,interruptions:interrupted,correctionsApplied,
   note:'Completed observed 1-minute bars only; RSI uses trailing 14 changes, EMA seeded with SMA, return anomaly uses prior 20 returns; optional bounded raw IEX history before a live observation; no synthetic bars, guaranteed continuity, or prediction.',
   rows:[...symbols].map(symbol=>{
    const bars=windows.get(symbol)||[],last=bars.at(-1);
    const age=last?asOf-Date.parse(last.time)-MINUTE:null;
    const recovering=recovery.get(symbol)==='RECOVERING';
    const available=!recovering&&health.status==='streaming'&&age!==null&&age>=0&&age<=MAX_AGE;
    const status=recovering?'RECOVERING':!available?(last?'STALE':'WAITING'):bars.length<20?'WARMING_UP':'READY';
    const priorVolumes=bars.slice(-21,-1).map(b=>b.volume);
    const baseline=priorVolumes.length===20&&priorVolumes.every(v=>v!==null)?average(priorVolumes):null;
    const sma20=available&&bars.length>=20?average(bars.slice(-20).map(b=>b.close)):null;
    const indicators=liveIndicators(available?bars:[]);
    const relativeVolume=available&&baseline>0&&last.volume!==null?last.volume/baseline:null;
    return {symbol,status,recoveryStatus:recovery.get(symbol)||'NOT_ATTEMPTED',completedBars:bars.length,lastBarStart:last?.time??null,ageSeconds:age===null?null:Math.floor(age/1000),
     close:available?last.close:null,sma20,
     aboveSma20:sma20===null?null:last.close>sma20,
     relativeVolume,...indicators,signals:descriptiveSignals(indicators,relativeVolume),
     candlePattern:available?classifyCandlePattern(bars,bars.length-1,MINUTE):null,
     prediction:null};
   })};
 }
 return {snapshot,alerts:signalStore.snapshot,close(){closed=true;generation++;stream.off('health',onHealth);stream.off('observation',observation);stream.off('bar-revision',onRevision);windows.clear();}};
}
