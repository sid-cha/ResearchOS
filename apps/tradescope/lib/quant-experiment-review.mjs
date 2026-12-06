import {loadMboDataset} from './mbo-dataset.mjs';
import {runMboScenario} from './mbo-scenario.mjs';

function evidence(report) {
 return {pnlTicks:report.pnlTicks, realizedPnlTicks:report.realizedPnlTicks,
  position:report.position, markedAtSequence:report.throughSequence,
  fills:report.journal.flatMap(row => row.fills).reduce((sum, row) => sum + row.quantity, 0)};
}

export async function reviewSyntheticExperiment(config) {
 const dataset = await loadMboDataset();
 const baseline = await runMboScenario(dataset, config);
 const {initialCashTicks, throughSequence} = baseline;
 const orders = baseline.orders.map(({id, ...order}) => order);
 const variants = [
  {name:'Higher fees', orders:orders.map(order => ({...order, feeBps:Math.min(10000,order.feeBps + 5)}))},
  {name:'Added execution latency', orders:orders.map(order => {
   const time = BigInt(order.latencyNs);
   const delayed = time + 1000000000n;
   return {...order, latencyNs:String(delayed > 9999999999999999999n ? 9999999999999999999n : delayed)};
  })}
 ];
 const challenges = [];
 for (const variant of variants) {
  const result = await runMboScenario(dataset, {initialCashTicks, throughSequence, orders:variant.orders});
  challenges.push({name:variant.name, ...evidence(result)});
 }
 return {
  schemaVersion:1, kind:'synthetic-experiment-review', disposition:'human-review-required',
  manifest:baseline.manifest, configuration:{initialCashTicks, throughSequence, orders},
  baseline:evidence(baseline), challenges,
  limitations:['Bounded deterministic stress checks on a synthetic feed.',
   'Fees increase by up to five basis points and latency by up to one second.',
   'The experiment does not establish predictive performance or real execution quality.']
 };
}
