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

export async function reconcileMboReference(dataset, referenceBytes, cli=defaultMarketCoreBinary()) {
 const reference=JSON.parse(referenceBytes.toString('utf8'));
 const {manifest,events}=dataset;
 if (!fields(reference,['schemaVersion','datasetSha256','depthLevels','snapshots'])||![1,2].includes(reference.schemaVersion)||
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
 let previous=0;
 const expected=snapshots.map(row=>{
  if (!fields(row,['sequence','status','bids','asks'])||!bySequence.has(row.sequence)||
      row.sequence<=previous||!atomic(row.sequence)||!states.includes(row.status)) {
   throw new Error('Reference snapshots require observed, increasing sequences and a valid book status');
  }
  previous=row.sequence;
  const seen=new Set();
  return {sequence:row.sequence,status:row.status,
   bids:referenceLevels(row.bids,'bids',depthLevels,orderQueues,seen),
   asks:referenceLevels(row.asks,'asks',depthLevels,orderQueues,seen)};
 });
 const books=await reconstructMbo(cli,encodeMboEvents(events),expected.map(row=>bySequence.get(row.sequence)));
 const checkpoints=books.map((book,index)=>{
  const {depth}=projectMboObservations(dataset,book,depthLevels);
  const row=expected[index];
  const differs=(actual,reference)=>JSON.stringify(actual)!==JSON.stringify(reference);
  const differences=differs(depth.status,row.status)?['status']:[];
  for(const side of ['bids','asks']) {
   const levels=row[side].map(({priceTicks,quantity})=>({priceTicks,quantity}));
   if(differs(depth[side],levels))differences.push(side);
   if(orderQueues&&differs(book[side].slice(0,depthLevels).map(level=>level.orders),
    row[side].map(level=>level.orders)))differences.push(side==='bids'?'bid-orders':'ask-orders');
  }
  return {sequence:book.sequence,matched:differences.length===0,differences};
 });
 return {schemaVersion:1,kind:'private-mbo-reference-reconciliation',
  datasetId:manifest.datasetId,datasetSha256:manifest.datasetSha256,
  referenceSha256:createHash('sha256').update(referenceBytes).digest('hex'),
  engineVersion:books[0].engineVersion??null,depthLevels,matched:checkpoints.every(row=>row.matched),
  checkpoints,scope:'operator-supplied-checkpoints',...(orderQueues?{orderQueues:true}:{})};
}
