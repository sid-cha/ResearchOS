import {createHash} from 'node:crypto';
import {PREDICTIVE_INTERVALS,DEFAULT_NEUTRAL_BAND_BPS} from './predictive-baseline.mjs';

function utc(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)){
  throw new Error('Expected a UTC timestamp with seconds');
 }
 const normalized=value.length===20?value.replace('Z','.000Z'):value;
 const epoch=Date.parse(normalized);
 if(!Number.isFinite(epoch)||new Date(epoch).toISOString()!==normalized)throw new Error('Invalid UTC timestamp');
 return normalized;
}

function label(value){
 if(typeof value!=='string'||value.trim().length===0||value.length>120)throw new Error('Expected a source or feed label');
 return value.trim();
}

export function createIntradaySnapshot(input){
 if(input?.schemaVersion!==1||typeof input.symbol!=='string'||!/^[A-Z0-9.:-]{1,24}$/.test(input.symbol)||
    !Object.hasOwn(PREDICTIVE_INTERVALS,input.interval)||input.adjustment!=='raw'||
    !Array.isArray(input.bars)||input.bars.length===0||input.bars.length>100000||
    !Array.isArray(input.calendar?.sessions)||input.calendar.sessions.length===0||input.calendar.sessions.length>5000){
  throw new Error('Expected a v1 snapshot with raw 1Min or 5Min bars and explicit exchange sessions');
 }
 const {symbol,interval}=input;
 const source=label(input.source),feed=label(input.feed),calendarSource=label(input.calendar.source);
 const capturedAt=utc(input.capturedAt),captureTime=Date.parse(capturedAt);
 const sessions=input.calendar.sessions.map(({open,close})=>({open:utc(open),close:utc(close)}))
  .sort((a,b)=>a.open.localeCompare(b.open));
 for(const [i,session] of sessions.entries()){
  if(session.close<=session.open||(i>0&&session.open<sessions[i-1].close)){
   throw new Error('Exchange sessions must have positive duration and cannot overlap');
  }
 }
 const bars=input.bars.map(({time,open,high,low,close,volume})=>{
  const validPrice=v=>Number.isFinite(v)&&v>=1e-9&&v<=1e9;
  if(![open,high,low,close].every(validPrice)||low>Math.min(open,close)||high<Math.max(open,close)||
     !Number.isSafeInteger(volume)||volume<0){
   throw new Error('Invalid OHLCV values');
  }
  return {time:utc(time),open,high,low,close,volume};
 }).sort((a,b)=>a.time.localeCompare(b.time));
 let corporateActions;
 if(input.corporateActions!==undefined){
  const actions=input.corporateActions;
  if(!Array.isArray(actions?.events)||actions.events.length>5000)throw new Error('Invalid corporate-action records');
  const events=actions.events.map(({kind,effectiveAt,knownAt,observedAt,sourceEventId,exDate,processDate})=>{
   if(!['split','dividend'].includes(kind))throw new Error('Unsupported corporate-action kind');
   const event={kind,effectiveAt:utc(effectiveAt),knownAt:knownAt===null?null:utc(knownAt)};
   if(knownAt===null){
    const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
     Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
    if(!validDay(exDate)||!validDay(processDate))throw new Error('Invalid corporate-action source dates');
    return {...event,observedAt:utc(observedAt),sourceEventId:label(sourceEventId),exDate,processDate};
   }
   if(event.knownAt>capturedAt)throw new Error('Corporate action was unavailable at snapshot capture');
   return event;
  }).sort((a,b)=>a.effectiveAt.localeCompare(b.effectiveAt)||a.kind.localeCompare(b.kind)||(a.knownAt??a.observedAt).localeCompare(b.knownAt??b.observedAt)||
   (a.sourceEventId??'').localeCompare(b.sourceEventId??''));
  corporateActions={source:label(actions.source),events};
 }
 const step=PREDICTIVE_INTERVALS[interval];
 let sessionIndex=0,actionIndex=0,previousTime=-Infinity;
 const actionEvents=corporateActions?.events??[];
 for(const bar of bars){
  const time=Date.parse(bar.time);
  while(sessionIndex<sessions.length&&bar.time>=sessions[sessionIndex].close)sessionIndex++;
  const session=sessions[sessionIndex];
  if(!session||bar.time<session.open||time+step>Date.parse(session.close)){
   throw new Error('Every bar must fit within a supplied exchange session');
  }
  if(time<previousTime+step||time+step>captureTime)throw new Error('Overlapping or incomplete snapshot bar');
  while(actionIndex<actionEvents.length&&actionEvents[actionIndex].effectiveAt<=bar.time)actionIndex++;
  if(actionIndex<actionEvents.length&&Date.parse(actionEvents[actionIndex].effectiveAt)<time+step){
   throw new Error('A raw bar straddles a corporate-action boundary');
  }
  previousTime=time;
 }
 const data={schemaVersion:1,symbol,interval,source,feed,adjustment:'raw',capturedAt,
  calendar:{source:calendarSource,sessions},bars,...(corporateActions?{corporateActions}:{})};
 const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex');
 return {...data,sha256};
}

