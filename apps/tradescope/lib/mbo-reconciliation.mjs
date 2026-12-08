import {createHash} from 'node:crypto';
import {encodeMboEvents,mboCutoffFilter} from './mbo-dataset.mjs';
import {defaultMarketCoreBinary, reconstructMbo} from './market-core.mjs';
import {projectMboObservations} from './mbo-observations.mjs';

const states=['awaiting-reset','empty','one-sided','crossed','locked','two-sided'];
const fields=(row,keys)=>row && typeof row==='object' && !Array.isArray(row) &&
 Object.keys(row).length===keys.length && keys.every(key=>Object.hasOwn(row,key));

function referenceLevels(levels,side,depth,orderQueues,seen) {
 if (!Array.isArray(levels)||levels.length>depth) throw new Error('Reference depth exceeds the selected window');
 return levels.map((level,index)=>{
  const previous=levels[index-1]?.priceTicks;
  if (!fields(level,['priceTicks','quantity',...(orderQueues?['orders']:[])])||!Number.isSafeInteger(level.priceTicks)||
      level.priceTicks<1||level.priceTicks>1000000000||!Number.isSafeInteger(level.quantity)||
      level.quantity<1||level.quantity>4096000000000||
      (index>0&&(side==='bids'?level.priceTicks>=previous:level.priceTicks<=previous))) {
   throw new Error('Invalid fixed-point reference level or level ordering');
  }
  const {priceTicks,quantity}=level;
  if(!orderQueues)return {priceTicks,quantity};
  if(!Array.isArray(level.orders)||!level.orders.length||level.orders.length>4096)throw new Error('Invalid reference order queue');
  let sum=0;
  const orders=level.orders.map(order=>{
   if(!fields(order,['orderId','quantity'])||typeof order.orderId!=='string'||!/^[1-9][0-9]{0,18}$/.test(order.orderId)||
      seen.has(order.orderId)||seen.size>=4096||!Number.isSafeInteger(order.quantity)||order.quantity<1||order.quantity>1000000000) {
    throw new Error('Invalid or duplicate reference order');
   }
   seen.add(order.orderId);
   sum+=order.quantity;
   return {orderId:order.orderId,quantity:order.quantity};
  });
  if(sum!==quantity)throw new Error('Reference order queue does not sum to the displayed level');
  return {priceTicks,quantity,orders};
 });
}

function sourceResolver(sourceAxis,sourceFrames,events) {
 const transport=sourceFrames?.transport;
 const axis=transport?'moldudp64-message-sequence':'file-frame-ordinal';
 if(!sourceFrames||sourceAxis!==axis)throw new Error('Reference source axis does not match the capture');
 const first=BigInt(transport?.firstSequence??1);
 const last=BigInt(transport?.lastSequence??sourceFrames.frameCount);
 let previous=0n,cursor=0;
 return cutoff=>{
  if(typeof cutoff!=='string'||!/^[1-9][0-9]{0,19}$/.test(cutoff))throw new Error('Use a positive decimal source cutoff string');
  const value=BigInt(cutoff);
  if(value<first||value>last||value<=previous)throw new Error('Source cutoffs must increase within the captured range');
  previous=value;
  const ordinal=Number(value-first+1n);
  while(cursor+1<events.length&&sourceFrames.ordinals[cursor+1]<=ordinal)cursor++;
  return events[cursor].sequence;
 };
}

export function parseMboReferenceBook(row,cutoffField,depthLevels,orderQueues){
 if(!fields(row,[cutoffField,'status','bids','asks'])||!states.includes(row.status)){
  throw new Error('Invalid reference snapshot fields or book status');
 }
 const seen=new Set();
 return {status:row.status,bids:referenceLevels(row.bids,'bids',depthLevels,orderQueues,seen),
  asks:referenceLevels(row.asks,'asks',depthLevels,orderQueues,seen)};
}

