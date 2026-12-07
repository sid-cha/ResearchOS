import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {createMboApi} from '../lib/mbo-api.mjs';
import {loadMboDataset} from '../lib/mbo-dataset.mjs';

async function withApi(t, options) {
 const api = createMboApi(options);
 const server = createServer((req, res) => api(req, res, new URL(req.url, 'http://localhost')));
 server.listen(0, '127.0.0.1');
 await once(server, 'listening');
 t.after(() => new Promise(resolve => server.close(resolve)));
 const base = 'http://127.0.0.1:' + server.address().port + '/api/research/mbo/';
 return async (path, options) => {
  const response = await fetch(base + path, options);
  return {status: response.status, body: await response.json()};
 };
}

test('synthetic replay advertises its versioned data and reports a missing native engine', async t => {
 const dataset = await loadMboDataset();
 const call = await withApi(t, {cliPath: '/marketcore-cli-not-installed'});
 const {status, body} = await call('dataset');
 assert.equal(status, 200);
 assert.deepEqual(body, dataset);
 assert.equal(body.manifest.source.kind, 'synthetic');
 assert.match(body.manifest.sha256, /^[a-f0-9]{64}$/);
 const capability = await call('capabilities');
 assert.deepEqual(capability.body,{schemaVersion:1,engine:'market-core-cpp',status:'unavailable',reason:'binary-unavailable'});
 const unavailable = await call('replay?sequence=' + body.manifest.firstSequence);
 assert.equal(unavailable.status, 503);
 assert.match(unavailable.body.error, /Build the MarketCore CLI/);
 assert.equal((await call('replay?sequence=1&sequence=2')).status, 400);
});

test('native replay keeps sequence gaps and hypothetical executions distinct', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const call = await withApi(t);
 const {body: dataset} = await call('dataset');
 const capability = await call('capabilities');
 assert.equal(capability.body.status,'available');
 assert.match(capability.body.engineVersion,/^\d+\.\d+\.\d+$/);
 assert.equal(capability.body.checkpointVersion,1);
 const scenario = 'replay?sequence=11&side=buy&quantity=200&feeBps=5';
 const {status, body: replay} = await call(scenario);
 assert.equal(status, 200);
 assert.equal(replay.engine, 'market-core-cpp');
 assert.equal(replay.sha256, dataset.manifest.sha256);
 assert.equal(replay.book.sequence, 11);
 assert.equal(replay.book.status, 'ready');
 assert(replay.metrics.spreadTicks > 0);
 assert(replay.simulation.filledQuantity > 0);
 assert.deepEqual((await call(scenario)).body, replay);

 const skipped = (await call(scenario + '&maxSpreadTicks=0')).body;
 assert.equal(skipped.decision.triggered, false);
 assert.equal(skipped.simulation, null);

 assert.equal((await call('replay?sequence=12')).status, 404);
 const gap = (await call('replay?sequence=13&side=buy&quantity=200')).body;
 assert.equal(gap.book.status, 'awaiting_reset');
 assert.deepEqual([gap.book.bids, gap.book.asks], [[], []]);
 assert.equal(gap.metrics.spreadTicks, null);
 assert.equal(gap.simulation.status, 'book-unavailable');
 assert.equal(gap.simulation.filledQuantity, 0);

 const recovered = (await call('replay?sequence=' + dataset.manifest.lastSequence)).body;
 assert.equal(recovered.book.status, 'ready');
 assert(recovered.book.bids.length > 0 && recovered.book.asks.length > 0);
});

test('stateful native replay accounts for latency, reserved depth, gaps and costs', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async () => {
 const {runMboScenario} = await import('../lib/mbo-scenario.mjs');
 const dataset = await loadMboDataset();
 const config = {initialCashTicks:'10000000', orders:[
  {sequence:11,side:'buy',quantity:200,feeBps:5,limitPriceTicks:10005},
  {sequence:11,side:'buy',quantity:100,limitPriceTicks:10005},
  {sequence:11,side:'sell',quantity:50,latencyNs:'1'},
  {sequence:15,side:'sell',quantity:100,latencyNs:'1000000001'},
  {sequence:21,side:'sell',quantity:1,latencyNs:'1'}
 ]};
 const report = await runMboScenario(dataset, config);
 assert.deepEqual(report, await runMboScenario(dataset, config));
 assert.deepEqual(report.journal.map(x => x.status),
  ['filled','partially-filled','book-unavailable','filled','expired-at-cutoff']);
 assert.equal(report.journal[1].fills[0].quantity, 25);
 assert.equal(report.journal[2].executionSequence, 13);
 assert.equal(report.journal[3].executionSequence, 16);
 assert.equal(report.position, 125);
 assert.equal(report.cashTicks, '8748174');
 assert.equal(report.pnlTicks, '-1451');
 assert.equal(report.maxCheckpointDrawdownBps, null);
 assert.equal(report.equityCheckpoints.find(row=>row.sequence===13).equityTicks, null);
 assert.equal(BigInt(report.realizedPnlTicks) + BigInt(report.unrealizedPnlTicks), -1451n);
});

