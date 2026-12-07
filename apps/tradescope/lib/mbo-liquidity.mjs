export function quoteState(book) {
 if (book.status !== 'ready') return 'awaiting-reset';
 const [bid] = book.bids;
 const [ask] = book.asks;
 if (!bid && !ask) return 'empty';
 if (!bid || !ask) return 'one-sided';
 if (bid.priceTicks > ask.priceTicks) return 'crossed';
 if (bid.priceTicks === ask.priceTicks) return 'locked';
 return 'two-sided';
}

export function topOfBookMetrics(book, depthLevels = 5) {
 const quoteStatus = quoteState(book);
 if (quoteStatus !== 'two-sided' && quoteStatus !== 'locked') {
  return {quoteStatus,spreadTicks:null,midTicks:null,imbalance:null,micropriceTicks:null,depthImbalance:null};
 }
 const [bid] = book.bids, [ask] = book.asks;
 const bidDepth = book.bids.slice(0,depthLevels).reduce((sum,row)=>sum+row.quantity,0);
 const askDepth = book.asks.slice(0,depthLevels).reduce((sum,row)=>sum+row.quantity,0);
 const total = bid.quantity + ask.quantity;
 return {
  quoteStatus, spreadTicks:ask.priceTicks-bid.priceTicks,
  midTicks:(bid.priceTicks+ask.priceTicks)/2,
  imbalance:(bid.quantity-ask.quantity)/total,
  micropriceTicks:bid.priceTicks+(ask.priceTicks-bid.priceTicks)*bid.quantity/total,
  depthImbalance:(bidDepth-askDepth)/(bidDepth+askDepth)
 };
}

function imbalanceDelta(before, after) {
 const [oldBid] = before.bids, [oldAsk] = before.asks;
 const [bid] = after.bids, [ask] = after.asks;
 return (bid.priceTicks >= oldBid.priceTicks ? bid.quantity : 0) -
  (bid.priceTicks <= oldBid.priceTicks ? oldBid.quantity : 0) -
  (ask.priceTicks <= oldAsk.priceTicks ? ask.quantity : 0) +
  (ask.priceTicks >= oldAsk.priceTicks ? oldAsk.quantity : 0);
}

function contiguous(before, after, event) {
 return before.status === 'ready' && after.status === 'ready' &&
  after.sequence === before.sequence + 1 && event.action !== 'reset';
}

export function summarizeMboLiquidity(events, books, depthLevels) {
 const rows = books.map((book,index) => ({
  sequence:book.sequence,eventTimeNs:book.eventTimeNs,action:events[index].action,
  ...topOfBookMetrics(book,depthLevels)
 }));
 let validEventTransitions = 0;
 let quoteTransitions = 0;
 let ofi = 0;
 let executions = 0;
 let executedQuantity = 0;
 for (let i=1;i<books.length;i++) {
  const event = events[i];
  if (!contiguous(books[i-1],books[i],event)) continue;
  validEventTransitions++;
  if (event.action === 'execute') {
   executions++;
   executedQuantity += event.quantity;
  }
  if (rows[i-1].midTicks === null || rows[i].midTicks === null) continue;
  quoteTransitions++;
  ofi += imbalanceDelta(books[i-1],books[i]);
 }
 const totalTransitions = books.length - 1;
 const elapsed = Number(BigInt(books.at(-1).eventTimeNs)-BigInt(books[0].eventTimeNs))/1e9;
 const complete = elapsed > 0 && validEventTransitions === totalTransitions;
 return {
  depthLevels, fromSequence:books[0].sequence, throughSequence:books.at(-1).sequence,
  totalTransitions, validEventTransitions, quoteTransitions,
  orderFlowImbalance:totalTransitions > 0 && quoteTransitions === totalTransitions ? ofi : null,
  executionsPerSecond:complete ? executions/elapsed : null,
  executedSharesPerSecond:complete ? executedQuantity/elapsed : null,
  rows
 };
}

function findRestingOrder(book,id) {
 for (const [side,levels] of [['bid',book.bids],['ask',book.asks]]) {
  for (const level of levels) {
   if (level.orders.some(order=>order.orderId===id)) return {side,priceTicks:level.priceTicks};
  }
 }
 return null;
}

export function summarizeRetrospectiveMarkouts(events,books,horizonEvents) {
 const samples = [];
 let observedExecutions = 0;
 for (let i=1;i<events.length;i++) {
  const event = events[i];
  if (event.action !== 'execute') continue;
  observedExecutions++;
  const future = i+horizonEvents;
  if (future >= books.length) continue;
  let valid = true;
  for (let j=i;j<=future;j++) {
   if (!contiguous(books[j-1],books[j],events[j])) {valid=false;break;}
  }
  if (!valid) continue;
  const resting = findRestingOrder(books[i-1],event.orderId);
  const {midTicks} = topOfBookMetrics(books[future]);
  if (!resting || midTicks === null) continue;
  samples.push({
   sequence:event.sequence, eventTimeNs:event.eventTimeNs, restingSide:resting.side,
   priceTicks:resting.priceTicks, quantity:event.quantity, markSequence:books[future].sequence,
   midpointTicks:midTicks, signedMarkoutTicks:(midTicks-resting.priceTicks)*(resting.side==='bid'?1:-1)
  });
 }
 return {
  kind:'retrospective-mbo-markouts', horizonEvents, observedExecutions, observedSamples:samples.length,
  meanMarkoutTicks:samples.length ? samples.reduce((sum,row)=>sum+row.signedMarkoutTicks,0)/samples.length : null,
  samples
 };
}
