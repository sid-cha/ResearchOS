import {encodeMboEvents} from './mbo-dataset.mjs';
import {defaultMarketCoreBinary, reconstructMbo} from './market-core.mjs';
import {maxSpreadDecision, scheduleMboSlices} from './mbo-strategy.mjs';
import {normalizeMboOrder, simulateMboSweep} from './mbo-simulation.mjs';

function requireFields(value, fields) {
 if (!value || typeof value !== 'object' || Array.isArray(value) ||
     Object.keys(value).some(key => !fields.includes(key))) throw new Error('Unsupported scenario configuration');
}

function liquidity(levels, consumed) {
 return levels.map(level => {
  const orders = level.orders.map(order => ({
   ...order, quantity: Math.max(0, order.quantity - (consumed.get(order.orderId) ?? 0))
  }));
  return {...level, orders, quantity: orders.reduce((total, order) => total + order.quantity, 0)};
 }).filter(level => level.quantity > 0);
}

function reserve(levels, fills, consumed) {
 let index = 0;
 for (const fill of fills) {
  while (levels[index].priceTicks !== (fill.observedPriceTicks ?? fill.priceTicks)) index++;
  let remaining = fill.quantity;
  for (const order of levels[index].orders) {
   const amount = Math.min(order.quantity, remaining);
   if (amount) consumed.set(order.orderId, (consumed.get(order.orderId) ?? 0) + amount);
   remaining -= amount;
   if (!remaining) break;
  }
 }
}

function markCheckpoint(book, cash, position) {
 const markPriceTicks = book.status === 'ready' ? book.bids[0]?.priceTicks ?? null : null;
 const equity = position === 0 || markPriceTicks !== null ? cash + BigInt(position) * BigInt(markPriceTicks ?? 0) : null;
 return {sequence:book.sequence, markPriceTicks, equityTicks:equity === null ? null : String(equity)};
}

function checkpointDrawdown(initialCash, checkpoints) {
 let peak = BigInt(initialCash);
 let largest = 0n;
 for (const {equityTicks} of checkpoints) {
  if (equityTicks === null) return null;
  const equity = BigInt(equityTicks);
  if (equity > peak) peak = equity;
  if (peak === 0n) continue;
  const drawdown = (peak - equity) * 10000n / peak;
  if (drawdown > largest) largest = drawdown;
 }
 return peak > 0n ? Number(largest) : null;
}

