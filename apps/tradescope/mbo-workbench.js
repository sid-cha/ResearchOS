(()=>{
'use strict';

if(location.hash!=='#mbo-replay')return;

const byId=id=>document.getElementById(id);
const sequence=byId('mboSequence'), datasetPicker=byId('mboDataset');
const previous=byId('mboPrevious'),next=byId('mboNext');
const play=byId('mboPlay'),speed=byId('mboSpeed'),playbackStatus=byId('mboPlaybackStatus');
const order=byId('mboOrder'),fields=byId('mboOrderFields');
const status=byId('mboStatus'),book=byId('mboBook'),simulation=byId('mboSimulation');
const download=byId('mboDownload'),retry=byId('mboRetry');
const downloadDepth=byId('mboDownloadDepth');
const endpoint='/api/research/mbo/';
let manifest,result,activeRequest,lastOrder;
let datasetEvents=[], playbackTimer, playbackRun, activeDataset;

const element=(tag,text,className)=>{
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 if(className)node.className=className;
 return node;
};
const format=value=>Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:3}):'—';
const percent=value=>Number.isFinite(value)?format(value*100)+'%':'—';
function utc(value){
 const nanoseconds=BigInt(value);
 const milliseconds=new Date(Number(nanoseconds/1000000n)).toISOString();
 return milliseconds.slice(0,-1)+(nanoseconds%1000000n).toString().padStart(6,'0')+'Z';
}
async function read(path,signal){
 const timeout=AbortSignal.timeout(15000);
 const url=new URL(endpoint+path,location.origin);
 if(activeDataset&&path!=='fixtures')url.searchParams.set('datasetId',activeDataset);
 const response=await fetch(url,{cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout});
 const payload=await response.json().catch(()=>null);
 if(!response.ok||!payload)throw Error(payload?.error||'Replay requires the local TradeScope server and a MarketCore build.');
 return payload;
}
function table(headers,rows){
 const wrapper=element('div',null,'lab-table');
 const table=element('table'),head=element('thead'),heading=element('tr'),body=element('tbody');
 for(const title of headers){
  const cell=element('th',title);
  cell.scope='col';
  heading.append(cell);
 }
 for(const values of rows){
  const row=element('tr');
  for(const value of values)row.append(element('td',value));
  body.append(row);
 }
 head.append(heading);
 table.append(head,body);
 wrapper.append(table);
 return wrapper;
}
function metrics(values){
 const items=element('div',null,'lab-metrics');
 for(const [label,value] of values){
  const metric=element('dl',null,'lab-metric');
  metric.append(element('dt',label),element('dd',value));
  items.append(metric);
 }
 return items;
}
function renderBook(snapshot,values){
 if(snapshot.status==='awaiting_reset'){
  book.append(element('p','A sequence gap interrupted reconstruction. Depth becomes available after the next reset.'));
  return;
 }
 book.append(metrics([
  ['Spread (ticks)',format(values.spreadTicks)],
  ['Midpoint (ticks)',format(values.midTicks)],
  ['Microprice (ticks)',format(values.micropriceTicks)],
  ['Top-of-book imbalance',percent(values.imbalance)]
 ]));
 if(values.quoteStatus==='crossed')book.append(element('p','Crossed quotes are flagged and excluded from simulated execution.','lab-muted'));
 const depth=element('div',null,'mbo-depth'),levelThree=[];
 for(const [label,levels] of [['Bid',snapshot.bids],['Ask',snapshot.asks]]){
  const side=element('section');
  side.append(element('h3',label+' depth'));
  side.append(levels.length?table(['Price (ticks)','Shares','Orders'],levels.map(level=>[
   format(level.priceTicks),format(level.quantity),format(level.orders.length)
  ])):element('p','No resting orders.'));
  for(const level of levels){
   for(const resting of level.orders)levelThree.push([label,format(level.priceTicks),resting.orderId,format(resting.quantity)]);
  }
  depth.append(side);
 }
 book.append(depth);
 if(levelThree.length){
  const details=element('details');
  details.append(element('summary','Individual orders'),table(['Side','Price (ticks)','Order ID','Shares'],levelThree));
  book.append(details);
 }
}
function renderSimulation(outcome,decision){
 if(!outcome&&!decision)return;
 simulation.append(element('h3','Hypothetical execution'));
 if(decision)simulation.append(element('p',decision.reason));
 if(!outcome)return;
 const {side,quantity,limitPriceTicks,feeBps}=outcome.order;
 const execution=side==='buy'?'Buy':'Sell';
 const limit=limitPriceTicks==null?'market price':'limit '+format(limitPriceTicks)+' ticks';
 simulation.append(element('p',execution+' '+format(quantity)+' shares · '+limit+' · '+format(feeBps)+' bps fee','lab-source'));
 simulation.append(metrics([
  ['Filled shares',format(outcome.filledQuantity)],
  ['Unfilled shares',format(outcome.unfilledQuantity)],
  ['Notional (tick × shares)',format(outcome.totalNotionalTicks)],
  ['Net fees (tick × shares)',format(outcome.feeTicks)],
  ['Adverse slippage (tick × shares)',format(outcome.adverseSlippageTicks)]
 ]));
 if(outcome.fills.length){
  simulation.append(table(['Fill price (ticks)','Shares'],outcome.fills.map(fill=>[format(fill.priceTicks),format(fill.quantity)])));
 }
 const limits=element('ul');
 for(const limit of outcome.limitations)limits.append(element('li',limit));
 simulation.append(limits);
}
function renderManifest(data){
 const {instrument,session}=data;
 const values=[
  ['Dataset',data.datasetId],
  ['Source',data.source.description],
  ['Instrument',instrument.symbol+' · '+instrument.venue+' · '+instrument.currency],
  ['Tick size',instrument.tickSize+' '+instrument.currency],
  ['Session (UTC)',session.startsAt+' to '+session.endsAt],
  ['Events',format(data.eventCount)+' · sequences '+data.firstSequence+'–'+data.lastSequence],
  ['Event SHA-256',data.sha256]
 ];
 const children=values.flatMap(([key,value])=>[element('dt',key),element('dd',String(value))]);
 byId('mboManifest').replaceChildren(...children);
 byId('mboProvenance').hidden=false;
}
function updateSteps(){
 previous.disabled=sequence.selectedIndex<=0;
 next.disabled=sequence.selectedIndex<0||sequence.selectedIndex>=sequence.options.length-1;
 play.disabled=!playbackRun&&next.disabled;
}
function failed(error){
 status.textContent=error.name==='TimeoutError'?'Replay request timed out.':error.message;
 retry.hidden=false;
}
async function replay(parameters=null){
 lastOrder=parameters;
 activeRequest?.abort();
 const request=new AbortController();
 activeRequest=request;
 result=null;
 retry.hidden=true;
 download.hidden=true;
 downloadDepth.hidden=true;
 fields.disabled=true;
 book.replaceChildren();
 simulation.replaceChildren();
 status.textContent=parameters?'Simulating execution…':'Reconstructing the order book…';
 const query=new URLSearchParams(parameters??undefined);
 query.set('sequence',sequence.value);
 try{
  const report=await read('replay?'+query,request.signal);
  if(activeRequest!==request)return;
  renderBook(report.book,report.metrics);
  renderSimulation(report.simulation,report.decision);
  status.textContent='Synthetic dataset · Sequence '+report.book.sequence+' · '+utc(report.book.eventTimeNs);
  result=report;
  download.hidden=false;
  downloadDepth.hidden=false;
 }catch(error){
  if(activeRequest!==request)return;
  book.replaceChildren();
  simulation.replaceChildren();
  failed(error);
 }finally{
  if(activeRequest===request){
   activeRequest=null;
   fields.disabled=result?.book.status!=='ready'||result?.metrics.quoteStatus==='crossed';
  }
 }
}
function stopPlayback(message='Replay paused.'){
 if(!playbackRun)return;
 playbackRun=null;
 clearTimeout(playbackTimer);
 play.textContent='Play replay';
 playbackStatus.textContent=message;
 updateSteps();
}

