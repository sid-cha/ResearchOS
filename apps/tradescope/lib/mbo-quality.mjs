import {encodeMboEvents} from './mbo-dataset.mjs';
import {auditMboPartitions, defaultMarketCoreBinary, reconstructMbo} from './market-core.mjs';
import {quoteState} from './mbo-liquidity.mjs';

function coverageReport({manifest,events}, reconstruction) {
 const gaps = [];
 const counts = {reset:0,add:0,replace:0,cancel:0,execute:0};
 let previous = null;
 let ready = false;
 let readyEvents = 0;
 let longestReady = 0;
 let readyStreak = 0;
 for (const event of events) {
  counts[event.action]++;
  if (previous && event.sequence !== previous.sequence+1) {
   gaps.push({after:previous.sequence,before:event.sequence,missingSequenceCount:event.sequence-previous.sequence-1});
   ready = false;
   readyStreak = 0;
  }
  if (event.action === 'reset') {
   ready = true;
   readyStreak = 0;
  }
  if (ready) {
   readyEvents++;
   readyStreak++;
   longestReady = Math.max(longestReady, readyStreak);
  }
  previous = event;
 }
 const last = events.at(-1);
 return {
  schemaVersion:1,kind:'mbo-coverage-report',datasetId:manifest.datasetId,
  datasetSha256:manifest.datasetSha256 ?? manifest.sha256,sourceKind:manifest.source.kind,
  coverageScope:'provided-session-capture',
  entitlementStatus:manifest.entitlementStatus ?? 'synthetic-demonstration',
  instrument:manifest.instrument,session:manifest.session,
  firstEventTimeNs:events[0].eventTimeNs,lastEventTimeNs:last.eventTimeNs,
  firstSequence:events[0].sequence,lastSequence:last.sequence,
  counts,gaps,readyEvents,awaitingResetEvents:events.length-readyEvents,longestReady,
  ...(manifest.receiveCoverage ? {receiveCoverage:manifest.receiveCoverage} : {}),
  ...(manifest.sourceFrameCoverage ? {sourceFrameCoverage:manifest.sourceFrameCoverage} : {}),
  reconstruction
 };
}

export async function inspectMboQuality(dataset, cli = defaultMarketCoreBinary()) {
 const {events} = dataset;
 let reconstruction;
 try {
  const [book] = await reconstructMbo(cli,encodeMboEvents(events),[events.at(-1)]);
  reconstruction = {status:'model-checked',engineVersion:book.engineVersion ?? null,finalQuoteStatus:quoteState(book)};
 } catch (error) {
  reconstruction = {status:error.status === 503 ? 'engine-unavailable' : 'model-check-failed'};
 }
 return coverageReport(dataset,reconstruction);
}

export async function inspectMboQualityBatch(datasets, cli = defaultMarketCoreBinary()) {
 try {
  const rows = await auditMboPartitions(cli,datasets);
  return {schemaVersion:1,kind:'mbo-partition-quality',engineMode:'native-batch',partitions:rows.map((row,index)=>{
   const dataset=datasets[index];
   const {status,engineVersion,failedEventIndex,finalQuoteStatus}=row;
   return coverageReport(dataset,{status,engineVersion,...(status==='model-checked'?{finalQuoteStatus}:{
    failedSequence:dataset.events[failedEventIndex].sequence
   })});
  })};
 } catch (error) {
  if (error.status !== 502 && error.status !== 503) throw error;
  const partitions = [];
  for (const dataset of datasets) partitions.push(await inspectMboQuality(dataset,cli));
  return {schemaVersion:1,kind:'mbo-partition-quality',engineMode:'individual-check-fallback',partitions};
 }
}
