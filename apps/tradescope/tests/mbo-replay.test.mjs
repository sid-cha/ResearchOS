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
 const {saveMboExperiment, compareMboExperiments} = await import('../lib/mbo-experiments.mjs');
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
 const reply = await post(body);
 assert.equal(reply.status, 200);
 assert.equal(reply.body.manifest.source.kind, 'synthetic');
 assert.equal(reply.body.position, 10);
 assert.equal(reply.body.maxCheckpointDrawdownBps, 0);
});

test('Agent Desk runs bounded synthetic challenges behind its local-write guard', {
 skip: process.env.REQUIRE_MARKET_CORE !== '1'
}, async t => {
 const {createResearchAgentDeskApi} = await import('../lib/research-agent-desk.mjs');
 const api = createResearchAgentDeskApi({host:'127.0.0.1'});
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
 const result = await fetch(url,{method:'POST',headers,body});
 assert.equal(result.status,200);
 const report = await result.json();
 assert.equal(report.disposition,'human-review-required');
 assert.equal(report.manifest.source.kind,'synthetic');
 assert.equal(report.baseline.fills,10);
 assert.equal(report.challenges[1].fills,0);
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