function queuePlayback(run){
 if(run!==playbackRun)return;
 const from=sequence.selectedIndex;
 const current=datasetEvents[from], following=datasetEvents[from+1];
 if(!following){stopPlayback('Replay reached the last event.');return;}
 const target=run.wallStart+Number(BigInt(following.eventTimeNs)-run.eventStart)/1e6/run.rate;
 const duration=Math.max(0,target-performance.now());
 // The bundled synthetic fixture fits the browser timer range.
 playbackTimer=setTimeout(async()=>{
  if(run!==playbackRun)return;
  const wasReady=result?.book.status==='ready';
  sequence.selectedIndex=from+1;
  await selectEvent();
  if(run!==playbackRun)return;
  if(!result){stopPlayback('Replay paused because the frame is unavailable.');return;}
  if(result.book.status==='awaiting_reset'&&(wasReady||following.sequence>current.sequence+1)){
   stopPlayback('Replay paused at a sequence gap. Resume or step to see the next reset.');
   return;
  }
  queuePlayback(run);
 },Math.min(2147483647,duration));
}

function selectEvent(){
 const url=new URL(location.href);
 url.searchParams.set('sequence',sequence.value);
 history.replaceState(null,'',url);
 updateSteps();
 return replay();
}
async function loadDataset(){
 retry.hidden=true;
 status.textContent='Loading the synthetic dataset…';
 try{
  if(!activeDataset){
   const {fixtures,defaultDatasetId}=await read('fixtures');
   const selection=new URLSearchParams(location.search).get('dataset');
   activeDataset=fixtures.find(row=>row.id===selection)?.id??defaultDatasetId;
   datasetPicker.replaceChildren(...fixtures.map(row=>{
    const item=element('option',row.label);
    item.value=row.id;
    return item;
   }));
   datasetPicker.value=activeDataset;
   datasetPicker.disabled=false;
  }
  const data=await read('dataset');
  renderManifest(data.manifest);
  datasetEvents=data.events;
  sequence.replaceChildren();
  for(const event of data.events){
   const label='#'+event.sequence+' · '+event.action+(event.side?' '+event.side:'');
   const option=element('option',label);
   option.value=String(event.sequence);
   sequence.append(option);
  }
  const cutoff=new URLSearchParams(location.search).get('sequence');
  const index=data.events.findIndex(event=>String(event.sequence)===cutoff);
  sequence.selectedIndex=index>=0?index:data.events.length-1;
  manifest=data.manifest;
  sequence.disabled=false;
  updateSteps();
  void replay();
 }catch(error){failed(error);}
}

