import {createHash} from 'node:crypto';
import {readNasdaqItchFrames} from './nasdaq-itch.mjs';
import {normalizePrivateMbo} from './private-mbo-store.mjs';
import {decodeMoldUdpCapture} from './nasdaq-moldudp64.mjs';

const orderChanges=new Set(['A','F','E','C','X','D','U']);
const systemCodes=new Set(['O','S','Q','M','E','C']);
const dayMilliseconds=86400000;

function localClock(settings) {
 const day=new Date(settings.dayStartUtc);
 if(!Number.isFinite(day.valueOf())||day.toISOString()!==settings.dayStartUtc||
    !/T0[45]:00:00\.000Z$/.test(settings.dayStartUtc)) {
  throw new Error('Specify the Nasdaq capture date’s Eastern midnight as UTC');
 }
 const eastern=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'});
 if(eastern.format(day)!=='00')throw new Error('Capture clock origin is not Eastern midnight for that date');
 const end=new Date(day.valueOf()+dayMilliseconds);
 if(eastern.format(end)!=='00')throw new Error('Captures spanning a clock transition are unsupported');
 return {origin:BigInt(day.valueOf())*1000000n,session:{startsAt:day.toISOString(),endsAt:end.toISOString()}};
}

function createProjection(settings) {
 const fields=['datasetId','instrumentId','symbol','dayStartUtc','capturedAt','rightsReference'];
 if(!settings||typeof settings!=='object'||Array.isArray(settings)||Object.keys(settings).length!==fields.length||
    !fields.every(key=>typeof settings[key]==='string')||!/^[A-Z0-9][A-Z0-9.:-]{0,7}$/.test(settings.symbol)) {
  throw new Error('Expected ITCH dataset identity, capture day and private source metadata');
 }
 const {origin,session}=localClock(settings);
 const active=new Map(),directory=new Map();
 let locate=null,frameCount=0,completeMessageDay=false,priorTime=0,sequence=0;
 let projected=[];
 function emit(frame,order) {
  if(frame.nanoseconds<priorTime)throw new Error('Selected ITCH book timestamps regressed');
  priorTime=frame.nanoseconds;
  projected.push({sequence:++sequence,eventTimeNs:String(origin+BigInt(frame.nanoseconds)),...order});
 }
 function add(frame,orderId,side) {
  if(active.has(orderId))throw new Error('ITCH added a duplicate open order reference');
  if(!/^[1-9][0-9]{0,18}$/.test(orderId))throw new Error('ITCH order reference exceeds the supported exact range');
  if(frame.price<1||frame.price>1000000000||frame.quantity<1||frame.quantity>1000000000) {
   throw new Error('ITCH order price or quantity exceeds MarketCore bounds');
  }
  active.set(orderId,{quantity:frame.quantity,side});
  emit(frame,{action:'add',orderId,side,priceTicks:frame.price,quantity:frame.quantity});
 }
 function consume(frame){
  projected=[];
  frameCount=frame.ordinal;
  if(completeMessageDay)throw new Error('ITCH input contains records after end of messages');
  if(frame.ordinal===1&&(frame.type!=='S'||frame.systemEvent!=='O'))throw new Error('ITCH capture must begin at start of messages');
  if(frame.type==='S') {
   if(!systemCodes.has(frame.systemEvent)||frame.locate!==0)throw new Error('Invalid ITCH system event');
   if(frame.systemEvent==='O') {
    if(frame.ordinal!==1)throw new Error('ITCH capture includes a second start of messages');
    emit(frame,{action:'reset'});
   }
   completeMessageDay=frame.systemEvent==='C';
  } else if(frame.type==='R') {
   if(!frame.locate||directory.has(frame.locate)&&directory.get(frame.locate)!==frame.symbol) {
    throw new Error('ITCH locate identifies multiple symbols or is missing');
   }
   directory.set(frame.locate,frame.symbol);
   if(frame.symbol===settings.symbol){
    if(!frame.locate||locate!==null&&locate!==frame.locate)throw new Error('ITCH symbol changed locate within the capture');
    locate=frame.locate;
   }
  } else if(orderChanges.has(frame.type)) {
   if((frame.type==='A'||frame.type==='F')&&frame.symbol===settings.symbol&&locate!==frame.locate) {
    throw new Error('ITCH book add precedes or contradicts the stock directory');
   }
   if(frame.locate!==locate)return projected;
   if(frame.type==='A'||frame.type==='F') {
    if(frame.symbol!==settings.symbol)throw new Error('ITCH add symbol and stock locate differ');
    add(frame,frame.orderId,frame.side);
    return projected;
   }
   const order=active.get(frame.orderId);
   if(!order)throw new Error('ITCH update references an unknown selected order');
   const full=frame.type==='D'||frame.type==='U';
   const quantity=full?order.quantity:frame.quantity;
   if(quantity<1||quantity>order.quantity)throw new Error('ITCH reduction exceeds the open quantity');
   if(frame.type==='C'&&(!['Y','N'].includes(frame.printable)||frame.executionPrice<1)) {
    throw new Error('Invalid ITCH execution-with-price marker');
   }
   emit(frame,{action:frame.type==='E'||frame.type==='C'?'execute':'cancel',orderId:frame.orderId,quantity});
   order.quantity-=quantity;
   if(order.quantity===0)active.delete(frame.orderId);
   if(frame.type==='U'){
    if(frame.replacementId===frame.orderId)throw new Error('ITCH replacement must change order reference');
    add(frame,frame.replacementId,order.side);
   }
  }
  return projected;
 }
 function finish(){
  if(locate===null||sequence<2)throw new Error('No selected ITCH instrument book events in this capture');
  return {session,frameCount,completeMessageDay,sequence};
 }
 return {consume,finish};
}

