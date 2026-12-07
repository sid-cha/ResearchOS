import {mboExecutionCosts} from './mbo-simulation.mjs';
import {runMboPassive} from './mbo-passive.mjs';

export async function prepareMboPassivePortfolio(dataset, configuration, throughSequence, cli) {
 if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration) ||
     ['throughSequence','initialCashTicks','initialPosition','initialBasisTicks'].some(key=>Object.hasOwn(configuration,key))) {
  throw new Error('Configure a passive order without a separate cutoff or portfolio');
 }
 const study = await runMboPassive(dataset,{...configuration,throughSequence},cli);
 const {order,admissionSequence,cancelSequence,submissionSequence,arrivalTimeNs} = study;
 const settings = {sequence:submissionSequence,cancelSequence,latencyNs:study.latencyNs,...order};
 const stages = [];
 if (study.initialQuantityAhead !== null) {
  stages.push({kind:'passive-admission',executionSequence:admissionSequence,arrival:BigInt(arrivalTimeNs),priority:1,id:0});
  for (const fill of study.fills) {
   stages.push({kind:'passive-fill',executionSequence:fill.sequence,priority:0,fill});
  }
  const terminal = study.journal.at(-1);
  if (terminal?.action.startsWith('cancelled')) {
   stages.push({kind:'passive-cancel',executionSequence:terminal.sequence,priority:0,reason:terminal.action});
  }
 }
 const sign = order.side === 'buy' ? 1 : -1;
 const fullNotional = order.quantity*order.limitPriceTicks;
 const fullCosts = mboExecutionCosts(fullNotional,order.feeBps,order.rebateBps);
 let remaining = order.quantity;
 let paidFees = 0;
 let active = false;
 let status = study.initialQuantityAhead === null ? study.status : 'awaiting-admission';
 const journal = [];
 const fills = [];
 function reservation() {
  return {
   cash:active && sign===1 ? BigInt(remaining*order.limitPriceTicks + fullCosts.feeTicks - paidFees) : 0n,
   shares:active && sign===-1 ? remaining : 0,
   level:active ? order.side+':'+order.limitPriceTicks : null
  };
 }
 function apply(stage, ledger, consumed, reservations) {
  const sequence = stage.executionSequence;
  if (stage.kind === 'passive-admission') {
   const balances=ledger.balances();
   const conflict=reservations.levels.has(order.side+':'+order.limitPriceTicks);
   const cashRequired=sign===1 ? BigInt(fullNotional+fullCosts.feeTicks) : 0n;
   const sharesRequired=sign===-1 ? order.quantity : 0;
   active = !conflict && BigInt(balances.cashTicks)-reservations.cash>=cashRequired &&
    balances.position-reservations.shares>=sharesRequired &&
    ledger.canFill(sign*order.quantity,-BigInt(sign*fullNotional)-BigInt(fullCosts.feeTicks));
   status = active ? 'posted' : conflict ? 'rejected-overlapping-passive-level' : 'rejected-insufficient-cash-or-position';
   journal.push({sequence,status,...ledger.balances()});
  } else if (active && stage.kind === 'passive-cancel') {
   status = stage.reason;
   active = false;
   journal.push({sequence,status,...ledger.balances()});
  } else if (active && stage.kind === 'passive-fill') {
   const {fill} = stage;
   // A previous hypothetical sweep used this recorded resting order.
   // Cancel the mixed experiment's passive remainder rather than reuse that evidence.
   if (consumed.has(fill.observedOrderId)) {
    status = 'cancelled-overlap-with-hypothetical-depth';
    active = false;
    journal.push({sequence,status,...ledger.balances()});
    return;
   }
   const cashDelta = -BigInt(sign*fill.quantity*fill.priceTicks)-BigInt(fill.feeTicks);
   if (!ledger.tryFill(sign*fill.quantity,cashDelta)) {
    throw new Error('Reserved portfolio could not settle a passive fill');
   }
   remaining -= fill.quantity;
   paidFees += fill.feeTicks;
   fills.push(fill);
   active = remaining > 0;
   status = active ? 'partially-filled' : 'filled';
   journal.push({sequence,status,fill,...ledger.balances()});
  }
 }
 function finish(ledger) {
  if (active) {
   active = false;
   status = 'expired-at-cutoff';
   journal.push({sequence:throughSequence,status,...ledger.balances()});
  }
  return {settings,status,submissionSequence,admissionSequence,initialQuantityAhead:study.initialQuantityAhead,
   filledQuantity:order.quantity-remaining,unfilledQuantity:remaining,feeTicks:paidFees,fills,journal};
 }
 return {settings,stages,reservation,apply,finish};
}

export function totalPassiveReservations(portfolio) {
 let cash=0n, shares=0;
 const levels=new Set();
 for(const passive of portfolio) {
  const active=passive.reservation();
  cash+=active.cash;
  shares+=active.shares;
  if(active.level!==null)levels.add(active.level);
 }
 return {cash,shares,levels};
}