byId('labTitle').textContent='Order book replay';
byId('labPurpose').textContent='Reconstruct a synthetic market-by-order feed and simulate immediate execution against displayed depth.';
byId('labBack').href='/#monitor';
byId('labBack').textContent='Intraday';
byId('labStudy').hidden=true;
byId('mboWorkbench').hidden=false;
window.addEventListener('hashchange',()=>{if(location.hash!=='#mbo-replay')location.reload();});
datasetPicker.addEventListener('change',()=>{
 stopPlayback();
 const url=new URL(location.href);
 url.searchParams.set('dataset',datasetPicker.value);
 url.searchParams.delete('sequence');
 location.assign(url);
});
sequence.addEventListener('change',()=>{stopPlayback();void selectEvent();});
previous.addEventListener('click',()=>{stopPlayback();sequence.selectedIndex--;void selectEvent();});
next.addEventListener('click',()=>{stopPlayback();sequence.selectedIndex++;void selectEvent();});
play.addEventListener('click',()=>{
 if(playbackRun){stopPlayback();return;}
 if(next.disabled)return;
 playbackRun={wallStart:performance.now(),eventStart:BigInt(datasetEvents[sequence.selectedIndex].eventTimeNs),rate:Number(speed.value)};
 play.textContent='Pause replay';
 playbackStatus.textContent='Playing synthetic events at '+speed.value+'×.';
 queuePlayback(playbackRun);
});
speed.addEventListener('change',()=>{
 if(!playbackRun)return;
 stopPlayback('Playback speed changed. Play to resume.');
});
window.addEventListener('pagehide',()=>stopPlayback());
order.addEventListener('submit',event=>{
 event.preventDefault();
 stopPlayback();
 const parameters=new URLSearchParams();
 for(const [key,value] of new FormData(order))if(value!=='')parameters.set(key,value);
 void replay(parameters);
});
retry.addEventListener('click',()=>{if(manifest)void replay(lastOrder);else void loadDataset();});
function downloadReport(report, filename){
 const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
 const link=element('a');
 link.href=url;
 link.download=filename;
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
download.addEventListener('click',()=>{
 if(result)downloadReport({manifest,...result},'tradescope-mbo-'+result.book.sequence+'.json');
});
downloadDepth.addEventListener('click',async()=>{
 if(!result)return;
 const selected=result;
 downloadDepth.disabled=true;
 try{
  const observations=await read('observations?'+new URLSearchParams({sequence:selected.book.sequence,depthLevels:20}));
  const source=observations.depth.source;
  if(source.datasetSha256!==selected.sha256||observations.depth.sequence!==selected.book.sequence) {
   throw Error('The export did not match the selected replay frame.');
  }
  downloadReport(observations,'tradescope-depth-'+source.datasetId+'-'+selected.book.sequence+'.json');
 }catch(error){if(result===selected)status.textContent=error.message;}
 finally{downloadDepth.disabled=false;}
});

const queued=[];
const queuedList=byId('mboQueuedOrders');
const scenarioStatus=byId('mboScenarioStatus'), scenarioOutput=byId('mboScenarioResults');
const runScenario=byId('mboRunScenario'), exportScenario=byId('mboDownloadScenario');
const reviewScenario=byId('mboReviewScenario');
let scenarioReport, scenarioConfiguration;
const privateFile=byId('mboPrivateReportFile'), privateOut=byId('mboPrivateReportResult');
const privateStatus=byId('mboPrivateReportStatus'), clearPrivate=byId('mboClearPrivateReport');
const privateReview=byId('mboPrivateReview'),reviewFile=byId('mboPrivateReviewFile');
const reviewStatus=byId('mboPrivateReviewStatus'),reviewOut=byId('mboPrivateReviewResult');
let privateGeneration=0,reviewGeneration=0,loadedStudy=null;
async function reportDigest(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function clearPrivateReport(){
 privateGeneration++;
 reviewGeneration++;
 loadedStudy=null;
 privateReview.hidden=true;
 reviewFile.value='';
 reviewStatus.textContent='';
 reviewOut.replaceChildren();
 privateOut.replaceChildren();
 privateStatus.textContent='';
 clearPrivate.hidden=true;
}
function renderPrivateCatalog(evidence){
 if(!Array.isArray(evidence.datasets)||evidence.datasets.length>256)throw Error('Invalid private dataset catalog.');
 privateStatus.textContent=evidence.selectionStatus==='missing'
  ?'Dataset '+evidence.selectedId+' is missing from this catalog.'
  :evidence.datasets.length+' private dataset(s). Source rights are operator-declared.';
 if(!evidence.datasets.length)return;
 privateOut.append(table(['Dataset','Venue','Sequences','Receive timestamps','Use'],evidence.datasets.map(row=>[
  row.datasetId,row.instrument.venue,row.transportContinuity==='unverified'?'Transport unverified':
   row.transportContinuity==='operator-declared-contiguous'?'Contiguous packets declared':
   row.sequenceCoverage==='gaps-observed'?'Gaps observed':'No gaps observed',
  row.receiveCoverage?row.receiveCoverage.recordedEvents+' recorded · '+row.receiveCoverage.missingEvents+' missing':'Unavailable',
  row.permittedUse
 ])));
}
function renderPrivateValidation(evidence){
 if(!['source-mismatch','checkpoint-mismatch','supplied-evidence-matched'].includes(evidence.status)){
  throw Error('Invalid ITCH validation report.');
 }
 privateStatus.textContent=evidence.status==='supplied-evidence-matched'
  ?'Source, queue checkpoints and archive matched.':'Validation found a mismatch in the supplied evidence.';
 privateOut.append(metrics([
  ['Dataset',evidence.datasetId],['Source bytes re-decoded',evidence.source?.matched?'Matched':'Mismatch'],
  ['Transport continuity',evidence.source?.transportContinuity==='checked-in-supplied-capture'?'Checked within capture':'Unverified'],
  ['Ordered checkpoints',evidence.reference?evidence.reference.checkpoints.length:'Unavailable'],
  ['Archive version',evidence.archive?.version??'Unavailable']
 ]),element('p','Dataset fingerprint '+evidence.datasetSha256,'lab-muted'));
 if(evidence.reference){
  const source=evidence.reference.sourceAxis;
  privateOut.append(table([...(source?[source==='file-frame-ordinal'?'File frame':'MoldUDP64 sequence']:[]),
   'Projected sequence','Comparison','Differences'],
   evidence.reference.checkpoints.map(row=>[...(source?[row.sourceCutoff]:[]),
    row.sequence,row.matched?'Matched':'Mismatch',row.differences.join(', ')||'—'])));
 }
}
function renderPartitionStudy(evidence){
 const {sessions,training,holdout,instrument}=evidence;
 if(!['supplied-evidence-matched','incomplete'].includes(evidence.status)||
    !Array.isArray(sessions)||sessions.length<3||sessions.length>5||
    !training||!holdout||typeof instrument?.id!=='string'||typeof evidence.hypothesis!=='string'){
  throw Error('Invalid partition study report.');
 }
 const summary=period=>period.comparablePairs+' of '+period.sessions+' comparable';
 privateStatus.textContent=evidence.status==='supplied-evidence-matched'
  ?'Supplied capture, queue and archive evidence matched.':'Some sessions could not be verified.';
 privateOut.append(element('p',evidence.hypothesis),metrics([
  ['Instrument',instrument.id],['Holdout starts',evidence.holdoutFrom],
  ['Training pairs',summary(training)],['Holdout pairs',summary(holdout)],
  ['Training cost difference (tick × shares)',training.totalDeltaCostTicks??'Unavailable'],
  ['Holdout cost difference (tick × shares)',holdout.totalDeltaCostTicks??'Unavailable']
 ]),table(['Session','Period','Evidence','Transport','Variant cost difference (tick × shares)'],
  sessions.map(row=>[row.manifest.id,row.period,row.status.replaceAll('-',' '),
   row.manifest.transportContinuity==='checked-in-supplied-capture'?'Checked within capture':'Unverified',
   row.deltaCostTicks??'Unavailable'])));
 const rows=sessions.flatMap(row=>(row.sensitivity?.cases??[]).map(item=>[
  row.manifest.id,item.name,item.latencyNs,item.order.feeBps,item.result.sequence??'Unavailable',
  item.result.simulation?.filledQuantity??'Unavailable',
  item.result.simulation?.feeTicks??'Unavailable'
 ]));
 if(rows.length)privateOut.append(element('h3','Execution cases'),
  table(['Session','Case','Latency (ns)','Fee (bps)','Sequence','Shares filled','Net fee (tick × shares)'],rows));
}
clearPrivate.addEventListener('click',()=>{
 privateFile.value='';
 clearPrivateReport();
});
privateFile.addEventListener('change',async()=>{
 clearPrivateReport();
 const file=privateFile.files[0],generation=privateGeneration;
 if(!file)return;
 clearPrivate.hidden=false;
 try{
  if(file.size>8*1024*1024)throw Error('Research report exceeds 8 MiB.');
  const {evidenceSha256,...evidence}=JSON.parse(await file.text());
  if(evidence.schemaVersion!==1||!globalThis.crypto?.subtle||evidenceSha256!==await reportDigest(evidence)){
   throw Error('Research report integrity or format check failed.');
  }
  if(generation!==privateGeneration)return;
  if(evidence.kind==='private-mbo-catalog-status'){
   renderPrivateCatalog(evidence);
   return;
  }
  if(evidence.kind==='private-itch-partition-study'){
   renderPartitionStudy(evidence);
   loadedStudy={sha256:evidenceSha256,sessions:evidence.sessions};
   privateReview.hidden=false;
   return;
  }
  if(evidence.kind==='private-itch-validation'){
   renderPrivateValidation(evidence);
   return;
  }
  const {datasetId,datasetSha256,quality,archive,run,report}=evidence;
  if(evidence.kind!=='private-mbo-research-report'||
     report?.kind!=='hypothetical-mbo-scenario'||report.manifest?.source?.kind!=='operator-import'||
     report.manifest.datasetId!==datasetId||report.manifest.datasetSha256!==datasetSha256||
     quality?.datasetSha256!==datasetSha256||!archive?.parquetSha256||run?.id!==await reportDigest(report)){
   throw Error('Research report integrity or format check failed.');
  }
  if(generation!==privateGeneration)return;
  const fees=report.journal.reduce((total,row)=>total+BigInt(row.feeTicks),0n);
  privateStatus.textContent='Report checksum matched. Source rights are operator-declared.';
  privateOut.append(metrics([
   ['Dataset',datasetId],['Venue',report.manifest.instrument.venue],['Cutoff sequence',report.throughSequence],
   ['Sequence gaps in capture',quality.gaps.length],['Source bytes checked',evidence.import.sourceAttestation?'Yes':'Unavailable'],
   ...(quality.sourceFrameCoverage?[['Transport continuity',quality.sourceFrameCoverage.transport?
    'Contiguous packets declared':'Unverified']]:[]),
   ['MarketCore version',quality.reconstruction.engineVersion??'Unavailable'],
   ['Net fees (tick × shares)',String(fees)],['Closing position (shares)',report.position],
   ['P&L (tick × shares)',report.pnlTicks??'Unavailable'],
   ['Checkpoint drawdown (bps)',report.maxCheckpointDrawdownBps??'Unavailable']
  ]),element('p','Dataset fingerprint '+datasetSha256,'lab-muted'),
  element('p','Archive fingerprint '+archive.parquetSha256,'lab-muted'),
  element('p','Saved run '+run.id,'lab-muted'));
  const assumptions=element('ul');
  assumptions.append(...report.assumptions.map(note=>element('li',note)));
  privateOut.append(assumptions);
 }catch(error){if(generation===privateGeneration){privateOut.replaceChildren();privateStatus.textContent=error.message;}}
});
reviewFile.addEventListener('change',async()=>{
 const generation=++reviewGeneration,study=loadedStudy;
 reviewStatus.textContent='';
 reviewOut.replaceChildren();
 const file=reviewFile.files[0];
 if(!file||!study)return;
 try{
  if(file.size>64*1024)throw Error('Study review exceeds 64 KiB.');
  const {evidenceSha256,...review}=JSON.parse(await file.text());
  if(review.schemaVersion!==1||review.kind!=='private-itch-partition-study-review'||
     evidenceSha256!==await reportDigest(review)||review.studySha256!==study.sha256){
   throw Error('Review integrity or study fingerprint did not match.');
  }
  if(generation!==reviewGeneration||study!==loadedStudy)return;
  const reproduced=review.replayedStudySha256===study.sha256;
  const controlStatus=['controls-passed','controls-failed'].includes(review.status);
  if(!Array.isArray(review.controls)||(controlStatus&&
     (!reproduced||review.controls.length!==study.sessions.length||
      review.controls.some((row,i)=>row.datasetId!==study.sessions[i].manifest.id)||
      (review.status==='controls-passed')!==review.controls.every(row=>
       row.fillParity===true&&row.feeMonotonicity===true&&row.postCutoffAbstention===true)))||
     (!controlStatus&&(review.controls.length||!['evidence-mismatch','incomplete'].includes(review.status)))){
   throw Error('Invalid study review results.');
  }
  reviewStatus.textContent={
   'controls-passed':'Study reproduced and all execution controls passed.',
   'controls-failed':'Study reproduced, but one or more execution controls failed.',
   'evidence-mismatch':'The replay did not reproduce this study.',
   incomplete:'Study evidence is incomplete.'
  }[review.status];
  if(review.controls.length)reviewOut.append(table(['Session','Fee-only fill parity','Fee monotonicity','After-cutoff abstention'],
   review.controls.map(row=>[row.datasetId,...[row.fillParity,row.feeMonotonicity,row.postCutoffAbstention]
    .map(value=>value===true?'Passed':'Failed')])));
 }catch(error){if(generation===reviewGeneration&&study===loadedStudy)reviewStatus.textContent=error.message;}
});
let executionSchedule;
const queuedPassive=[];
const displayQueue=()=>queuedList.replaceChildren(...(executionSchedule?[
 element('li','Event '+executionSchedule.startSequence+' · '+executionSchedule.side+' '+executionSchedule.quantity+
  ' shares in '+executionSchedule.slices+' slices, every '+executionSchedule.intervalNs+' ns')
]:queued.map(row=>element('li','Event '+row.sequence+' · '+row.side+' '+row.quantity+' shares · '+row.latencyNs+' ns'))));
function selectedOrder(){
 if(!manifest||fields.disabled||!order.reportValidity())return null;
 const data=new FormData(order);
 const latencyNs=byId('mboScenarioLatency').value;
 if(!/^(0|[1-9][0-9]{0,18})$/.test(latencyNs)){scenarioStatus.textContent='Enter latency in whole nanoseconds.';return null;}
 const row={sequence:Number(sequence.value),side:data.get('side'),quantity:Number(data.get('quantity')),latencyNs};
 for(const name of ['feeBps','limitPriceTicks','maxSpreadTicks','rebateBps','slippageTicks']){
  const value=data.get(name);
  if(value!==null&&value!=='')row[name]=Number(value);
 }
 if(data.get('timeInForce'))row.timeInForce=data.get('timeInForce');
 return row;
}
byId('mboQueue').addEventListener('click',()=>{
 if(executionSchedule){scenarioStatus.textContent='Clear the schedule before queuing individual orders.';return;}
 if(queued.length>=63){scenarioStatus.textContent='A scenario accepts up to 63 orders.';return;}
 const row=selectedOrder();
 if(!row)return;
 queued.push(row);
 displayQueue();
 scenarioStatus.textContent='Order queued.';
});
byId('mboQueueSchedule').addEventListener('click',()=>{
 if(queued.length){scenarioStatus.textContent='Clear individual orders before setting a schedule.';return;}
 const row=selectedOrder();
 if(!row)return;
 const {sequence:startSequence,...settings}=row;
 const slices=Number(byId('mboScheduleSlices').value);
 const intervalNs=byId('mboScheduleInterval').value;
 if(!Number.isInteger(slices)||slices<1||slices>Math.min(63,row.quantity)||!/^[1-9][0-9]{0,18}$/.test(intervalNs)){
  scenarioStatus.textContent='Enter a valid slice count and positive interval.';return;
 }
 const rawWeights=byId('mboScheduleWeights').value.trim();
 const rawKnown=byId('mboProfileKnownSequence').value;
 const rawCap=byId('mboParticipationBps').value;
 const weights=rawWeights?rawWeights.split(',').map(value=>Number(value.trim())):null;
 const knownSequence=Number(rawKnown);
 const maxParticipationBps=Number(rawCap);
 if((weights&&(weights.length!==slices||weights.some(weight=>!Number.isInteger(weight)||weight<1||weight>1000000)||
      !Number.isInteger(knownSequence)||knownSequence<1||knownSequence>startSequence))||
     (rawCap&&(!Number.isInteger(maxParticipationBps)||maxParticipationBps<1||maxParticipationBps>10000))){
  scenarioStatus.textContent='Provide a valid weight per slice, a known event, and a valid participation cap.';
  return;
 }
 executionSchedule={startSequence,...settings,slices,intervalNs,
  ...(weights?{volumeProfile:{knownSequence,weights}}:{}),
  ...(rawCap?{maxParticipationBps}:{}),
 };
 displayQueue();
 scenarioStatus.textContent='Schedule set. Select the final event and run.';
});
byId('mboClearQueue').addEventListener('click',()=>{
 queued.length=0;
 executionSchedule=undefined;
 queuedPassive.length=0;
 byId('mboQueuedPassive').textContent='';
 displayQueue();
 scenarioStatus.textContent='Queue cleared.';
});
const runStorage='tradescope.synthetic-scenarios.v1';
const runStatus=byId('mboRunStatus'), saveRun=byId('mboSaveRun');
const baselineSelect=byId('mboSavedBaseline'), candidateSelect=byId('mboSavedCandidate');
const comparison=byId('mboRunComparison');
let savedRuns=[];
try{
 const stored=JSON.parse(sessionStorage.getItem(runStorage)||'[]');
 if(Array.isArray(stored))savedRuns=stored.slice(0,8).filter(row=>
  typeof row?.name==='string'&&row.report?.manifest?.source?.kind==='synthetic');
}catch{}
function refreshSavedRuns(){
 for(const select of [baselineSelect,candidateSelect]){
  select.replaceChildren(...savedRuns.map(({name,report},index)=>{
   const option=element('option',name+' · Event '+report.throughSequence);
   option.value=String(index);
   return option;
  }));
 }
 if(savedRuns.length>1)candidateSelect.selectedIndex=savedRuns.length-1;
}
function renderScenario(report,configuration){
 scenarioReport=report;
 scenarioConfiguration=configuration;
 scenarioStatus.textContent='Synthetic scenario through event '+report.throughSequence+
  (report.schedule?' · '+report.schedule.unreleasedQuantity+' shares remained unscheduled at the cutoff':'');
 scenarioOutput.replaceChildren(metrics([['Cash (tick × shares)',report.cashTicks],['Position (shares)',report.position],
  ['P&L (tick × shares)',report.pnlTicks??'Unavailable']]));
 scenarioOutput.append(table(['Order','Submission','Execution','Status','Shares filled'],report.journal.map(row=>[
  row.id,row.submissionSequence,row.executionSequence??'—',row.status,row.fills.reduce((n,fill)=>n+fill.quantity,0)
 ])));
 if(report.experiment)scenarioOutput.append(element('p','Input fingerprint '+report.experiment.inputSha256,'lab-muted'));
 if(Array.isArray(report.equityCheckpoints)){
  const equity=element('details');
  equity.append(element('summary','Checkpoint equity and drawdown'),metrics([
   ['Maximum checkpoint drawdown (bps)',report.maxCheckpointDrawdownBps??'Unavailable']
  ]),table(['Event','Best bid (ticks)','Equity (tick × shares)'],report.equityCheckpoints.map(row=>[
   row.sequence,row.markPriceTicks??'Unavailable',row.equityTicks??'Unavailable'
  ])));
  scenarioOutput.append(equity);
 }
 if(report.scheduleBenchmark){
  const benchmark=report.scheduleBenchmark;
  const schedule=report.schedule;
  scenarioOutput.append(element('h3','Scheduled execution benchmark'),metrics([
   ['Schedule',schedule?.volumeProfile?'Declared volume weights':'Fixed-time slices'],
   ...(schedule?.maxParticipationBps==null?[]:[['Shares held back by participation cap',schedule.withheldByParticipation]]),
   ['Scheduled shares filled',benchmark.filledQuantity+' / '+benchmark.plannedQuantity],
   ['Submission midpoint (ticks)',benchmark.benchmarkMidpointTicks??'Unavailable'],
   ['Executed shortfall (half-tick × shares)',benchmark.shortfallHalfTicks??'Unavailable']
  ]));
 }
 const passiveReports=report.passiveOrders??(report.passive?[report.passive]:[]);
 for(const [index,passive] of passiveReports.entries()){
  const title=passiveReports.length===1?'Passive order in the scenario':'Passive order '+(index+1);
  scenarioOutput.append(element('h3',title),metrics([
   ['Passive status',passive.status],['Passive filled shares',passive.filledQuantity]
  ]),table(['Event','Status','Cash (tick × shares)','Shares'],passive.journal.map(row=>[
   row.sequence,row.status,row.cashTicks,row.position
  ])));
 }
 exportScenario.hidden=false;
 reviewScenario.hidden=!configuration||Boolean(report.passive)||report.manifest.source.kind!=='synthetic'||!report.experiment;
 saveRun.disabled=false;
}
function storeRuns(proposed){
 try{sessionStorage.setItem(runStorage,JSON.stringify(proposed));}
 catch{runStatus.textContent='Browser session storage is unavailable.';return false;}
 savedRuns=proposed;
 refreshSavedRuns();
 comparison.replaceChildren();
 return true;
}
refreshSavedRuns();
saveRun.addEventListener('click',()=>{
 if(scenarioReport?.manifest?.source?.kind!=='synthetic')return;
 if(savedRuns.length>=8){runStatus.textContent='This session holds up to eight runs. Export runs before clearing them.';return;}
 const name=byId('mboRunName').value.trim();
 if(!name){runStatus.textContent='Enter a run name.';return;}
 if(storeRuns([...savedRuns,{name,report:scenarioReport,configuration:scenarioConfiguration}]))runStatus.textContent='Run saved in this browser tab.';
});
byId('mboClearRuns').addEventListener('click',()=>{
 if(storeRuns([]))runStatus.textContent='Saved runs cleared.';
});
byId('mboOpenRun').addEventListener('click',()=>{
 const selected=savedRuns[candidateSelect.selectedIndex];
 if(selected){renderScenario(selected.report,selected.configuration);runStatus.textContent='Opened '+selected.name+'.';}
});
byId('mboCompareRuns').addEventListener('click',async()=>{
 comparison.replaceChildren();
 const base=savedRuns[baselineSelect.selectedIndex], candidate=savedRuns[candidateSelect.selectedIndex];
 if(!base||!candidate||base===candidate){runStatus.textContent='Select two different runs.';return;}
 try{
  const {compareMboReports}=await import('/mbo-compare.js');
  const delta=compareMboReports(base.report,candidate.report);
  runStatus.textContent=candidate.name+' minus '+base.name;
  comparison.append(metrics([['Cash difference',delta.cashDifferenceTicks],
   ['Position difference',delta.positionDifference],['P&L difference',delta.pnlDifferenceTicks??'Unavailable'],
   ['Filled shares difference',delta.filledShareDifference??'Unavailable'],
   ['Net fee difference (tick × shares)',delta.netFeeDifferenceTicks??'Unavailable'],
   ['Checkpoint drawdown difference (bps)',delta.maxCheckpointDrawdownDifferenceBps??'Unavailable'],
   ...(base.report.schedule&&candidate.report.schedule?[
    ['Schedule shortfall difference (half-tick × shares)',delta.scheduleShortfallDifferenceHalfTicks??'Unavailable']
   ]:[])]));
 }catch(error){runStatus.textContent=error.message;}
});
runScenario.addEventListener('click',async()=>{
 if(!queued.length&&!executionSchedule&&!queuedPassive.length){scenarioStatus.textContent='Queue an order or set a schedule.';return;}
 runScenario.disabled=true;
 saveRun.disabled=true;
 exportScenario.hidden=true;
 reviewScenario.hidden=true;
 scenarioOutput.replaceChildren();
 scenarioStatus.textContent='Running synthetic scenario…';
 try{
  const configuration=structuredClone({
    datasetId:activeDataset, initialCashTicks:byId('mboScenarioCash').value, throughSequence:Number(sequence.value),
    ...(executionSchedule?{schedule:executionSchedule}:{orders:queued}),
    ...(queuedPassive.length>0?{passiveOrders:queuedPassive}:{})
  });
  const response=await fetch(endpoint+'scenario',{method:'POST',headers:{'Content-Type':'application/json'},
   signal:AbortSignal.timeout(15000),body:JSON.stringify(configuration)});
  const report=await response.json();
  if(!response.ok)throw Error(report.error||'Scenario unavailable');
  renderScenario(report,configuration);
 }catch(error){scenarioStatus.textContent=error.message;}
 finally{runScenario.disabled=false;}
});
exportScenario.addEventListener('click',()=>{
 if(scenarioReport)downloadReport(scenarioReport,'tradescope-scenario-'+scenarioReport.throughSequence+'.json');
});
reviewScenario.addEventListener('click',()=>{
 if(!scenarioConfiguration||scenarioReport?.passive||!scenarioReport?.experiment)return;
 try{
  const draft={...scenarioConfiguration,expectedInputSha256:scenarioReport.experiment.inputSha256};
  sessionStorage.setItem('tradescope.agent-scenario.v1',JSON.stringify(draft));
  window.location.assign('/agent-desk.html#quant-review');
 }catch{scenarioStatus.textContent='Browser session storage is unavailable. Export the scenario to keep its configuration.';}
});
const passiveForm=byId('mboPassiveForm'), passiveButton=byId('mboRunPassive');
const passiveOutput=byId('mboPassiveResult'), passiveStatus=byId('mboPassiveStatus');
const passiveExport=byId('mboExportPassive');
let passiveReport;
function passiveInputs(){
 return Object.fromEntries([...new FormData(passiveForm)].filter(([,value])=>value!=='').map(([key,value])=>[
  key,['side','latencyNs','initialCashTicks','initialBasisTicks'].includes(key)?value:Number(value)
 ]));
}
byId('mboQueuePassive').addEventListener('click',()=>{
 if(!manifest||!passiveForm.reportValidity())return;
 const input=passiveInputs();
 if(['initialCashTicks','initialBasisTicks','initialPosition'].some(key=>Object.hasOwn(input,key))){
  passiveStatus.textContent='Clear standalone portfolio inputs. The mixed scenario uses its own starting cash.';
  return;
 }
 if(queuedPassive.length>=8){passiveStatus.textContent='A scenario can include up to eight passive orders.';return;}
 queuedPassive.push(input);
 byId('mboQueuedPassive').textContent=queuedPassive.map(row=>'Passive '+row.side+' '+row.quantity+' at '+row.limitPriceTicks+
  ' ticks from event '+row.sequence).join(' · ');
 passiveStatus.textContent='Passive order queued. Run the stateful scenario when ready.';
});
passiveForm.addEventListener('submit',async event=>{
 event.preventDefault();
 if(!manifest)return;
 const configuration={datasetId:activeDataset,throughSequence:Number(sequence.value),...passiveInputs()};
 passiveButton.disabled=true;
 passiveExport.hidden=true;
 passiveOutput.replaceChildren();
 passiveStatus.textContent='Running passive queue study…';
 try{
  const response=await fetch(endpoint+'passive',{method:'POST',headers:{'Content-Type':'application/json'},
   signal:AbortSignal.timeout(15000),body:JSON.stringify(configuration)});
  const report=await response.json();
  if(!response.ok)throw Error(report.error||'Passive study unavailable');
  passiveReport=report;
  passiveStatus.textContent='Synthetic study through event '+report.throughSequence+' · '+report.status.replaceAll('-',' ');
  passiveOutput.append(metrics([['Initial shares ahead',report.initialQuantityAhead??'Unavailable'],
   ['Filled shares',report.filledQuantity],['Remaining shares',report.unfilledQuantity],
   ['Net fees (tick × shares)',report.feeTicks],['Rebates (tick × shares)',report.rebateTicks]]));
  passiveOutput.append(table(['Event','Queue action','Shares ahead'],
   report.journal.map(row=>[row.sequence,row.action,row.quantityAhead])));
  if(report.fills.length)passiveOutput.append(table(['Event','Price (ticks)','Hypothetical shares'],
   report.fills.map(row=>[row.sequence,row.priceTicks,row.quantity])));
  if(report.experiment)passiveOutput.append(element('p','Input fingerprint '+report.experiment.inputSha256,'lab-muted'));
  if(report.portfolio)passiveOutput.append(metrics([
   ['Closing cash',report.portfolio.cashTicks],['Position (shares)',report.portfolio.position],
   ['Realized P&L',report.portfolio.realizedPnlTicks],['Unrealized P&L',report.portfolio.unrealizedPnlTicks??'Unavailable']
  ]));
  const notes=element('ul');
  notes.append(...report.assumptions.map(note=>element('li',note)));
  passiveOutput.append(notes);
  passiveExport.hidden=false;
 }catch(error){passiveStatus.textContent=error.message;}
 finally{passiveButton.disabled=false;}
});
passiveExport.addEventListener('click',()=>{
 if(passiveReport)downloadReport(passiveReport,'tradescope-passive-'+passiveReport.throughSequence+'.json');
});
const inventoryForm=byId('mboInventoryForm'), inventoryExport=byId('mboExportInventory');
const inventoryStatus=byId('mboInventoryStatus'), inventoryOutput=byId('mboInventoryResult');
let inventoryReport;
inventoryForm.addEventListener('submit',async event=>{
 event.preventDefault();
 if(!manifest)return;
 const button=inventoryForm.querySelector('button[type=submit]');
 const textFields=['initialCashTicks','initialBasisTicks','latencyNs'];
 const inputs=Object.fromEntries([...new FormData(inventoryForm)].filter(([,value])=>value!=='')
  .map(([key,value])=>[key,textFields.includes(key)?value:Number(value)]));
 const configuration={datasetId:activeDataset,throughSequence:Number(sequence.value),...inputs};
 button.disabled=true;
 inventoryExport.hidden=true;
 inventoryOutput.replaceChildren();
 inventoryStatus.textContent='Running synthetic inventory quote…';
 try{
  const response=await fetch(endpoint+'inventory-quote',{method:'POST',headers:{'Content-Type':'application/json'},
   signal:AbortSignal.timeout(15000),body:JSON.stringify(configuration)});
  const report=await response.json();
  if(!response.ok)throw Error(report.error||'Inventory quote study unavailable');
  inventoryReport=report;
  const {decision,portfolio}=report;
  inventoryStatus.textContent='Synthetic study through event '+report.throughSequence+' · '+
   (decision.reason??report.status).replaceAll('-',' ');
  inventoryOutput.append(metrics([
   ['Hypothetical quote',decision.order?decision.order.side+' '+decision.order.quantity+' @ '+decision.order.limitPriceTicks:'No order'],
   ['Filled shares',report.filledQuantity],['Ending shares',portfolio.position],['Target shares',decision.targetPosition],
   ['Closing cash (tick × shares)',portfolio.cashTicks],['P&L (tick × shares)',portfolio.pnlTicks??'Unavailable']
  ]),element('p','Input fingerprint '+report.experiment.inputSha256,'lab-muted'));
  inventoryExport.hidden=false;
 }catch(error){inventoryStatus.textContent=error.message;}
 finally{button.disabled=false;}
});
inventoryExport.addEventListener('click',()=>{
 if(inventoryReport)downloadReport(inventoryReport,'tradescope-inventory-'+inventoryReport.throughSequence+'.json');
});
function wireAnalysis(formId, statusId, reportId, route, display) {
 const form=byId(formId), message=byId(statusId), output=byId(reportId);
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!manifest)return;
  const button=form.querySelector('button');
  const query=new URLSearchParams(new FormData(form));
  query.set('sequence',sequence.value);
  button.disabled=true;
  output.replaceChildren();
  message.textContent='Reconstructing the selected event window…';
  try{
   const report=await read(route+'?'+query);
   message.textContent='Synthetic data through event '+report.throughSequence;
   display(report,output);
  }catch(error){message.textContent=error.message;}
  finally{button.disabled=false;}
 });
}
wireAnalysis('mboLiquidityForm','mboLiquidityStatus','mboLiquidityReport','liquidity',(report,output)=>{
 output.append(metrics([['Order flow imbalance (shares)',format(report.orderFlowImbalance)],
  ['Executions per second',format(report.executionsPerSecond)],
  ['Quote transitions',report.quoteTransitions+' / '+report.totalTransitions]]));
 const plot=element('div',null,'mbo-imbalance-timeline');
 for(const row of report.rows.slice(-12)){
  if(row.depthImbalance===null)continue;
  const meter=document.createElement('meter');
  meter.min=-1;
  meter.max=1;
  meter.value=row.depthImbalance;
  meter.setAttribute('aria-label','Depth imbalance at event '+row.sequence);
  const entry=element('div');
  entry.append(element('span','#'+row.sequence),meter,element('span',percent(row.depthImbalance)));
  plot.append(entry);
 }
 if(plot.childElementCount)output.append(plot);
 output.append(table(['Event','Action','Quote status','Microprice (ticks)','Depth imbalance'],
  report.rows.map(row=>[row.sequence,row.action,row.quoteStatus,format(row.micropriceTicks),percent(row.depthImbalance)])));
});
wireAnalysis('mboMarkoutForm','mboMarkoutStatus','mboMarkoutReport','markouts',(report,output)=>{
 output.append(metrics([['Eligible executions',report.observedSamples+' / '+report.observedExecutions],
  ['Mean signed markout (ticks)',format(report.meanMarkoutTicks)]]));
 if(report.samples.length)output.append(table(['Execution event','Resting side','Mark event','Signed markout (ticks)'],
  report.samples.map(row=>[row.sequence,row.restingSide,row.markSequence,format(row.signedMarkoutTicks)])));
});
const shockForm=byId('mboShockForm'), shockButton=byId('mboRunShock'), shockExport=byId('mboExportShock');
const shockStatus=byId('mboShockStatus'), shockOutput=byId('mboShockReport');
let shockReport;
shockForm.addEventListener('submit',async event=>{
 event.preventDefault();
 const config=Object.fromEntries([...new FormData(shockForm)].map(([key,value])=>[key,Number(value)]));
 shockButton.disabled=true;
 shockExport.hidden=true;
 shockOutput.replaceChildren();
 shockStatus.textContent='Running matched synthetic sessions…';
 try{
  const response=await fetch(endpoint+'shock-study',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(config),signal:AbortSignal.timeout(15000)});
  const report=await response.json();
  if(!response.ok)throw Error(report.error||'Synthetic shock study unavailable');
  shockReport=report;
  shockStatus.textContent='Synthetic seed '+report.configuration.seed+' · Shock begins at cycle '+report.shockStartsAtCycle;
  shockOutput.append(table(['Run','Filled shares','Average fill (ticks)','P&L (tick × shares)'],
   [['Control',report.control],['Shock',report.shock]].map(([name,row])=>[
    name,format(row.fillsSummary.filledQuantity),format(row.fillsSummary.averageFillPriceTicks),row.pnlTicks??'Unavailable'
   ])));
  shockOutput.append(element('p','Shock minus control: '+format(report.difference.filledQuantity)+' filled shares; '+
   format(report.difference.averageFillPriceTicks)+' ticks average fill-price difference.'));
  shockExport.hidden=false;
 }catch(error){shockStatus.textContent=error.message;}
 finally{shockButton.disabled=false;}
});
shockExport.addEventListener('click',()=>{
 if(shockReport)downloadReport(shockReport,'tradescope-synthetic-shock-'+shockReport.configuration.seed+'.json');
});
const coverageButton=byId('mboCoverageCheck');
coverageButton.addEventListener('click',async()=>{
 const output=byId('mboCoverageResult'), message=byId('mboCoverageStatus');
 coverageButton.disabled=true;
 output.replaceChildren();
 message.textContent='Checking modeled coverage…';
 try{
  const report=await read('quality');
  message.textContent='Provided synthetic capture · '+report.reconstruction.status.replaceAll('-',' ');
  output.append(metrics([['Structural ready events',report.readyEvents],
   ['Events awaiting reset',report.awaitingResetEvents],
   ['Ending quote status',report.reconstruction.finalQuoteStatus??'Unavailable']]));
  if(report.gaps.length)output.append(table(['After sequence','Before sequence','Missing sequences'],
   report.gaps.map(row=>[row.after,row.before,row.missingSequenceCount])));
 }catch(error){message.textContent=error.message;}
 finally{coverageButton.disabled=false;}
});
void loadDataset();
})();
