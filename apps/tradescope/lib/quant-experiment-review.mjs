import {loadMboDataset} from './mbo-dataset.mjs';
import {runMboScenario} from './mbo-scenario.mjs';
import {mboExecutionCosts} from './mbo-simulation.mjs';

function evidence(report) {
 return {
  inputSha256:report.experiment.inputSha256, engineVersion:report.experiment.engine?.version ?? null,
  pnlTicks:report.pnlTicks, realizedPnlTicks:report.realizedPnlTicks,
  position:report.position, markedAtSequence:report.throughSequence,
  fills:report.journal.flatMap(row => row.fills).reduce((sum,row) => sum+row.quantity,0)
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
  const fees = mboExecutionCosts(notional,order.feeBps,order.rebateBps);
  if (fees.feeTicks !== row.feeTicks) errors.add('fee-reconciliation-failed');
  cash -= BigInt(sign)*BigInt(notional)+BigInt(fees.feeTicks);
  position += sign*total;
  if (String(cash) !== row.cashTicks || position !== row.position || cash < 0n || position < 0) {
   errors.add('portfolio-reconciliation-failed');
  }
 }
 if (seen.size !== orders.size) errors.add('incomplete-order-journal');
 if (String(cash) !== report.cashTicks || position !== report.position) errors.add('closing-balance-mismatch');
 return {status:errors.size ? 'failed' : 'passed',checks:[
  'Synthetic dataset binding','Submission and arrival cutoff','Execution and quantity invariants',
  'Limit and fee reconciliation','Cash and position reconciliation'
 ],failures:[...errors]};
}

export async function reviewSyntheticExperiment(config) {
 if (config && Object.hasOwn(config,'passiveOrder')) {
  throw new Error('Agent Desk reviews snapshot-only scenarios. Export mixed scenario evidence from Order Book Replay.');
 }
 const transitions = [];
 const stage = (name,status,details={}) => transitions.push({step:transitions.length+1,name,status,...details});
 stage('hypothesis','recorded',{question:'How does hypothetical execution change under higher commission or delayed arrival?'});
 const dataset = await loadMboDataset();
 stage('data-check','passed',{datasetId:dataset.manifest.datasetId,datasetSha256:dataset.manifest.sha256,source:'synthetic'});
 stage('specification','bounded',{maxEngineRuns:3,retryLimit:0});
 const baseline = await runMboScenario(dataset,config);
 const {initialCashTicks, throughSequence} = baseline;
 const orders = baseline.orders.map(({id, ...order}) => order);
 const variants = [
  {name:'Higher fees',orders:orders.map(order=>({...order,feeBps:Math.min(10000,order.feeBps+5)}))},
  {name:'Added execution latency',orders:orders.map(order=>{
   const delayed=BigInt(order.latencyNs)+1000000000n;
   return {...order,latencyNs:String(delayed>9999999999999999999n?9999999999999999999n:delayed)};
  })}
 ];
 const baselineAudit = auditMboScenario(baseline,dataset);
 stage('baseline','completed',{inputSha256:baseline.experiment.inputSha256});
 const challenges = [];
 if (baselineAudit.status === 'passed') {
  for (const variant of variants) {
   const report = await runMboScenario(dataset,{initialCashTicks,throughSequence,orders:variant.orders});
   challenges.push({name:variant.name,...evidence(report),validation:auditMboScenario(report,dataset)});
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
  manifest:baseline.manifest, configuration:{initialCashTicks,throughSequence,orders},
  baseline:{...baselineEvidence,validation:baselineAudit}, challenges, transitions,
  limitations:['Bounded deterministic stress checks on a synthetic feed.',
   'Fees increase by up to five basis points and latency by up to one second.',
   'The challenges test execution assumptions on one input. They do not test generalization or predictive performance.']
 };
}
