// Evidence report from the existing chronological folds. No skill claim from fixture or
// truncated source data; threshold/independent holdout qualification is a separate gate.
export function predictiveValidationSummary(report,source,chart){
 const rows=Array.from({length:5},(_,i)=>{
  const horizon=i+1,entry=report?.walkForward?.horizons?.find(r=>r.horizon===horizon);
  const brier=entry?.brier,folds=Array.isArray(entry?.folds)?entry.folds:[];
  const chronology=folds.length>0&&folds.every(f=>Number.isFinite(Date.parse(f.trainThrough))&&Date.parse(f.trainThrough)<Date.parse(f.testFrom)&&Date.parse(f.testFrom)<=Date.parse(f.testThrough));
  const comparable=chronology&&!entry?.abstained&&Number.isFinite(brier?.pattern)&&Number.isFinite(brier?.unconditional)&&brier.unconditional>0;
  return {horizon,scoredN:entry?.scoredN??0,eligibleN:entry?.eligibleN??0,chronology,folds:folds.length,
   brierPattern:comparable?brier.pattern:null,brierUnconditional:comparable?brier.unconditional:null,
   relativeBrierSkill:comparable?1-brier.pattern/brier.unconditional:null,
   status:comparable?'EXPLORATORY_OOS':'INSUFFICIENT_OR_UNVERIFIED'};
 });
 return {schemaVersion:1,status:'NOT_PRODUCTION_QUALIFIED',source:chart.source,feed:chart.feed,interval:chart.interval,
  retrievedAt:source.fetchedAt??null,requestedStart:source.start??null,requestedEnd:source.end??null,partialHistory:!!(source.partialHistory||source.hasMore),
  completedBars:chart.quality.totalCompletedBars,method:report?.walkForward?.method??null,horizons:rows,
  limitations:['Chronological exploratory folds are not an independently held-out production acceptance dataset.','No transaction costs, profitability inference, or execution recommendation.']};
}
