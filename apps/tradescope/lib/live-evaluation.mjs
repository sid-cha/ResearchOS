import {classifyCandlePattern} from './predictive-baseline.mjs';
import {validEventTimestamp} from './market-events.mjs';

const MINUTE=60000;
const MAX_AGE=180000;
const average=xs=>xs.reduce((s,x)=>s+x,0)/xs.length;

/** Bounded descriptive evaluations of completed, contiguous live IEX minute bars.
 * No historical backfill, trading instructions, or implied predictive accuracy.
 * A transport interruption discards incomplete continuity; same-time corrections
 * are not consumed (the provider's updated-bar channel is not subscribed). */
export function createLiveEvaluation({stream,now=Date.now,maxBars=201}={}){
 if(!stream||!Number.isInteger(maxBars)||maxBars<20||maxBars>1000)throw new TypeError('Invalid live evaluation bounds');
 const symbols=new Set(stream.getHealth().symbols||[]);
 const windows=new Map();
 let health=stream.getHealth();
 let interrupted=0;
 function onHealth(next){
  if(health.status==='streaming'&&next.status!=='streaming'){
   windows.clear();interrupted++;
  }
  health=next;
 }
 function observation(event){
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
  if(prior&&start<=Date.parse(prior.time))return;
  if(prior&&start-Date.parse(prior.time)!==MINUTE)bars=[];
  bars.push({time:new Date(start).toISOString(),open,high,low,close,volume:Number.isFinite(volume)&&volume>=0?volume:null});
  if(bars.length>maxBars)bars.shift();
  windows.set(event.symbol,bars);
 }
 stream.on('health',onHealth);stream.on('observation',observation);
 function snapshot(){
  const asOf=now();
  return {schemaVersion:1,methodVersion:'live-iex-descriptive-v1',asOf:new Date(asOf).toISOString(),
   feed:'iex',coverage:'single-venue',transportStatus:health.status,interruptions:interrupted,
   note:'Completed observed 1-minute bars only; no backfill, corrected bars, guaranteed continuity, or prediction.',
   rows:[...symbols].map(symbol=>{
    const bars=windows.get(symbol)||[],last=bars.at(-1);
    const age=last?asOf-Date.parse(last.time)-MINUTE:null;
    const available=health.status==='streaming'&&age!==null&&age>=0&&age<=MAX_AGE;
    const status=!available?(last?'STALE':'WAITING'):bars.length<20?'WARMING_UP':'READY';
    const priorVolumes=bars.slice(-21,-1).map(b=>b.volume);
    const baseline=priorVolumes.length===20&&priorVolumes.every(v=>v!==null)?average(priorVolumes):null;
    const sma20=available&&bars.length>=20?average(bars.slice(-20).map(b=>b.close)):null;
    return {symbol,status,completedBars:bars.length,lastBarStart:last?.time??null,ageSeconds:age===null?null:Math.floor(age/1000),
     close:available?last.close:null,sma20,
     aboveSma20:sma20===null?null:last.close>sma20,
     relativeVolume:available&&baseline>0&&last.volume!==null?last.volume/baseline:null,
     candlePattern:available?classifyCandlePattern(bars,bars.length-1,MINUTE):null,
     prediction:null};
   })};
 }
 return {snapshot,close(){stream.off('health',onHealth);stream.off('observation',observation);windows.clear();}};
}
