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
 return {
  throughSequence:base.throughSequence,
  cashDifferenceTicks:String(BigInt(candidate.cashTicks) - BigInt(base.cashTicks)),
  positionDifference:candidate.position - base.position,
  pnlDifferenceTicks:base.pnlTicks === null || candidate.pnlTicks === null ? null :
   String(BigInt(candidate.pnlTicks) - BigInt(base.pnlTicks))
 };
}
