import {DEFAULT_MBO_FIXTURE,listMboFixtures,loadMboFixture} from './mbo-fixtures.mjs';
import {runMboScenario} from './mbo-scenario.mjs';

function feeOn(notional, order) {
 return (notional*BigInt(order.feeBps)+9999n)/10000n-notional*BigInt(order.rebateBps??0)/10000n;
}

function historicalExecutions(events) {
 const resting=new Map(), evidence=new Map();
 let previous=0;
 for(const event of events) {
  if(event.action==='reset'||event.sequence!==previous+1)resting.clear();
  previous=event.sequence;
  if(event.action==='add'||event.action==='replace')resting.set(event.orderId,event);
  else if(event.action==='execute')evidence.set(event.sequence,{event,order:resting.get(event.orderId)});
 }
 return evidence;
}

function passiveAudit(report,dataset,index,cutoff,errors) {
 const moves=[], evidence=historicalExecutions(dataset.events.slice(0,cutoff+1)), used=new Set();
 const expected=report.experiment.inputs.passiveOrders;
 if(!Array.isArray(expected)||expected.length!==report.passiveOrders.length)errors.add('passive-specification-mismatch');
 for(const [slot,passive] of report.passiveOrders.entries()) {
  const order=passive.settings, buy=order.side==='buy', sign=buy?1:-1;
  if(JSON.stringify(expected?.[slot])!==JSON.stringify(order))errors.add('passive-specification-mismatch');
  const submitted=index.get(order.sequence);
  const arrival=submitted===undefined?null:BigInt(dataset.events[submitted].eventTimeNs)+BigInt(order.latencyNs);
  const eligible=arrival===null?-1:dataset.events.findIndex((event,i)=>
   i>=submitted&&i<=cutoff&&BigInt(event.eventTimeNs)>=arrival);
  const stopped=dataset.events.findIndex((event,i)=>i>eligible&&i<=cutoff&&(event.action==='reset'||
   i>0&&event.sequence!==dataset.events[i-1].sequence+1||event.sequence===order.cancelSequence));
  if(passive.admissionSequence!==null&&passive.admissionSequence!==dataset.events[eligible]?.sequence) {
   errors.add('passive-admission-clock-mismatch');
  }
  let active=false, filled=0, paid=0n, lastStep=-1;
  const observedFills=[];
  for(const [journalIndex,row] of passive.journal.entries()) {
   const at=index.get(row.sequence);
   if(at===undefined||at>cutoff||!Number.isSafeInteger(row.ledgerStep)&&row.status!=='expired-at-cutoff') {
    errors.add('passive-journal-outside-cutoff');
   }
   if(row.ledgerStep!==undefined) {
    if(row.ledgerStep<=lastStep)errors.add('passive-step-order');
    lastStep=row.ledgerStep;
   }
   let quantity=0, change=0n;
   if(row.status==='posted') {
    if(journalIndex!==0||at!==eligible||row.sequence!==passive.admissionSequence||row.fill)errors.add('invalid-passive-admission');
    active=true;
   } else if(row.fill) {
    const execution=evidence.get(row.sequence);
    const {fill}=row;
    const validQuantity=Number.isSafeInteger(fill.quantity)&&fill.quantity>0;
    if(!active||!execution?.order||used.has(row.sequence)||at<=eligible||stopped!==-1&&at>=stopped||
       !validQuantity||fill.quantity>execution.event.quantity||fill.sequence!==row.sequence||
       fill.eventTimeNs!==execution.event.eventTimeNs||fill.observedOrderId!==execution.event.orderId||
       fill.priceTicks!==order.limitPriceTicks||execution.order.priceTicks!==order.limitPriceTicks||
       execution.order.side!==(buy?'bid':'ask')) errors.add('invalid-passive-execution-evidence');
    if(!validQuantity)continue;
    used.add(row.sequence);
    observedFills.push(fill);
    filled+=fill.quantity;
    const cumulative=feeOn(BigInt(filled)*BigInt(order.limitPriceTicks),order);
    if(filled>order.quantity||BigInt(fill.feeTicks)!==cumulative-paid)errors.add('passive-quantity-or-fee-mismatch');
    quantity=sign*fill.quantity;
    change=-BigInt(quantity)*BigInt(order.limitPriceTicks)-(cumulative-paid);
    paid=cumulative;
    active=filled<order.quantity;
    if(row.status!==(active?'partially-filled':'filled'))errors.add('invalid-passive-lifecycle');
   } else active=false;
   const remaining=order.quantity-filled;
   const reserve=active?{level:order.side+':'+order.limitPriceTicks,
    cash:buy?BigInt(remaining)*BigInt(order.limitPriceTicks)+feeOn(BigInt(order.quantity)*BigInt(order.limitPriceTicks),order)-paid:0n,
    shares:buy?0:remaining}:null;
   if(row.ledgerStep!==undefined)moves.push({cash:change,shares:quantity,row,sequence:row.sequence,slot,reserve});
  }
  if(filled!==passive.filledQuantity||order.quantity-filled!==passive.unfilledQuantity||
     paid!==BigInt(passive.feeTicks)||JSON.stringify(observedFills)!==JSON.stringify(passive.fills)) {
   errors.add('passive-summary-mismatch');
  }
 }
 return moves;
}

