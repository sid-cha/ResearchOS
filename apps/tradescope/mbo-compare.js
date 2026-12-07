const decimalDifference=(base,candidate)=>base==null||candidate==null?null:String(BigInt(candidate)-BigInt(base));

function executionTotals(report) {
 if(!Array.isArray(report.journal))return null;
 const passive=report.passiveOrders??(report.passive?[report.passive]:[]);
 let filled=passive.reduce((total,row)=>total+row.filledQuantity,0);
 let fees=passive.reduce((total,row)=>total+BigInt(row.feeTicks),0n);
 for(const row of report.journal){
  if(!Array.isArray(row.fills)||!Number.isSafeInteger(row.feeTicks))return null;
  filled+=row.fills.reduce((total,fill)=>total+fill.quantity,0);
  fees+=BigInt(row.feeTicks);
 }
 return {filled,fees};
}

function sameScheduleBenchmark(base,candidate) {
 const a=base.scheduleBenchmark,b=candidate.scheduleBenchmark;
 return a&&b&&a.benchmarkSequence===b.benchmarkSequence&&a.benchmarkMidpointTicks===b.benchmarkMidpointTicks&&
  a.plannedQuantity===b.plannedQuantity&&a.filledQuantity===b.filledQuantity&&base.schedule?.side===candidate.schedule?.side;
}

export function compareMboReports(base, candidate) {
 if (base.experiment && candidate.experiment &&
     (base.experiment.methodVersion !== candidate.experiment.methodVersion ||
      base.experiment.engine?.version !== candidate.experiment.engine?.version)) {
  throw new Error('Comparison requires compatible experiment and engine versions');
 }
 if (JSON.stringify(base.manifest) !== JSON.stringify(candidate.manifest) ||
     base.initialCashTicks !== candidate.initialCashTicks || base.throughSequence !== candidate.throughSequence ||
     JSON.stringify(base.assumptions) !== JSON.stringify(candidate.assumptions)) {
  throw new Error('Comparison requires the same dataset, cutoff, initial cash and execution model');
 }
 const from=executionTotals(base),to=executionTotals(candidate);
 const drawdownBefore=base.maxCheckpointDrawdownBps,drawdownAfter=candidate.maxCheckpointDrawdownBps;
 return {
  throughSequence:base.throughSequence,
  baseInputSha256:base.experiment?.inputSha256??null,
  candidateInputSha256:candidate.experiment?.inputSha256??null,
  cashDifferenceTicks:decimalDifference(base.cashTicks,candidate.cashTicks),
  positionDifference:candidate.position - base.position,
  pnlDifferenceTicks:decimalDifference(base.pnlTicks,candidate.pnlTicks),
  filledShareDifference:from&&to?to.filled-from.filled:null,
  netFeeDifferenceTicks:from&&to?decimalDifference(from.fees,to.fees):null,
  maxCheckpointDrawdownDifferenceBps:drawdownBefore==null||drawdownAfter==null?null:drawdownAfter-drawdownBefore,
  scheduleShortfallDifferenceHalfTicks:sameScheduleBenchmark(base,candidate)?
   decimalDifference(base.scheduleBenchmark.shortfallHalfTicks,candidate.scheduleBenchmark.shortfallHalfTicks):null
 };
}