test('offline experiments persist idempotently and compare cutoff-matched strategies', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const {mkdtemp,rm} = await import('node:fs/promises');
 const {tmpdir} = await import('node:os');
 const {join} = await import('node:path');
 const {saveMboExperiment, compareMboExperiments, loadMboExperiment, listMboExperiments,reproduceMboExperiment} = await import('../lib/mbo-experiments.mjs');
 const root = await mkdtemp(join(tmpdir(), 'mbo-experiments-'));
 t.after(() => rm(root, {recursive:true, force:true}));
 const dataset = await loadMboDataset();
 const config = {initialCashTicks:'10000000', orders:[
  {sequence:11,side:'buy',quantity:10,latencyNs:'1',maxSpreadTicks:0}
 ]};
 const base = await saveMboExperiment(root, dataset, config);
 assert.equal(base.report.journal[0].status, 'strategy-skipped');
 assert.equal((await saveMboExperiment(root, dataset, config)).created, false);
 config.orders[0].latencyNs = '0';
 config.orders[0].maxSpreadTicks = 1;
 const candidate = await saveMboExperiment(root, dataset, config);
 assert.equal(candidate.report.journal[0].status, 'filled');
 assert.equal((await compareMboExperiments(root, base.id, candidate.id)).pnlDifferenceTicks, '-20');
 assert.deepEqual(await loadMboExperiment(root,candidate.id),candidate.report);
 const page = await listMboExperiments(root,{limit:1});
 assert.equal(page.runs[0].id,[base.id,candidate.id].sort()[0]);
 const second = await listMboExperiments(root,{after:page.nextCursor,limit:1});
 assert.equal(second.runs[0].id,[base.id,candidate.id].sort()[1]);
 assert.equal(second.nextCursor,null);
 assert.match(second.runs[0].inputSha256,/^[a-f0-9]{64}$/);
 assert.equal((await reproduceMboExperiment(root,candidate.id)).status,'reproduced');
 const schedule={startSequence:5,side:'buy',quantity:100,slices:4,intervalNs:'1000000000',
  volumeProfile:{knownSequence:4,weights:[1,1,1,7]},maxParticipationBps:1000};
 const plan={initialCashTicks:'10000000',throughSequence:7,schedule};
 const zero=await saveMboExperiment(root,dataset,plan);
 assert.equal(zero.report.orders.length,0);
 assert.equal((await reproduceMboExperiment(root,zero.id)).reproducedId,zero.id);
 const different=await saveMboExperiment(root,dataset,{...plan,schedule:{...schedule,feeBps:7}});
 assert.notEqual(different.report.experiment.inputSha256,zero.report.experiment.inputSha256);
 const mixed=await saveMboExperiment(root,dataset,{...config,passiveOrder:{sequence:6,side:'sell',
  quantity:1,limitPriceTicks:10005}});
 assert.equal((await reproduceMboExperiment(root,mixed.id)).reproducedId,mixed.id);
});

test('workbench scenarios accept bounded JSON and use only the bundled dataset', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const call = await withApi(t);
 const body = {initialCashTicks:'1000000', throughSequence:11,
  orders:[{sequence:11,side:'buy',quantity:10}]};
 const post = input => call('scenario', {method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify(input)});
 assert.equal((await call('scenario')).status, 405);
 assert.equal((await post({...body,datasetId:'private'})).status, 400);
 assert.equal((await post({...body,padding:'x'.repeat(16385)})).status, 413);
 const postQuote = input => call('inventory-quote',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify(input)});
 const inventory = {sequence:5,throughSequence:8,initialCashTicks:'1000000',targetPosition:10,maximumQuoteQuantity:2};
 assert.equal((await postQuote({...inventory,datasetId:'private'})).status,400);
 const quoted = await postQuote(inventory);
 assert.equal(quoted.status,200);
 assert.equal(quoted.body.decision.order.quantity,2);
 const reply = await post(body);
 assert.equal(reply.status, 200);
 assert.equal(reply.body.manifest.source.kind, 'synthetic');
 assert.equal(reply.body.position, 10);
 assert.equal(reply.body.maxCheckpointDrawdownBps, 0);
});