export {createProjection as createNasdaqItchProjection};

export function decodeNasdaqItchDataset(bytes,settings,{format='payload'}={}) {
 const projection=createProjection(settings);
 if(!['payload','moldudp64'].includes(format))throw new Error('Choose a supported ITCH capture framing');
 const capture=format==='moldudp64'?decodeMoldUdpCapture(bytes):{bytes};
 const events=[],ordinals=[];
 for(const frame of readNasdaqItchFrames(capture.bytes)){
  const projected=projection.consume(frame);
  if(events.length+projected.length>4096)throw new Error('ITCH projection exceeds 4096 book events');
  for(const event of projected){events.push(event);ordinals.push(frame.ordinal);}
 }
 const {session,frameCount,completeMessageDay}=projection.finish();
 return normalizePrivateMbo({schemaVersion:4,datasetId:settings.datasetId,
  source:{kind:'operator-import',provider:'Nasdaq',dataset:'TotalView-ITCH 5.0',
   sourceSha256:createHash('sha256').update(bytes).digest('hex'),capturedAt:settings.capturedAt,
   rightsReference:settings.rightsReference,permittedUse:'private-offline-research',redistribution:false},
  instrument:{id:settings.instrumentId,symbol:settings.symbol,venue:'XNAS',currency:'USD',tickSize:'0.0001'},session,events,
  sourceFrames:{kind:capture.transport?'itch-moldudp64-v1':'itch-file-ordinal-v1',frameCount,ordinals,completeMessageDay,
   ...(capture.transport?{transport:capture.transport}:{})}});
}

export function verifyNasdaqItchSource(stored,bytes,settings) {
 const source=stored.normalized.sourceFrames;
 if(!source)throw new Error('The stored dataset does not contain ITCH source evidence');
 const {manifest}=decodeNasdaqItchDataset(bytes,settings,{format:source.transport?'moldudp64':'payload'});
 const matched=manifest.datasetSha256===stored.manifest.datasetSha256;
 return {schemaVersion:1,kind:'private-itch-source-verification',datasetId:stored.manifest.datasetId,
  datasetSha256:stored.manifest.datasetSha256,decodedDatasetSha256:manifest.datasetSha256,matched,
  transportContinuity:matched&&source.transport?'checked-in-supplied-capture':'unverified'};
}
