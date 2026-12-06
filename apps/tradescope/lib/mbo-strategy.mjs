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