test('Agent Desk runs bounded synthetic challenges behind its local-write guard', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const {createResearchAgentDesk,createResearchAgentDeskApi} = await import('../lib/research-agent-desk.mjs');
 const {mkdtemp,rm} = await import('node:fs/promises');
 const {tmpdir} = await import('node:os');
 const {join} = await import('node:path');
 const root=await mkdtemp(join(tmpdir(),'researchos-agent-quant-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const settings={collector:{list:async()=>({events:[]})},filename:join(root,'desk.json')};
 const desk=createResearchAgentDesk(settings);
 const api = createResearchAgentDeskApi({desk,host:'127.0.0.1'});
 const server = createServer((req,res) => api(req,res,new URL(req.url,'http://localhost')));
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(() => new Promise(resolve => server.close(resolve)));
 const url = 'http://127.0.0.1:' + server.address().port + '/api/agent-desk/quant-review';
 const body = JSON.stringify({initialCashTicks:'1000000', throughSequence:11,
  orders:[{sequence:11,side:'buy',quantity:10}]});
 const headers = {'Content-Type':'application/json'};
 assert.equal((await fetch(url,{method:'POST',headers,body})).status,403);
 headers['X-ResearchOS-Agent-Run']='1';
 const unsupported=await fetch(url,{method:'POST',headers,body:JSON.stringify({...JSON.parse(body),datasetId:'private'})});
 const refusal=await unsupported.json();
 assert.equal(refusal.disposition,'abstained-unsupported-dataset');
 assert.equal(refusal.reviewId,undefined);
 assert.equal(refusal.manifest,null);
 const result = await fetch(url,{method:'POST',headers,body});
 assert.equal(result.status,200);
 const report = await result.json();
 assert.equal(report.disposition,'human-review-required');
 assert.equal(report.manifest.source.kind,'synthetic');
 assert.equal(report.baseline.fills,10);
 assert.equal(report.challenges[1].fills,0);
 assert.equal(report.challenges[2].name,'After-cutoff negative control');
 assert.equal(report.challenges[2].validation.status,'passed');
 assert.equal(report.challenges[2].fills,0);
 assert.equal(report.baseline.validation.status,'passed');
 assert.match(report.baseline.inputSha256,/^[a-f0-9]{64}$/);
 assert.equal(report.transitions.at(-1).status,'human-review-required');
 assert.match(report.reviewId,/^[a-f0-9]{64}$/);
 assert.equal(report.humanDecision,null);
 const evidenceUrl=url.replace('quant-review','quant-evidence')+'?id='+report.reviewId;
 assert.equal((await fetch(evidenceUrl,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 assert.equal((await (await fetch(evidenceUrl)).json()).id,report.reviewId);
 const decisionUrl=url.replace('quant-review','quant-decision');
 const postDecision=(decision,postHeaders=headers)=>fetch(decisionUrl,{method:'POST',headers:postHeaders,
  body:JSON.stringify(decision)});
 const action={id:report.reviewId,disposition:'accept-for-research',note:'Reviewed synthetic cutoff and fees.'};
 assert.equal((await postDecision(action,{'Content-Type':'application/json'})).status,403);
 const published=await postDecision(action);
 assert.equal(published.status,200);
 const resolved=await published.json();
 assert.equal(resolved.decision.disposition,'accept-for-research');
 assert.equal((await postDecision({...action,disposition:'reject'})).status,409);
 assert.deepEqual(await (await postDecision(action)).json(),resolved);
 assert.deepEqual(await createResearchAgentDesk(settings).getQuantReview(report.reviewId),resolved);
 const dataset = await loadMboDataset();
 const {runMboScenario} = await import('../lib/mbo-scenario.mjs');
 const {auditMboScenario,reviewSyntheticExperiment} = await import('../lib/quant-experiment-review.mjs');
 const sample = await runMboScenario(dataset,JSON.parse(body));
 const transferred=await reviewSyntheticExperiment({...JSON.parse(body),expectedInputSha256:sample.experiment.inputSha256});
 assert.equal(transferred.baseline.validation.status,'passed');
 const mismatched=await reviewSyntheticExperiment({...JSON.parse(body),expectedInputSha256:'a'.repeat(64)});
 assert.equal(mismatched.disposition,'rejected-validation');
 assert.deepEqual(mismatched.challenges,[]);
 assert(mismatched.baseline.validation.failures.includes('reference-input-fingerprint-mismatch'));
 sample.journal[0].executionSequence=21;
 sample.journal[0].feeTicks=111;
 const audit=auditMboScenario(sample,dataset);
 assert.equal(audit.status,'failed');
 assert(audit.failures.includes('execution-outside-replay-clock'));
 assert(audit.failures.includes('fee-reconciliation-failed'));
 const abstained=await reviewSyntheticExperiment({initialCashTicks:'0',orders:[{sequence:11,side:'buy',quantity:1}]});
 assert.equal(abstained.disposition,'abstained-no-baseline-fills');
 const abstention=await desk.saveQuantReview(abstained);
 assert.equal((await postDecision({...action,id:abstention.id})).status,409);
 const schedule={startSequence:5,side:'buy',quantity:100,slices:4,intervalNs:'1000000000',
  volumeProfile:{knownSequence:4,weights:[1,1,1,7]},maxParticipationBps:1000};
 const sliced=await reviewSyntheticExperiment({initialCashTicks:'10000000',throughSequence:8,schedule});
 assert.deepEqual(sliced.configuration.schedule,schedule);
 assert.equal(sliced.baseline.fills,5);
 assert(sliced.challenges.every(row=>row.schedule.withheldByParticipation===95 && row.validation.status==='passed'));
 assert.equal(sliced.challenges.at(-1).scheduleBenchmark.filledQuantity,0);
 const altered=await runMboScenario(dataset,{initialCashTicks:'10000000',throughSequence:8,schedule});
 altered.schedule.releasedQuantity++;
 assert(auditMboScenario(altered,dataset).failures.includes('schedule-quantity-reconciliation-failed'));
});

test('a fixed-time schedule releases bounded slices and reports quantities beyond the cutoff', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async () => {
 const {runMboScenario} = await import('../lib/mbo-scenario.mjs');
 const dataset = await loadMboDataset();
 const result = await runMboScenario(dataset, {initialCashTicks:'1000000', throughSequence:13,
  schedule:{startSequence:11, side:'buy', quantity:10, slices:3, intervalNs:'2000000000'}});
 assert.deepEqual(result.orders.map(order=>[order.sequence,order.quantity]), [[11,4],[13,3]]);
 assert.equal(result.schedule.unreleasedQuantity,3);
 assert.deepEqual(result.journal.map(row=>row.status), ['filled','book-unavailable']);
});

test('a declared volume curve respects publication timing and the observed participation cap', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async () => {
 const {runMboScenario} = await import('../lib/mbo-scenario.mjs');
 const dataset = await loadMboDataset();
 const schedule = {startSequence:5,side:'buy',quantity:100,slices:4,intervalNs:'1000000000',
  volumeProfile:{knownSequence:4,weights:[1,1,1,7]},maxParticipationBps:1000};
 const report = await runMboScenario(dataset,{initialCashTicks:'10000000',throughSequence:8,schedule});
 assert.equal(report.schedule.kind,'declared-volume-profile-v1');
 assert.equal(report.schedule.withheldByParticipation,95);
 assert.deepEqual(report.orders.map(row=>[row.sequence,row.quantity]),[[8,5]]);
 assert.equal(report.scheduleBenchmark.shortfallHalfTicks,'5');
 assert.equal(report.scheduleBenchmark.unfilledQuantity,95);
 const abstained = await runMboScenario(dataset,{initialCashTicks:'10000000',throughSequence:7,schedule});
 assert.deepEqual(abstained.orders,[]);
 assert.equal(abstained.scheduleBenchmark.shortfallHalfTicks,null);
 await assert.rejects(runMboScenario(dataset,{initialCashTicks:'10000000',throughSequence:8,
  schedule:{...schedule,volumeProfile:{...schedule.volumeProfile,knownSequence:8}}}),/at or before/);
});

test('native partition audit preserves independent books and identifies the first invalid event', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async ()=>{
 const {createMboDataset} = await import('../lib/mbo-dataset.mjs');
 const {inspectMboQuality,inspectMboQualityBatch} = await import('../lib/mbo-quality.mjs');
 const good = await loadMboDataset();
 const {source,instrument,session} = good.manifest;
 const events = good.events.slice(0,3);
 const duplicate = {...events[1],sequence:events[2].sequence,eventTimeNs:events[2].eventTimeNs};
 const invalid = createMboDataset({schemaVersion:1,source,instrument,session,datasetId:'bad-partition',
  events:[...events.slice(0,2),duplicate]});
 const overlapping = createMboDataset({schemaVersion:1,source,instrument,session,datasetId:'other-partition',
  events});
 const report = await inspectMboQualityBatch([invalid,good,overlapping]);
 assert.equal(report.engineMode,'native-batch');
 assert.equal(report.partitions[0].reconstruction.status,'model-check-failed');
 assert.equal(report.partitions[0].reconstruction.failedSequence,duplicate.sequence);
 assert.deepEqual(report.partitions[1],await inspectMboQuality(good));
 assert.deepEqual(report.partitions[2],await inspectMboQuality(overlapping));
 const fallback = await inspectMboQualityBatch([good],'/market-core-missing');
 assert.equal(fallback.engineMode,'individual-check-fallback');
 assert.equal(fallback.partitions[0].reconstruction.status,'engine-unavailable');
 await assert.rejects(inspectMboQualityBatch([good,good]),/unique MarketCore partitions/);
});

test('quote and market-by-price observations keep cutoff, provenance, and book types distinct', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t=>{
 const call=await withApi(t);
 const observed=await call('observations?sequence=11&depthLevels=1');
 assert.equal(observed.status,200);
 const {quote,depth}=observed.body;
 const {manifest}=await loadMboDataset();
 assert.equal(quote.kind,'top-of-book-quote');
 assert.equal(depth.kind,'market-by-price-snapshot');
 assert.equal(quote.source.datasetSha256,manifest.sha256);
 assert.equal(quote.source.kind,'derived-from-mbo');
 assert.deepEqual(quote.bid,depth.bids[0]);
 assert.equal(depth.bids.length,1);
 assert.equal(depth.asks.length,1);
 assert.equal(depth.truncated,true);
 assert.deepEqual(Object.keys(depth.bids[0]),['priceTicks','quantity']);
 const gap=(await call('observations?sequence=13')).body;
 assert.equal(gap.depth.status,'awaiting-reset');
 assert.deepEqual(gap.depth.bids,[]);
 assert.equal(gap.quote.bid,null);
 assert.equal((await call('observations?sequence=12')).status,404);
 assert.equal((await call('observations?sequence=11&depthLevels=21')).status,400);
 assert.equal((await call('observations?sequence=11&datasetId=private')).status,400);
});

test('passive queue consumes observed evidence once and stops at a gap or cancellation', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const {createMboDataset} = await import('../lib/mbo-dataset.mjs');
 const {runMboPassive} = await import('../lib/mbo-passive.mjs');
 const {manifest} = await loadMboDataset();
 const {datasetId, source, instrument, session} = manifest;
 const events = [
  {sequence:1,action:'reset'},
  {sequence:2,action:'add',orderId:'1',side:'bid',priceTicks:100,quantity:10},
  {sequence:3,action:'add',orderId:'2',side:'ask',priceTicks:110,quantity:30},
  {sequence:4,action:'add',orderId:'3',side:'bid',priceTicks:100,quantity:20},
  {sequence:5,action:'cancel',orderId:'1',quantity:4},
  {sequence:6,action:'execute',orderId:'1',quantity:6},
  {sequence:7,action:'execute',orderId:'3',quantity:3},
  {sequence:8,action:'execute',orderId:'3',quantity:2},
  {sequence:10,action:'execute',orderId:'3',quantity:1}
 ].map(row=>({...row,eventTimeNs:String(1736173800000000000n+BigInt(row.sequence))}));
 const fixture = createMboDataset({schemaVersion:1,datasetId,source,instrument,session,events});
 const input = {sequence:3,side:'buy',quantity:12,limitPriceTicks:100,feeBps:5};
 const study = await runMboPassive(fixture,input);
 assert.equal(study.initialQuantityAhead,10);
 assert.equal(study.status,'cancelled-on-gap');
 assert.deepEqual(study.fills.map(fill=>[fill.sequence,fill.quantity]),[[7,3],[8,2]]);
 assert.equal(study.unfilledQuantity,7);
 assert.equal(study.feeTicks,1);
 assert.equal((await runMboPassive(fixture,{...input,cancelSequence:7})).filledQuantity,0);
 assert.equal((await runMboPassive(fixture,{...input,latencyNs:'2'})).initialQuantityAhead,26);
 assert.equal((await runMboPassive(fixture,{...input,throughSequence:6})).filledQuantity,0);
 assert.equal((await runMboPassive(fixture,{...input,limitPriceTicks:110})).status,'rejected-marketable');
 assert.equal((await runMboPassive(fixture,{...input,quantity:4})).status,'filled');

 const funded = await runMboPassive(fixture,{...input,quantity:10,initialCashTicks:'1001',throughSequence:8});
 assert.equal(funded.portfolio.cashTicks,'500');
 assert.equal(funded.portfolio.position,5);
 assert.equal(funded.portfolio.equityTicks,'1000');
 assert.equal(funded.portfolio.pnlTicks,'-1');
 assert.deepEqual(funded.fills.map(fill=>fill.feeTicks),[1,0]);
 const underfunded = await runMboPassive(fixture,{...input,initialCashTicks:'1200'});
 assert.equal(underfunded.status,'rejected-insufficient-cash-or-position');
 const mirror = createMboDataset({schemaVersion:1,datasetId,source,instrument,session,
  events:events.map(event=>event.side ? {...event,side:event.side === 'bid' ? 'ask' : 'bid',
   priceTicks:event.priceTicks === 110 ? 90 : event.priceTicks} : event)});
 const sold = await runMboPassive(mirror,{...input,side:'sell',quantity:10,initialCashTicks:'0',
  initialPosition:10,initialBasisTicks:'1000',throughSequence:8});
 assert.equal(sold.portfolio.cashTicks,'499');
 assert.equal(sold.portfolio.realizedPnlTicks,'-1');
 assert.equal(sold.portfolio.unrealizedPnlTicks,'-50');
 const {runMboInventoryQuote} = await import('../lib/mbo-inventory-quote.mjs');
 const quoteInputs = {sequence:3,throughSequence:8,initialCashTicks:'1001',targetPosition:7,maximumQuoteQuantity:4};
 const quote = await runMboInventoryQuote(fixture,quoteInputs);
 assert.deepEqual(quote.decision.order,{side:'buy',quantity:4,limitPriceTicks:100});
 assert.equal(quote.portfolio.position,4);
 assert.equal(quote.portfolio.cashTicks,'601');
 const nextCutoff = await runMboInventoryQuote(fixture,{...quoteInputs,throughSequence:6});
 assert.deepEqual(nextCutoff.decision,quote.decision);
 assert.notEqual(nextCutoff.experiment.inputSha256,quote.experiment.inputSha256);
 assert.equal(nextCutoff.filledQuantity,0);
 const quoteSell = await runMboInventoryQuote(mirror,{...quoteInputs,initialPosition:10,
  initialBasisTicks:'1000',targetPosition:8});
 assert.deepEqual(quoteSell.decision.order,{side:'sell',quantity:2,limitPriceTicks:100});
 assert.equal(quoteSell.portfolio.position,8);
 const noQuote = await runMboInventoryQuote(fixture,{...quoteInputs,targetPosition:0});
 assert.equal(noQuote.decision.reason,'already-at-target');
 assert.equal(noQuote.passive,null);
 assert.equal(noQuote.portfolio.cashTicks,'1001');
 assert.equal((await runMboInventoryQuote(fixture,{...quoteInputs,maxSpreadTicks:5})).decision.reason,'spread-exceeds-limit');
 assert.equal((await runMboInventoryQuote(fixture,{...quoteInputs,sequence:2})).decision.reason,
  'two-sided-unlocked-quote-required');
 await assert.rejects(runMboInventoryQuote(fixture,{...quoteInputs,feeBps:10001,targetPosition:0}),/Fee/i);
 await assert.rejects(runMboInventoryQuote(fixture,{...quoteInputs,maximumQuoteQuantity:0}),/quote size/);
 const {runMboScenario} = await import('../lib/mbo-scenario.mjs');
 const mixed = await runMboScenario(fixture,{initialCashTicks:'1100',throughSequence:8,
  passiveOrder:{...input,quantity:8,feeBps:0},
  orders:[{sequence:3,side:'buy',quantity:3}]});
 assert.equal(mixed.journal[0].reason,'passive-portfolio-reservation');
 assert.equal(mixed.passive.filledQuantity,5);
 assert.equal(mixed.passive.status,'expired-at-cutoff');
 assert.equal(mixed.position,5);
 assert.equal(mixed.cashTicks,'600');
 const overlap = await runMboScenario(fixture,{initialCashTicks:'10000',throughSequence:8,
  passiveOrder:{...input,quantity:8,feeBps:0},
  orders:[{sequence:3,side:'buy',quantity:25},{sequence:4,side:'sell',quantity:15}]});
 assert.equal(overlap.passive.status,'cancelled-overlap-with-hypothetical-depth');
 assert.equal(overlap.passive.filledQuantity,0);
 assert.equal(overlap.position,10);
 const passiveOrders=[{...input,quantity:4},{...input,quantity:4}];
 const shared=await runMboScenario(fixture,{initialCashTicks:'1000',throughSequence:8,orders:[],passiveOrders});
 assert.deepEqual(shared.passiveOrders.map(row=>[row.status,row.filledQuantity]),[
  ['filled',4],['rejected-overlapping-passive-level',0]
 ]);
 assert.equal(shared.position,4);
 assert.equal(shared.cashTicks,'599');
 const {auditMboScenario,reviewSyntheticExperiment}=await import('../lib/quant-experiment-review.mjs');
 assert.equal(auditMboScenario(shared,fixture).status,'passed');
 const altered=structuredClone(shared);
 altered.passiveOrders[0].journal[1].fill.observedOrderId='15';
 assert(auditMboScenario(altered,fixture).failures.includes('invalid-passive-execution-evidence'));
 const duplicated=structuredClone(shared);
 duplicated.passiveOrders[1].journal[0].ledgerStep=duplicated.passiveOrders[0].journal[0].ledgerStep;
 assert(auditMboScenario(duplicated,fixture).failures.includes('mixed-ledger-step-order'));
 const reviewed=await reviewSyntheticExperiment({initialCashTicks:'10000000',throughSequence:11,
  passiveOrders:[{sequence:6,side:'sell',quantity:3,limitPriceTicks:10005}],
  orders:[{sequence:11,side:'buy',quantity:2}]});
 assert.equal(reviewed.disposition,'human-review-required');
 assert.equal(reviewed.challenges.at(-1).passiveFills,0);
 assert.equal(reviewed.challenges.at(-1).validation.status,'passed');
 const blocked=await runMboScenario(fixture,{initialCashTicks:'700',throughSequence:8,orders:[],passiveOrders:[
  {...input,quantity:4},{sequence:3,side:'sell',quantity:4,limitPriceTicks:110}
 ]});
 assert.equal(blocked.passiveOrders[1].status,'rejected-insufficient-cash-or-position');
 const deeper=createMboDataset({schemaVersion:1,datasetId,source,instrument,session,events:[
  ...events.slice(0,3),{...events[3],priceTicks:90},...events.slice(4)
 ]});
 const capped=await runMboScenario(deeper,{initialCashTicks:'700',orders:[],passiveOrders:[
  {...input,sequence:4,quantity:4},{...input,sequence:4,limitPriceTicks:90,quantity:4}
 ]});
 assert.equal(capped.passiveOrders[0].status,'cancelled-on-gap');
 assert.equal(capped.passiveOrders[1].status,'rejected-insufficient-cash-or-position');
 await assert.rejects(runMboScenario(fixture,{initialCashTicks:'1000',orders:[],passiveOrders:[]} ),/1 to 8/);
 const call = await withApi(t);
 const reply = await call('passive',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({sequence:6,side:'sell',quantity:10,limitPriceTicks:10005})});
 assert.equal(reply.status,200);
 assert.equal(reply.body.status,'cancelled-on-gap');
 assert.equal(reply.body.filledQuantity,0);
});

test('fill-or-kill does not consume depth or fees on an incomplete sweep', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const call = await withApi(t);
 const order = {sequence:11,side:'buy',quantity:300,limitPriceTicks:10005,feeBps:5,timeInForce:'FOK'};
 const reply = await call('scenario',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({initialCashTicks:'10000000',throughSequence:11,
   orders:[order,{...order,quantity:225}]})});
 assert.equal(reply.status,200);
 assert.deepEqual(reply.body.journal[0].fills,[]);
 assert.equal(reply.body.journal[0].feeTicks,0);
 assert.equal(reply.body.journal[0].reason,'fill-or-kill-insufficient-depth');
 assert.deepEqual(reply.body.journal[1].fills,[{priceTicks:10005,quantity:225}]);
 assert.equal(reply.body.position,225);
 assert.equal((await call('replay?sequence=11&side=buy&quantity=1&timeInForce=unknown')).status,400);
});