export function replayIntradaySnapshot(snapshot,{asOf=snapshot?.capturedAt,oneWayCostBps=5}={}){
 const data=createIntradaySnapshot(snapshot);
 if(data.sha256!==snapshot.sha256)throw new Error('Snapshot checksum mismatch');
 const cutoff=utc(asOf);
 if(cutoff>data.capturedAt)throw new Error('Replay cutoff cannot exceed the snapshot capture time');
 if(!Number.isFinite(oneWayCostBps)||oneWayCostBps<0||oneWayCostBps>1000){
  throw new Error('One-way cost must be between 0 and 1000 bps');
 }
 const step=PREDICTIVE_INTERVALS[data.interval],cutoffTime=Date.parse(cutoff);
 const cost=oneWayCostBps/10000;
 const strategies={
  persistence:{trades:0,gross:0,net:0},
  alwaysLong:{trades:0,gross:0,net:0}
 };
 let sessionIndex=0,previousEpoch=-Infinity,previousClose=null,priorReturn=null;
 const actions=data.corporateActions?.events??[];
 let eligibleN=0,completedBarN=0,actionIndex=0,actionResets=0;
 for(const bar of data.bars){
  const epoch=Date.parse(bar.time);
  if(epoch+step>cutoffTime)break;
  completedBarN++;
  const previousSession=sessionIndex;
  while(bar.time>=data.calendar.sessions[sessionIndex].close)sessionIndex++;
  const previousActionIndex=actionIndex;
  while(actionIndex<actions.length&&actions[actionIndex].effectiveAt<=bar.time)actionIndex++;
  const actionBoundary=actionIndex!==previousActionIndex&&previousClose!==null;
  if(actionBoundary)actionResets++;
  const contiguous=!actionBoundary&&sessionIndex===previousSession&&epoch-previousEpoch===step;
  if(contiguous&&priorReturn!==null){
   eligibleN++;
   const closeToOpen=bar.close/bar.open;
   const gross=closeToOpen-1;
   const net=closeToOpen*(1-cost)/(1+cost)-1;
   strategies.alwaysLong.trades++;
   strategies.alwaysLong.gross+=gross;
   strategies.alwaysLong.net+=net;
   if(priorReturn>DEFAULT_NEUTRAL_BAND_BPS/10000){
    strategies.persistence.trades++;
    strategies.persistence.gross+=gross;
    strategies.persistence.net+=net;
   }
  }
  priorReturn=contiguous?bar.close/previousClose-1:null;
  previousClose=bar.close;
  previousEpoch=epoch;
 }
 return {
  schemaVersion:1,method:'next-open-one-bar-persistence-v1',snapshotSha256:data.sha256,
  symbol:data.symbol,interval:data.interval,source:data.source,feed:data.feed,calendarSource:data.calendar.source,
  adjustment:data.adjustment,asOf:cutoff,oneWayCostBps,completedBarN,eligibleN,
  corporateActions:data.corporateActions?{source:data.corporateActions.source,resets:actionResets,
   recordsWithoutPublicationTime:actions.filter(action=>action.knownAt===null).length}:null,
  strategies:Object.fromEntries(Object.entries(strategies).map(([name,{trades,gross,net}])=>[
   name,{trades,grossMeanBpsPerOpportunity:eligibleN?gross*10000/eligibleN:null,
    netMeanBpsPerOpportunity:eligibleN?net*10000/eligibleN:null}
  ])),
  limitations:[
   'Retrospective raw OHLCV and caller-supplied session windows; original data vintage is not established.',
   'Signals use the preceding completed close-to-close return. Fills assume next open and same-bar close, with flat exposure across gaps and sessions.',
   'Returns are equal-notional averages per eligible opportunity. Costs are a fixed assumption. Spreads and fill availability are unverified. Effective corporate actions reset raw-price history retrospectively. Original availability is unknown for records with a null knownAt.'
  ]
 };
}