export function compareMboReferenceBook(dataset,book,row,depthLevels,orderQueues){
 const {depth}=projectMboObservations(dataset,book,depthLevels);
 const differs=(actual,reference)=>JSON.stringify(actual)!==JSON.stringify(reference);
 const differences=differs(depth.status,row.status)?['status']:[];
 for(const side of ['bids','asks']){
  const levels=row[side].map(({priceTicks,quantity})=>({priceTicks,quantity}));
  if(differs(depth[side],levels))differences.push(side);
  if(orderQueues&&differs(book[side].slice(0,depthLevels).map(level=>level.orders),
   row[side].map(level=>level.orders)))differences.push(side==='bids'?'bid-orders':'ask-orders');
 }
 return differences;
}

export async function reconcileMboReference(dataset, referenceBytes, cli=defaultMarketCoreBinary()) {
 const reference=JSON.parse(referenceBytes.toString('utf8'));
 const {manifest,events}=dataset;
 const sourceMode=reference!==null&&typeof reference==='object'&&Object.hasOwn(reference,'sourceAxis');
 if (!fields(reference,['schemaVersion','datasetSha256','depthLevels','snapshots',...(sourceMode?['sourceAxis']:[])])||
     ![1,2].includes(reference.schemaVersion)||(sourceMode&&reference.schemaVersion!==2)||
     reference.datasetSha256!==manifest.datasetSha256||manifest.source.kind!=='operator-import') {
  throw new Error('Reference must bind to the verified private dataset fingerprint');
 }
 const {depthLevels,snapshots}=reference;
 const orderQueues=reference.schemaVersion===2;
 if (!Number.isInteger(depthLevels)||depthLevels<1||depthLevels>20||
     !Array.isArray(snapshots)||snapshots.length<1||snapshots.length>32) {
  throw new Error('Supply 1 to 32 reference snapshots and a depth of 1 to 20 levels');
 }
 const bySequence=new Map(events.map(event=>[event.sequence,event]));
 const atomic=mboCutoffFilter(manifest);
 const resolveSource=sourceMode?sourceResolver(reference.sourceAxis,dataset.sourceFrames,events):null;
 let previous=0;
 const expected=snapshots.map(row=>{
  const expected=parseMboReferenceBook(row,sourceMode?'sourceCutoff':'sequence',depthLevels,orderQueues);
  const sequence=resolveSource?resolveSource(row.sourceCutoff):row.sequence;
  if (!bySequence.has(sequence)||(!sourceMode&&sequence<=previous)||!atomic(sequence)) {
   throw new Error('Reference snapshots require observed, increasing sequences and a valid book status');
  }
  previous=sequence;
  return {sequence,...expected,...(sourceMode?{sourceCutoff:row.sourceCutoff}:{})};
 });
 const sequences=[...new Set(expected.map(row=>row.sequence))];
 const books=await reconstructMbo(cli,encodeMboEvents(events),sequences.map(sequence=>bySequence.get(sequence)));
 const booksBySequence=new Map(books.map(book=>[book.sequence,book]));
 const checkpoints=expected.map(row=>{
  const book=booksBySequence.get(row.sequence);
  const differences=compareMboReferenceBook(dataset,book,row,depthLevels,orderQueues);
  return {sequence:book.sequence,...(sourceMode?{sourceCutoff:row.sourceCutoff}:{}),matched:differences.length===0,differences};
 });
 return {schemaVersion:1,kind:'private-mbo-reference-reconciliation',
  datasetId:manifest.datasetId,datasetSha256:manifest.datasetSha256,
  referenceSha256:createHash('sha256').update(referenceBytes).digest('hex'),
  engineVersion:books[0].engineVersion??null,depthLevels,matched:checkpoints.every(row=>row.matched),
  checkpoints,scope:'operator-supplied-checkpoints',...(orderQueues?{orderQueues:true}:{}),
  ...(sourceMode?{sourceAxis:reference.sourceAxis}:{})};
}