test('execution costs preserve depth identity and reject adverse prices beyond the limit', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async () => {
 const {runMboScenario} = await import('../lib/mbo-scenario.mjs');
 const dataset = await loadMboDataset();
 const order = {sequence:11,side:'buy',quantity:225,slippageTicks:1,feeBps:5,rebateBps:2};
 const report = await runMboScenario(dataset,{initialCashTicks:'10000000',throughSequence:11,
  orders:[{...order,limitPriceTicks:10005},{...order,limitPriceTicks:10006},
   {sequence:11,side:'buy',quantity:1,limitPriceTicks:10005}]});
 const [limited,filled,reserved] = report.journal;
 assert.equal(limited.fills.length,0);
 assert.equal(limited.feeTicks,0);
 assert.deepEqual(filled.fills,[{priceTicks:10006,observedPriceTicks:10005,quantity:225}]);
 assert.equal(filled.commissionTicks,1126);
 assert.equal(filled.rebateTicks,450);
 assert.equal(filled.feeTicks,676);
 assert.equal(filled.adverseSlippageTicks,225);
 assert.equal(reserved.fills.length,0);
 assert.equal(report.cashTicks,'7747974');
});

test('native checkpoint resume preserves full replay across exact, gap and reset cutoffs', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async () => {
 const {defaultMarketCoreBinary,reconstructMbo} = await import('../lib/market-core.mjs');
 const {encodeMboEvents} = await import('../lib/mbo-dataset.mjs');
 const {events} = await loadMboDataset();
 const selected = [9,11,13,15,21].map(seq=>events.find(event=>event.sequence===seq));
 const cli = defaultMarketCoreBinary();
 const cold = await reconstructMbo(cli,encodeMboEvents(events),selected);
 const resumed = await reconstructMbo(cli,encodeMboEvents(events.filter(event=>event.sequence>9)),selected,cold[0]);
 assert.deepEqual(resumed,cold);
 const stale = await reconstructMbo(cli,encodeMboEvents(events.filter(event=>event.sequence>13)),selected.slice(2),cold[2]);
 assert.deepEqual(stale,cold.slice(2));
 const corrupt = structuredClone(cold[0]);
 corrupt.bids[0].orders[0].orderId = corrupt.asks[0].orders[0].orderId;
 await assert.rejects(reconstructMbo(cli,'',[selected[0]],corrupt),/reconstruct/);
});