export async function runMboScenario({manifest, events}, configuration, cli = defaultMarketCoreBinary()) {
 requireFields(configuration, ['initialCashTicks','orders','throughSequence','schedule']);
 const {initialCashTicks, throughSequence = manifest.lastSequence} = configuration;
 const finalIndex = events.findIndex(event => event.sequence === throughSequence);
 if (finalIndex < 0) throw new Error('Scenario cutoff must select an observed event');
 if (Object.hasOwn(configuration,'orders') === Object.hasOwn(configuration,'schedule')) {
  throw new Error('Supply either explicit orders or one execution schedule');
 }
 const scheduledInput = Object.hasOwn(configuration,'schedule') ?
  scheduleMboSlices(events, finalIndex, configuration.schedule) : null;
 const orders = scheduledInput?.orders ?? configuration.orders;
 if (typeof initialCashTicks !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(initialCashTicks) ||
     !Array.isArray(orders) || !orders.length || orders.length > 63) {
  throw new Error('Supply decimal initialCashTicks and 1 to 63 orders');
 }
 const submitted = orders.map((item, id) => {
  requireFields(item, ['sequence','side','quantity','limitPriceTicks','feeBps','latencyNs','maxSpreadTicks','timeInForce','rebateBps','slippageTicks']);
  const {sequence, latencyNs = '0', maxSpreadTicks = null, ...order} = item ?? {};
  const index = events.findIndex(event => event.sequence === sequence);
  if (index < 0 || index > finalIndex || typeof latencyNs !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(latencyNs)) {
   throw new Error('Order submission requires a sequence within the scenario and decimal latencyNs');
  }
  if (maxSpreadTicks !== null && (!Number.isSafeInteger(maxSpreadTicks) ||
      maxSpreadTicks < 0 || maxSpreadTicks > 1000000000)) throw new Error('Invalid maximum spread');
  const normalized = normalizeMboOrder(order);
  const arrival = BigInt(events[index].eventTimeNs) + BigInt(latencyNs);
  const execution = events.findIndex((event, i) => i >= index && i <= finalIndex && BigInt(event.eventTimeNs) >= arrival);
  return {id:id + 1, sequence, index, latencyNs, maxSpreadTicks, arrival, execution, order:normalized};
 });
 const cutoffs = submitted.flatMap(row => [
  ...(row.maxSpreadTicks === null ? [] : [row.index]),
  ...(row.execution < 0 ? [] : [row.execution])
 ]);
 const indices = [...new Set([...cutoffs, finalIndex])].sort((a,b) => a-b);
 const books = await reconstructMbo(cli, encodeMboEvents(events), indices.map(i => events[i]));
 let cash = BigInt(initialCashTicks);
 let position = 0;
 let realized = 0n;
 const lots = [];
 let scanned = 0;
 const consumed = new Map();
 const journal = [];
 const checkpoints = new Map();
 const snapshots = new Map(indices.map((i, index) => [i, books[index]]));
 const decided = submitted.map(row => ({
  ...row, decision:maxSpreadDecision(snapshots.get(row.index), row.maxSpreadTicks)
 }));
 const scheduled = decided.filter(row => row.decision.triggered && row.execution >= 0).sort((a,b) =>
  a.execution - b.execution || (a.arrival < b.arrival ? -1 : a.arrival > b.arrival ? 1 : a.id - b.id));
 for (const row of scheduled) {
  for (; scanned <= row.execution; scanned++) {
   if (events[scanned].action === 'reset') consumed.clear();
  }
  const book = snapshots.get(row.execution);
  const side = row.order.side === 'buy' ? 'asks' : 'bids';
  const levels = liquidity(book[side], consumed);
  const result = simulateMboSweep({...book, [side]:levels}, row.order);
  const quantity = result.filledQuantity * (side === 'asks' ? 1 : -1);
  const change = BigInt(result.totalNotionalTicks) * (side === 'asks' ? -1n : 1n) - BigInt(result.feeTicks);
  const accepted = cash + change >= 0n && position + quantity >= 0;
  if (accepted) {
   cash += change;
   position += quantity;
   reserve(levels, result.fills, consumed);
   if (quantity > 0) lots.push({quantity, cost:-change});
   if (quantity < 0) {
    let remaining = -quantity;
    realized += change;
    while (remaining > 0) {
     const lot = lots[0];
     const sold = Math.min(remaining, lot.quantity);
     const basis = lot.cost * BigInt(sold) / BigInt(lot.quantity);
     realized -= basis;
     lot.cost -= basis;
     lot.quantity -= sold;
     remaining -= sold;
     if (lot.quantity === 0) lots.shift();
    }
   }
  }
  checkpoints.set(book.sequence, markCheckpoint(book, cash, position));
  journal.push({
   id:row.id, submissionSequence:row.sequence, arrivalTimeNs:String(row.arrival),
   executionSequence:book.sequence, order:row.order, decision:row.decision, status:accepted ? result.status : 'rejected',
   reason:accepted ? result.unfilledReason : 'insufficient-cash-or-position',
   fills:accepted ? result.fills : [], feeTicks:accepted ? result.feeTicks : 0,
   ...(row.order.rebateBps !== undefined || row.order.slippageTicks !== undefined ? {
    commissionTicks:accepted ? result.commissionTicks : 0,
    rebateTicks:accepted ? result.rebateTicks : 0,
    adverseSlippageTicks:accepted ? result.adverseSlippageTicks : 0
   } : {}),
   cashTicks:String(cash), position, realizedPnlTicks:String(realized)
  });
 }
 for (const row of decided.filter(item => !item.decision.triggered || item.execution < 0)) {
  journal.push({id:row.id, submissionSequence:row.sequence, arrivalTimeNs:String(row.arrival),
   executionSequence:null, order:row.order, decision:row.decision,
   status:row.decision.triggered ? 'expired-at-cutoff' : 'strategy-skipped', fills:[], feeTicks:0});
 }
 const end = snapshots.get(finalIndex);
 const finalCheckpoint = markCheckpoint(end, cash, position);
 checkpoints.set(end.sequence, finalCheckpoint);
 const equityCheckpoints = [...checkpoints.values()];
 const mark = finalCheckpoint.markPriceTicks;
 const basis = lots.reduce((total, lot) => total + lot.cost, 0n);
 const unrealized = position === 0 || mark !== null ? BigInt(position) * BigInt(mark ?? 0) - basis : null;
 return {
  schemaVersion:1, kind:'hypothetical-mbo-scenario', manifest, throughSequence, initialCashTicks,
  ...(scheduledInput ? {schedule:scheduledInput.schedule} : {}),
  orders:submitted.map(({id, sequence, latencyNs, maxSpreadTicks, order}) => ({id, sequence, latencyNs, maxSpreadTicks, ...order})),
  journal, cashTicks:String(cash), position, markPriceTicks:mark,
  realizedPnlTicks:String(realized), unrealizedPnlTicks:unrealized === null ? null : String(unrealized),
  pnlTicks:unrealized === null ? null : String(realized + unrealized),
  equityCheckpoints, maxCheckpointDrawdownBps:checkpointDrawdown(initialCashTicks, equityCheckpoints),
  checkpointDrawdownMethod:'Observed execution and final checkpoints, rounded down to whole basis points.',
  assumptions:[submitted.some(row => row.order.timeInForce === 'FOK') ?
   'Long-only snapshot sweeps; no borrowing. IOC fills available depth, while FOK requires a complete fill.' :
   'Long-only IOC orders; no borrowing.', 'Execution uses the first observed frame at or after arrival.',
   'Previously consumed order quantity stays reserved until reset. Historical events remain unchanged.',
   'Open positions use the final displayed best bid as a mark, without a liquidation assumption.',
   'FIFO lot cost includes buy fees. Partial lot allocations round down; residual basis stays with the lot.']
 };
}
