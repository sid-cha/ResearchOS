import {normalizeMboOrder} from './mbo-simulation.mjs';

// This decision uses only the historical book at submission.
export function maxSpreadDecision(book, maxSpreadTicks) {
 if (maxSpreadTicks === null) return {triggered:true, reason:null};
 const bid = book.bids[0]?.priceTicks;
 const ask = book.asks[0]?.priceTicks;
 if (book.status !== 'ready' || bid === undefined || ask === undefined || bid > ask) {
  return {triggered:false, reason:'two-sided-quote-unavailable'};
 }
 const triggered = ask - bid <= maxSpreadTicks;
 return {triggered, reason:triggered ? null : 'spread-exceeds-limit'};
}

function volumeTargets(quantity, slices, profile, events, start) {
 if (profile === null) {
  const base = Math.floor(quantity/slices), extra = quantity%slices;
  return Array.from({length:slices},(_,index)=>base+(index<extra?1:0));
 }
 const knownIndex = events.findIndex(event=>event.sequence===profile?.knownSequence);
 if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
     Object.keys(profile).length !== 2 || knownIndex < 0 || knownIndex > start ||
     !Array.isArray(profile.weights) || profile.weights.length !== slices ||
     Array.from(profile.weights).some(weight=>!Number.isSafeInteger(weight)||weight<1||weight>1000000)) {
  throw new Error('Provide one positive volume weight per slice with a known event at or before submission');
 }
 const sum = profile.weights.reduce((total,weight)=>total+weight,0);
 const allocations = profile.weights.map((weight,index)=>({
  index,count:Math.floor(quantity*weight/sum),remainder:quantity*weight%sum
 }));
 const remainder = quantity-allocations.reduce((total,row)=>total+row.count,0);
 const sorted = [...allocations].sort((a,b)=>b.remainder-a.remainder||a.index-b.index);
 for(let i=0;i<remainder;i++)sorted[i].count++;
 return allocations.map(row=>row.count);
}

function observedParticipation(events, start, maxParticipationBps) {
 let scanned = 0, ready = false, volume = 0n, used = 0n;
 return (end,target) => {
  for (;scanned<=end;scanned++) {
   const event = events[scanned];
   if (event.action === 'reset' || (scanned && event.sequence !== events[scanned-1].sequence+1)) {
    volume=0n;used=0n;ready=event.action==='reset';
   }
   if (ready && scanned>=start && event.action==='execute') volume+=BigInt(event.quantity);
  }
  const available = volume*BigInt(maxParticipationBps)/10000n-used;
  const take = available < BigInt(target) ? available : BigInt(target);
  used += take;
  return Number(take);
 };
}

// Release fixed child quantities on an event clock. A slice uses the first
// observed event at or after its due time and never reads a later book.
export function scheduleMboSlices(events, finalIndex, specification,atomic=()=>true) {
 const keys = ['startSequence','side','quantity','slices','intervalNs','latencyNs',
  'limitPriceTicks','maxSpreadTicks','feeBps','timeInForce','rebateBps','slippageTicks','volumeProfile','maxParticipationBps'];
 if (!specification || typeof specification !== 'object' || Array.isArray(specification) ||
     Object.keys(specification).some(key => !keys.includes(key))) throw new Error('Unsupported execution schedule');
 const {startSequence, side, quantity, slices, intervalNs, volumeProfile = null, maxParticipationBps = null, ...options} = specification;
 const start = events.findIndex(event => event.sequence === startSequence);
 if (start < 0 || start > finalIndex || !atomic(startSequence) ||
     (volumeProfile?.knownSequence!==undefined&&!atomic(volumeProfile.knownSequence))||!['buy','sell'].includes(side) ||
     !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000 ||
     !Number.isSafeInteger(slices) || slices < 1 || slices > Math.min(63, quantity) ||
     typeof intervalNs !== 'string' || !/^[1-9][0-9]{0,18}$/.test(intervalNs)) {
  throw new Error('Choose a start event, order side, quantity, slice count and positive intervalNs');
 }
 const origin = BigInt(events[start].eventTimeNs);
 const cadence = BigInt(intervalNs);
 const targets = volumeTargets(quantity,slices,volumeProfile,events,start);
 const normalized=normalizeMboOrder({side,quantity,...options});
 if (options.latencyNs !== undefined && (typeof options.latencyNs !== 'string' ||
     !/^(0|[1-9][0-9]{0,18})$/.test(options.latencyNs))) throw new Error('Invalid schedule latency');
 if (options.maxSpreadTicks != null && (!Number.isSafeInteger(options.maxSpreadTicks) ||
     options.maxSpreadTicks<0 || options.maxSpreadTicks>1000000000)) throw new Error('Invalid schedule spread');
 if (maxParticipationBps !== null && (!Number.isSafeInteger(maxParticipationBps) ||
     maxParticipationBps < 1 || maxParticipationBps > 10000)) throw new Error('Invalid participation cap');
 const specificationUsed={startSequence,side,quantity,slices,intervalNs,latencyNs:options.latencyNs??'0',
  maxSpreadTicks:options.maxSpreadTicks??null,...normalized,
  ...(volumeProfile?{volumeProfile}:{}),...(maxParticipationBps!==null?{maxParticipationBps}:{})};
 const participation = maxParticipationBps === null ? null : observedParticipation(events,start,maxParticipationBps);
 const orders = [];
 let releasedQuantity = 0;
 let withheldByParticipation = 0;
 let cursor = start;
 for (let slice = 0; slice < slices; slice++) {
  const due = origin + BigInt(slice) * cadence;
  while (cursor <= finalIndex && (!atomic(events[cursor].sequence)||BigInt(events[cursor].eventTimeNs) < due)) cursor++;
  if (cursor > finalIndex) break;
  const target = targets[slice];
  const amount = participation ? participation(cursor,target) : target;
  withheldByParticipation += target-amount;
  if (amount) orders.push({sequence:events[cursor].sequence, side, quantity:amount, ...options});
  releasedQuantity += amount;
 }
 return {
  orders,
  schedule:{kind:volumeProfile ? 'declared-volume-profile-v1' : 'fixed-time-slices-v1', startSequence, side, quantity, slices, intervalNs,
   ...(volumeProfile ? {volumeProfile} : {}),...(participation ? {maxParticipationBps,withheldByParticipation} : {}),
   releasedSlices:orders.length, releasedQuantity, unreleasedQuantity:quantity-releasedQuantity,specification:specificationUsed}
 };
}