test('experiment input fingerprint binds evidence, assumptions and the engine version', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async () => {
 const {runMboScenario} = await import('../lib/mbo-scenario.mjs');
 const {compareMboReports} = await import('../mbo-compare.js');
 const dataset = await loadMboDataset();
 const config = {initialCashTicks:'10000000', orders:[{sequence:11,side:'buy',quantity:2}]};
 const run = await runMboScenario(dataset,config);
 const same = await runMboScenario(dataset,{orders:[{quantity:2,side:'buy',sequence:11}],initialCashTicks:'10000000'});
 assert.match(run.experiment.engine.version,/^\d+\.\d+\.\d+$/);
 assert.equal(run.experiment.inputSha256,same.experiment.inputSha256);
 const fee = await runMboScenario(dataset,{...config,orders:[{...config.orders[0],feeBps:5}]});
 assert.notEqual(run.experiment.inputSha256,fee.experiment.inputSha256);
 const comparison=compareMboReports(run,fee);
 assert.equal(comparison.netFeeDifferenceTicks,'11');
 assert.equal(comparison.filledShareDifference,0);
 assert.equal(comparison.candidateInputSha256,fee.experiment.inputSha256);
 assert.equal(comparison.scheduleShortfallDifferenceHalfTicks,null);
 const schedule={startSequence:5,side:'buy',quantity:100,slices:4,intervalNs:'1000000000',maxParticipationBps:1000};
 const plan={initialCashTicks:'10000000',throughSequence:8,schedule};
 const first=await runMboScenario(dataset,plan);
 const costlier=await runMboScenario(dataset,{...plan,schedule:{...schedule,feeBps:5}});
 assert.equal(compareMboReports(first,costlier).scheduleShortfallDifferenceHalfTicks,'52');
 const incomplete=await runMboScenario(dataset,{...plan,schedule:{...schedule,maxParticipationBps:1}});
 assert.equal(compareMboReports(first,incomplete).scheduleShortfallDifferenceHalfTicks,null);
 assert.throws(()=>compareMboReports(run,{...fee,experiment:{...fee.experiment,engine:{version:'9.0.0'}}}),/versions/);
});

