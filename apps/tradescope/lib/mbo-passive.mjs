import {encodeMboEvents} from './mbo-dataset.mjs';
import {defaultMarketCoreBinary, reconstructMbo} from './market-core.mjs';
import {quoteState} from './mbo-liquidity.mjs';
import {mboExperimentIdentity} from './mbo-experiment-contract.mjs';
import {createMboLedger, mboBidMark} from './mbo-ledger.mjs';
import {mboExecutionCosts, normalizeMboOrder} from './mbo-simulation.mjs';

const configFields = ['sequence','throughSequence','side','quantity','limitPriceTicks','feeBps','rebateBps','latencyNs','cancelSequence','initialCashTicks','initialPosition','initialBasisTicks'];
const reason = {
 gap:'cancelled-on-gap', reset:'cancelled-on-reset', cancel:'cancelled'
};

export async function runMboPassive({manifest, events}, input, cli = defaultMarketCoreBinary()) {
 if (manifest.source.kind !== 'synthetic') throw new Error('Passive queue model requires the synthetic event contract');
 if (!input || typeof input !== 'object' || Array.isArray(input) ||
     Object.keys(input).some(key => !configFields.includes(key))) throw new Error('Invalid passive queue configuration');
 const {sequence, throughSequence = manifest.lastSequence, latencyNs = '0', cancelSequence = null} = input;
 const {initialCashTicks, initialPosition = 0, initialBasisTicks = '0'} = input;
 if (!Object.hasOwn(input,'initialCashTicks') && (Object.hasOwn(input,'initialPosition') || Object.hasOwn(input,'initialBasisTicks'))) {
  throw new Error('Starting inventory requires an explicit starting cash balance');
 }
 const opening = {initialCashTicks, initialPosition, initialBasisTicks};
 const ledger = Object.hasOwn(input,'initialCashTicks') ? createMboLedger(opening) : null;
 const order = normalizeMboOrder(input);
 if (order.limitPriceTicks === null) throw new Error('Passive queue requires a limit price');
 const start = events.findIndex(event => event.sequence === sequence);
 const end = events.findIndex(event => event.sequence === throughSequence);
 const cancel = cancelSequence === null ? -1 : events.findIndex(event => event.sequence === cancelSequence);
 if (start < 0 || end < start || (cancelSequence !== null && (cancel <= start || cancel > end)) ||
     typeof latencyNs !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(latencyNs)) {
  throw new Error('Choose observed submission, cutoff and optional cancellation events with valid latency');
 }
 const arrival = BigInt(events[start].eventTimeNs) + BigInt(latencyNs);
 const admitted = events.findIndex((event,index) => index >= start && index <= end &&
  BigInt(event.eventTimeNs) >= arrival);
 const expiresBeforeAdmission = cancel >= 0 && (admitted < 0 || cancel <= admitted);
 const willAttemptAdmission = admitted >= 0 && !expiresBeforeAdmission;
 const indices = [...new Set([...(willAttemptAdmission ? [admitted] : []),
  ...((willAttemptAdmission || ledger) ? [end] : [])])];
 const frames = indices.length ? await reconstructMbo(cli, encodeMboEvents(events), indices.map(index => events[index])) : [];
 const book = willAttemptAdmission ? frames[0] : null;
 const closingBook = frames.at(-1);
 const kind = 'hypothetical-mbo-passive';
 const experiment = mboExperimentIdentity({kind,manifest,throughSequence,methodVersion:'displayed-queue-v1',
  inputs:{sequence,latencyNs,cancelSequence,order,...(ledger ? {opening} : {})},frame:closingBook});
 const result = {
  schemaVersion:1, kind, manifest, throughSequence, experiment,
  submissionSequence:sequence, latencyNs, arrivalTimeNs:String(arrival), cancelSequence, order,
  status:'expired-before-arrival', admissionSequence:null, initialQuantityAhead:null, fills:[], journal:[],
  assumptions:['One independent synthetic post-only order queues behind displayed orders at its limit.',
   'Only recorded executions against later orders at the same price can fill the hypothesis after visible quantity ahead reaches zero.',
   'Sequence gaps and resets cancel the remainder. Cancellation takes effect before its selected event.',
   'Commission rounds up and rebates round down on aggregate fill notional. Hidden liquidity, venue calibration and market impact are outside the model.']
 };
 function finish() {
  const filledQuantity = result.fills.reduce((sum, fill) => sum + fill.quantity, 0);
  const totalNotionalTicks = filledQuantity * order.limitPriceTicks;
  return {...result, filledQuantity, unfilledQuantity:order.quantity-filledQuantity,
   totalNotionalTicks, ...mboExecutionCosts(totalNotionalTicks, order.feeBps, order.rebateBps),
   ...(ledger ? {portfolio:{opening, ...ledger.mark(mboBidMark(closingBook))}} : {})};
 }
 if (expiresBeforeAdmission) {
  result.status = 'cancelled-before-arrival';
  return finish();
 }
 if (admitted < 0) return finish();

 result.admissionSequence = book.sequence;
 if (book.status !== 'ready' || quoteState(book) === 'crossed') {
  result.status = 'book-unavailable';
  return finish();
 }
 const buy = order.side === 'buy';
 const opposite = (buy ? book.asks : book.bids)[0];
 const atLimit = (buy ? book.bids : book.asks).find(level => level.priceTicks === order.limitPriceTicks);
 if (opposite && (buy ? order.limitPriceTicks >= opposite.priceTicks : order.limitPriceTicks <= opposite.priceTicks)) {
  result.status = 'rejected-marketable';
  return finish();
 }
 if (!atLimit) {
  result.status = 'rejected-no-displayed-level';
  return finish();
 }

 const signed = buy ? 1 : -1;
 const maximumNotional = order.quantity * order.limitPriceTicks;
 const maxCosts = mboExecutionCosts(maximumNotional, order.feeBps, order.rebateBps);
 if (ledger && !ledger.canFill(signed * order.quantity, -BigInt(signed * maximumNotional) - BigInt(maxCosts.feeTicks))) {
  result.status = 'rejected-insufficient-cash-or-position';
  return finish();
 }

 const tracked = new Map(atLimit.orders.map(row => [row.orderId,{quantity:row.quantity,ahead:true}]));
 let ahead = atLimit.quantity;
 let remaining = order.quantity;
 let accruedFees = 0;
 result.initialQuantityAhead = ahead;
 result.status = 'expired-at-cutoff';
 result.journal.push({sequence:book.sequence, action:'posted', quantityAhead:ahead});
 const sameLevel = event => event.side === (buy ? 'bid' : 'ask') && event.priceTicks === order.limitPriceTicks;
 for (let i = admitted+1; i <= end && remaining > 0; i++) {
  const event = events[i];
  const action = i === cancel ? 'cancel' : event.action === 'reset' ? 'reset' :
   event.sequence !== events[i-1].sequence+1 ? 'gap' : null;
  if (action) {
   result.status = reason[action];
   result.journal.push({sequence:event.sequence, action:result.status, quantityAhead:ahead});
   break;
  }
  const resting = tracked.get(event.orderId);
  if (event.action === 'add' || event.action === 'replace') {
   const retained = resting?.ahead && sameLevel(event) && event.quantity <= resting.quantity;
   if (resting?.ahead) ahead -= resting.quantity - (retained ? event.quantity : 0);
   if (sameLevel(event)) tracked.set(event.orderId,{quantity:event.quantity,ahead:Boolean(retained)});
   else tracked.delete(event.orderId);
  } else if (resting) {
   if (resting.ahead) ahead -= event.quantity;
   else if (event.action === 'execute' && ahead === 0) {
    const quantity = Math.min(remaining,event.quantity);
    remaining -= quantity;
    const {feeTicks} = mboExecutionCosts((order.quantity-remaining) * order.limitPriceTicks, order.feeBps, order.rebateBps);
    const feeDelta = feeTicks - accruedFees;
    accruedFees = feeTicks;
    if (ledger && !ledger.tryFill(signed * quantity, -BigInt(signed * quantity * order.limitPriceTicks) - BigInt(feeDelta))) {
     throw new Error('Passive fill exceeded its initial portfolio reservation');
    }
    result.fills.push({sequence:event.sequence,eventTimeNs:event.eventTimeNs,
     priceTicks:order.limitPriceTicks,quantity,feeTicks:feeDelta,observedOrderId:event.orderId});
    if (!remaining) result.status = 'filled';
   }
   resting.quantity -= event.quantity;
   if (!resting.quantity) tracked.delete(event.orderId);
  }
  if (resting || sameLevel(event)) {
   result.journal.push({sequence:event.sequence, action:event.action, quantityAhead:ahead});
  }
 }
 return finish();
}