function evidence(report) {
 const passiveFills=(report.passiveOrders??[]).reduce((sum,row)=>sum+row.filledQuantity,0);
 return {
  inputSha256:report.experiment.inputSha256, engineVersion:report.experiment.engine?.version ?? null,
  pnlTicks:report.pnlTicks, realizedPnlTicks:report.realizedPnlTicks,
  position:report.position, markedAtSequence:report.throughSequence,
  fills:report.journal.flatMap(row => row.fills).reduce((sum,row) => sum+row.quantity,passiveFills),
  ...(report.passiveOrders ? {passiveFills} : {}),
  ...(report.schedule ? {schedule:report.schedule,scheduleBenchmark:report.scheduleBenchmark} : {})
 };
}

export function auditMboScenario(report, dataset) {
 const errors = new Set();
 const index = new Map(dataset.events.map((event,position)=>[event.sequence,position]));
 const cutoff = index.get(report.throughSequence);
 const orders = new Map(report.orders.map(order=>[order.id,order]));
 let cash = BigInt(report.initialCashTicks);
 let position = 0;
 let last = -1;
 const mixed=Array.isArray(report.passiveOrders);
 const moves=mixed?passiveAudit(report,dataset,index,cutoff,errors):[];
 if (cutoff === undefined || report.manifest.sha256 !== dataset.manifest.sha256 ||
     report.manifest.source.kind !== 'synthetic') errors.add('dataset-or-cutoff-mismatch');
 const seen = new Set();
 for (const row of report.journal) {
  const order = orders.get(row.id);
  if (!order || seen.has(row.id)) {errors.add('missing-or-duplicate-order');continue;}
  seen.add(row.id);
  const submitted = index.get(order.sequence);
  if (submitted === undefined || submitted > cutoff || row.submissionSequence !== order.sequence) {
   errors.add('submission-outside-cutoff');
   continue;
  }
  const arrival = BigInt(dataset.events[submitted].eventTimeNs)+BigInt(order.latencyNs);
  const execution = row.executionSequence === null ? null : index.get(row.executionSequence);
  if (String(arrival) !== row.arrivalTimeNs) errors.add('arrival-clock-mismatch');
  if (execution === null) {
   if (row.fills.length || row.feeTicks !== 0) errors.add('fill-without-execution');
   continue;
  }
  const eligible = dataset.events.findIndex((event,i)=>i>=submitted&&i<=cutoff&&BigInt(event.eventTimeNs)>=arrival);
  if (execution === undefined || execution < last || execution !== eligible) errors.add('execution-outside-replay-clock');
  last = execution;
  const sign = order.side === 'buy' ? 1 : -1;
  const total = row.fills.reduce((sum,fill)=>sum+fill.quantity,0);
  if (total > order.quantity || (order.timeInForce === 'FOK' && total !== 0 && total !== order.quantity)) {
   errors.add('order-quantity-invariant');
  }
  if (row.fills.some(fill=>!Number.isSafeInteger(fill.quantity)||fill.quantity<=0 ||
      !Number.isSafeInteger(fill.priceTicks)||fill.priceTicks<=0 ||
      (order.limitPriceTicks !== null && sign*(fill.priceTicks-order.limitPriceTicks)>0))) errors.add('invalid-fill');
  const notional = row.fills.reduce((sum,fill)=>sum+fill.quantity*fill.priceTicks,0);
  if (!Number.isSafeInteger(notional) || notional < 0) {
   errors.add('invalid-notional');
   continue;
  }
  const gross = BigInt(notional);
  const fee = feeOn(gross,order);
  if (fee !== BigInt(row.feeTicks)) errors.add('fee-reconciliation-failed');
  moves.push({cash:-BigInt(sign)*gross-fee,shares:sign*total,row,sequence:row.executionSequence});
 }
 const reservations=new Map();
 let step=-1,sequence=0;
 if(mixed)moves.sort((a,b)=>a.row.ledgerStep-b.row.ledgerStep);
 for(const move of moves) {
  const {row}=move;
  if(mixed&&(!Number.isSafeInteger(row.ledgerStep)||row.ledgerStep<=step||move.sequence<sequence)) {
   errors.add('mixed-ledger-step-order');
  }
  step=row.ledgerStep;
  sequence=move.sequence;
  cash+=move.cash;
  position+=move.shares;
  if(move.slot!==undefined) {
   if(move.reserve)reservations.set(move.slot,move.reserve);
   else reservations.delete(move.slot);
  }
  const open=[...reservations.values()];
  if(open.reduce((sum,row)=>sum+row.cash,0n)>cash||open.reduce((sum,row)=>sum+row.shares,0)>position||
     new Set(open.map(row=>row.level)).size!==open.length)errors.add('passive-shared-reservation-failed');
  if (String(cash) !== row.cashTicks || position !== row.position || cash < 0n || position < 0) {
   errors.add('portfolio-reconciliation-failed');
  }
 }
 if (seen.size !== orders.size) errors.add('incomplete-order-journal');
 if (String(cash) !== report.cashTicks || position !== report.position) errors.add('closing-balance-mismatch');
 if (report.schedule) {
  const {quantity,releasedQuantity,unreleasedQuantity,releasedSlices} = report.schedule;
  const {filledQuantity,unfilledQuantity,plannedQuantity} = report.scheduleBenchmark;
  const journalQuantity = report.journal.flatMap(row=>row.fills).reduce((sum,fill)=>sum+fill.quantity,0);
  if (releasedSlices !== report.orders.length || releasedQuantity !== report.orders.reduce((sum,order)=>sum+order.quantity,0) ||
      releasedQuantity+unreleasedQuantity !== quantity || filledQuantity !== journalQuantity ||
      filledQuantity > releasedQuantity || filledQuantity+unfilledQuantity !== quantity || plannedQuantity !== quantity) {
   errors.add('schedule-quantity-reconciliation-failed');
  }
 }
 return {status:errors.size ? 'failed' : 'passed',checks:[
  'Synthetic dataset binding','Submission and arrival cutoff','Execution and quantity invariants',
  'Limit and fee reconciliation','Cash and position reconciliation',
  ...(mixed ? ['Passive historical execution evidence','Shared cash and share reserves'] : []),
  ...(report.schedule ? ['Schedule release and completion reconciliation'] : [])
 ],failures:[...errors]};
}