test('liquidity windows abstain across gaps and markouts stay retrospective', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const call = await withApi(t);
 const liquid = (await call('liquidity?sequence=11&windowEvents=6&depthLevels=2')).body;
 assert.equal(liquid.totalTransitions,6);
 assert.equal(liquid.quoteTransitions,6);
 assert.ok(Number.isFinite(liquid.orderFlowImbalance));
 assert.ok(Number.isFinite(liquid.rows.at(-1).micropriceTicks));
 assert.ok(liquid.executionsPerSecond > 0);
 const gap = (await call('liquidity?sequence=14&windowEvents=4')).body;
 assert.equal(gap.orderFlowImbalance,null);
 assert.equal(gap.executionsPerSecond,null);
 assert.equal(gap.rows.at(-1).quoteStatus,'awaiting-reset');
 const early = (await call('markouts?sequence=8&windowEvents=7&horizonEvents=1')).body;
 assert.equal(early.observedExecutions,1);
 assert.equal(early.observedSamples,0);
 const retrospective = (await call('markouts?sequence=11&windowEvents=10&horizonEvents=1')).body;
 assert.equal(retrospective.kind,'retrospective-mbo-markouts');
 assert.deepEqual(retrospective.samples.map(row=>[row.sequence,row.markSequence,row.restingSide]),[[8,9,'ask']]);
 const replay = (await call('replay?sequence=8')).body;
 assert(!Object.hasOwn(replay,'samples'));
 const {simulateMboSweep} = await import('../lib/mbo-simulation.mjs');
 const crossed = {status:'ready',bids:[{priceTicks:11,quantity:20}],asks:[{priceTicks:10,quantity:20}]};
 assert.equal(simulateMboSweep(crossed,{side:'buy',quantity:1}).unfilledReason,'crossed-book');
});

