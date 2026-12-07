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

// Release fixed child quantities on an event clock. A slice uses the first
// observed event at or after its due time and never reads a later book.
export function scheduleMboSlices(events, finalIndex, specification) {
 const keys = ['startSequence','side','quantity','slices','intervalNs','latencyNs',
  'limitPriceTicks','maxSpreadTicks','feeBps','timeInForce','rebateBps','slippageTicks'];
 if (!specification || typeof specification !== 'object' || Array.isArray(specification) ||
     Object.keys(specification).some(key => !keys.includes(key))) throw new Error('Unsupported execution schedule');
 const {startSequence, side, quantity, slices, intervalNs, ...options} = specification;
 const start = events.findIndex(event => event.sequence === startSequence);
 if (start < 0 || start > finalIndex || !['buy','sell'].includes(side) ||
     !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000 ||
     !Number.isSafeInteger(slices) || slices < 1 || slices > Math.min(63, quantity) ||
     typeof intervalNs !== 'string' || !/^[1-9][0-9]{0,18}$/.test(intervalNs)) {
  throw new Error('Choose a start event, order side, quantity, slice count and positive intervalNs');
 }
 const origin = BigInt(events[start].eventTimeNs);
 const cadence = BigInt(intervalNs);
 const perSlice = Math.floor(quantity / slices);
 const extra = quantity % slices;
 const orders = [];
 let releasedQuantity = 0;
 let cursor = start;
 for (let slice = 0; slice < slices; slice++) {
  const due = origin + BigInt(slice) * cadence;
  while (cursor <= finalIndex && BigInt(events[cursor].eventTimeNs) < due) cursor++;
  if (cursor > finalIndex) break;
  const amount = perSlice + (slice < extra ? 1 : 0);
  orders.push({sequence:events[cursor].sequence, side, quantity:amount, ...options});
  releasedQuantity += amount;
 }
 return {
  orders,
  schedule:{kind:'fixed-time-slices-v1', startSequence, side, quantity, slices, intervalNs,
   releasedSlices:orders.length, releasedQuantity, unreleasedQuantity:quantity-releasedQuantity}
 };
}