export async function reviewSyntheticExperiment(config) {
 if (!config || typeof config!=='object'||Array.isArray(config)) throw new Error('Expected a scenario configuration object');
 if (Object.hasOwn(config,'passiveOrder')) {
  throw new Error('Use the passiveOrders array for mixed Agent Desk review.');
 }
 const transitions = [];
 const stage = (name,status,details={}) => transitions.push({step:transitions.length+1,name,status,...details});
 stage('hypothesis','recorded',{question:'How does hypothetical execution change under higher commission or delayed arrival?'});
 const {datasetId=DEFAULT_MBO_FIXTURE,expectedInputSha256=null,...scenario}=config;
 if (expectedInputSha256!==null && (typeof expectedInputSha256!=='string'||!/^[a-f0-9]{64}$/.test(expectedInputSha256))) {
  throw new Error('Expected input fingerprint must be a SHA-256 hex digest');
 }
 if (!listMboFixtures().some(fixture=>fixture.id===datasetId)) {
  const disposition='abstained-unsupported-dataset';
  stage('data-check','unsupported');
  stage('report',disposition);
  return {schemaVersion:1,kind:'synthetic-experiment-review',disposition,manifest:null,
   configuration:null,baseline:null,challenges:[],transitions,
   limitations:['Choose an allowlisted synthetic dataset for quantitative review.']};
 }
 const dataset = await loadMboFixture(datasetId);
 stage('data-check','passed',{datasetId:dataset.manifest.datasetId,datasetSha256:dataset.manifest.sha256,source:'synthetic'});
 stage('specification','bounded',{maxEngineRuns:4,retryLimit:0,negativeControl:'Arrivals after the observation cutoff'});
 const baseline = await runMboScenario(dataset,scenario);
 const {initialCashTicks, throughSequence} = baseline;
 const orders = baseline.orders.map(({id, ...order}) => order);
 const schedule = baseline.schedule ? scenario.schedule : null;
 const passiveOrders=baseline.passiveOrders?.map(({settings:{timeInForce,...settings}})=>settings);
 const sameInput = {initialCashTicks,throughSequence,...(schedule ? {schedule} : {orders}),
  ...(passiveOrders?{passiveOrders}:{})};
 const changeOrder = edit => ({...sameInput,...(schedule?{schedule:edit(schedule)}:{orders:orders.map(edit)}),
  ...(passiveOrders?{passiveOrders:passiveOrders.map(edit)}:{})});
 const deadline = BigInt(dataset.events.find(event=>event.sequence===throughSequence).eventTimeNs) -
  BigInt(dataset.events[0].eventTimeNs)+1n;
 const variants = [
  {name:'Higher fees',configuration:changeOrder(order=>({...order,feeBps:Math.min(10000,(order.feeBps??0)+5)}))},
  {name:'Added execution latency',configuration:changeOrder(order=>{
   const delayed=BigInt(order.latencyNs??'0')+1000000000n;
   return {...order,latencyNs:String(delayed>9999999999999999999n?9999999999999999999n:delayed)};
  })},
  {name:'After-cutoff negative control',configuration:changeOrder(order=>({...order,latencyNs:String(deadline)})),
   requireNoExecution:true}
 ];
 const baselineAudit = auditMboScenario(baseline,dataset);
 if (expectedInputSha256) {
  baselineAudit.checks.push('Input fingerprint matches the supplied reference');
  if (expectedInputSha256!==baseline.experiment.inputSha256) {
   baselineAudit.status='failed';
   baselineAudit.failures.push('reference-input-fingerprint-mismatch');
  }
 }
 stage('baseline','completed',{inputSha256:baseline.experiment.inputSha256});
 const challenges = [];
 if (baselineAudit.status === 'passed') {
  for (const variant of variants) {
   const report = await runMboScenario(dataset,variant.configuration);
   const validation = auditMboScenario(report,dataset);
   if (variant.requireNoExecution) {
    validation.checks.push('No execution or ledger change after cutoff');
    if (report.position !== 0 || report.cashTicks !== initialCashTicks ||
        report.journal.some(row=>row.executionSequence !== null || row.fills.length) ||
        report.passiveOrders?.some(row=>row.admissionSequence!==null||row.filledQuantity>0)) {
     validation.status='failed';
     validation.failures.push('after-cutoff-control-executed');
    }
   }
   challenges.push({name:variant.name,...evidence(report),validation});
  }
 }
 stage('challenges',challenges.length ? 'completed' : 'skipped',{runs:challenges.length});
 const failed = baselineAudit.status !== 'passed' || challenges.some(row=>row.validation.status!=='passed');
 const baselineEvidence = evidence(baseline);
 const disposition = failed ? 'rejected-validation' : baselineEvidence.fills === 0 ?
  'abstained-no-baseline-fills' : 'human-review-required';
 stage('validation',failed?'failed':'passed');
 stage('report',disposition);
 return {
  schemaVersion:1, kind:'synthetic-experiment-review', disposition,
  manifest:baseline.manifest, configuration:{datasetId,...sameInput,...(expectedInputSha256?{expectedInputSha256}:{})},
  baseline:{...baselineEvidence,validation:baselineAudit}, challenges, transitions,
  limitations:['Bounded deterministic stress checks on a synthetic feed.',
   'Fees increase by up to five basis points and latency by up to one second. The negative control moves every arrival beyond the cutoff.',
   'The challenges exercise execution assumptions on one synthetic dataset. Generalization and predictive performance remain unverified.']
 };
}