test('seeded synthetic liquidity stress is reproducible and compares matched controls', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const call = await withApi(t);
 const post = input => call('shock-study',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
 const configuration={seed:17,depthLossBps:9500,extraSpreadTicks:20};
 const {status,body} = await post(configuration);
 assert.equal(status,200);
 assert.equal(body.kind,'synthetic-mbo-shock-comparison');
 assert.equal(body.control.manifest.source.kind,'synthetic');
 assert.notEqual(body.control.manifest.sha256,body.shock.manifest.sha256);
 assert(body.difference.filledQuantity<0);
 assert(body.difference.averageFillPriceTicks>0);
 assert.deepEqual((await post(configuration)).body,body);
 const zero=(await post({...configuration,depthLossBps:0,extraSpreadTicks:0})).body;
 assert.deepEqual(zero.difference,{filledQuantity:0,averageFillPriceTicks:0});
 assert.equal((await post({seed:-1})).status,400);
});

test('fixture selection keeps native state and simulation scoped to the selected synthetic feed', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const call=await withApi(t);
 const {body:catalog}=await call('fixtures');
 assert.equal(catalog.fixtures.length,3);
 const alternate=catalog.fixtures.find(row=>row.id.startsWith('synthetic-shock-'));
 const dataset=(await call('dataset?datasetId='+alternate.id)).body;
 assert.equal(dataset.manifest.datasetId,alternate.id);
 const cutoff=dataset.manifest.lastSequence;
 const alternateReplay=(await call('replay?sequence='+cutoff+'&datasetId='+alternate.id)).body;
 assert.equal(alternateReplay.datasetId,alternate.id);
 const ordinary=(await call('replay?sequence=11')).body;
 assert.equal(ordinary.datasetId,catalog.defaultDatasetId);
 const quality=(await call('quality')).body;
 assert.equal(quality.reconstruction.status,'model-checked');
 assert.equal(quality.gaps[0].missingSequenceCount,1);
 const scenario=await call('scenario',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({datasetId:alternate.id,initialCashTicks:'10000000',orders:[{sequence:cutoff,side:'buy',quantity:2}]})});
 assert.equal(scenario.body.manifest.datasetId,alternate.id);
 assert.equal((await call('dataset?datasetId=%2Fprivate%2Fpath')).status,400);
});
