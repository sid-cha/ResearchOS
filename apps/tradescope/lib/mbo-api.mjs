import {reconstructMbo, defaultMarketCoreBinary, createMarketCoreCapabilityProbe} from './market-core.mjs';
import {encodeMboEvents} from './mbo-dataset.mjs';
import {DEFAULT_MBO_FIXTURE, listMboFixtures, loadMboFixture} from './mbo-fixtures.mjs';
import {topOfBookMetrics, summarizeMboLiquidity, summarizeRetrospectiveMarkouts} from './mbo-liquidity.mjs';
import {inspectMboQuality} from './mbo-quality.mjs';
import {projectMboObservations} from './mbo-observations.mjs';
import {runMboInventoryQuote} from './mbo-inventory-quote.mjs';
import {runMboPassive} from './mbo-passive.mjs';
import {runMboShockStudy} from './mbo-shock-study.mjs';
import {runMboScenario} from './mbo-scenario.mjs';
import {normalizeMboOrder, simulateMboSweep} from './mbo-simulation.mjs';
import {fault} from './research-provider.mjs';

const replayParams = ['sequence', 'side', 'quantity', 'limitPriceTicks', 'feeBps', 'maxSpreadTicks', 'timeInForce', 'rebateBps', 'slippageTicks'];

function integer(value, label, min, max) {
 if (!/^(0|[1-9]\d{0,9})$/.test(value ?? '') || Number(value) < min || Number(value) > max) {
  throw fault(label + ' must be an integer between ' + min + ' and ' + max);
 }
 return Number(value);
}

function replayOrder(params) {
 if (!replayParams.slice(1).some(key => params.has(key))) return null;
 const side = params.get('side');
 if (side !== 'buy' && side !== 'sell') throw fault('Choose a buy or sell side');
 return normalizeMboOrder({
  side,
  quantity: integer(params.get('quantity'), 'Quantity', 1, 1000000),
  limitPriceTicks: params.has('limitPriceTicks') ? integer(params.get('limitPriceTicks'), 'Limit price', 1, 1000000000) : null,
  feeBps: params.has('feeBps') ? integer(params.get('feeBps'), 'Fee', 0, 10000) : 0,
  timeInForce: params.get('timeInForce') ?? undefined,
  rebateBps: params.has('rebateBps') ? integer(params.get('rebateBps'), 'Rebate', 0, 10000) : undefined,
  slippageTicks: params.has('slippageTicks') ? integer(params.get('slippageTicks'), 'Slippage', 0, 1000000000) : undefined
 });
}

function strategyDecision(metrics, maxSpreadTicks) {
 if (maxSpreadTicks === null) return null;
 const spread = metrics.spreadTicks;
 const triggered = spread !== null && spread <= maxSpreadTicks;
 const reason = spread === null ? 'The strategy requires a two-sided quote.' :
  triggered ? 'The spread is within the configured limit.' : 'The spread exceeds the configured limit.';
 return {method: 'max-spread-ioc', maxSpreadTicks, triggered, reason};
}

async function scenarioConfiguration(req) {
 if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
  throw fault('Scenario configuration must be JSON', 415);
 }
 const chunks = [];
 let size = 0;
 for await (const chunk of req.iterator({destroyOnReturn:false})) {
  size += chunk.length;
  if (size > 16384) throw fault('Scenario configuration exceeds 16 KiB', 413);
  chunks.push(chunk);
 }
 try { return JSON.parse(Buffer.concat(chunks)); }
 catch { throw fault('Invalid scenario JSON'); }
}

async function replaySnapshot(cliPath, {dataset,input}, event, snapshots) {
 // The resume state always comes from the same immutable fixture.
 const previous = dataset.events.findLast(row => row.sequence < event.sequence && snapshots.has(row.sequence));
 if (previous) {
  try {
   const checkpoint = await snapshots.get(previous.sequence);
   const suffix = dataset.events.filter(row => row.sequence > previous.sequence && row.sequence <= event.sequence);
   return (await reconstructMbo(cliPath, encodeMboEvents(suffix), [event], checkpoint))[0];
  } catch (error) {
   if (error.status === 503) throw error;
   // Older installed binaries and invalid resume frames can use cold replay.
  }
 }
 return (await reconstructMbo(cliPath, input, [event]))[0];
}

export function createMboApi({cliPath = defaultMarketCoreBinary()} = {}) {
 const marketCoreCapability = createMarketCoreCapabilityProbe(cliPath);
 const fixtures = new Map();
 let scenarioRunning = false;
 let analysisRunning = false;
 async function fixtureFor(datasetId) {
  const id = datasetId ?? DEFAULT_MBO_FIXTURE;
  if (!listMboFixtures().some(fixture=>fixture.id===id)) throw fault('Choose a bundled synthetic dataset');
  if (!fixtures.has(id)) {
   fixtures.set(id,loadMboFixture(id).then(dataset=>({
    dataset,input:encodeMboEvents(dataset.events),snapshots:new Map()
   })).catch(error=>{fixtures.delete(id);throw error;}));
  }
  return fixtures.get(id);
 }
 const reply = (res, status, payload) => {
  if (res.destroyed) return;
  res.writeHead(status, {
   'Content-Type': 'application/json; charset=utf-8',
   'Cache-Control': 'no-store',
   'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify(payload));
 };
 return async (req, res, url) => {
  const prefix = '/api/research/mbo/';
  if (!url.pathname.startsWith(prefix)) return false;
  const route = url.pathname.slice(prefix.length);
  const params = url.searchParams;
  try {
   if (['scenario','passive','shock-study','inventory-quote'].includes(route)) {
    if (req.method !== 'POST') throw fault('Submit a synthetic scenario via POST', 405);
    if (params.size) throw fault('Unsupported scenario query');
    const configuration = await scenarioConfiguration(req);
    if (scenarioRunning) throw fault('A scenario is already running. Retry shortly.', 429);
    scenarioRunning = true;
    try {
     try {
      if (route === 'shock-study') reply(res,200,await runMboShockStudy(configuration,cliPath));
      else {
       if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
        throw fault('Expected a scenario configuration object');
       }
       const {datasetId,...inputs} = configuration;
       const {dataset} = await fixtureFor(datasetId);
       const run = {passive:runMboPassive,scenario:runMboScenario,'inventory-quote':runMboInventoryQuote}[route];
       reply(res,200,await run(dataset,inputs,cliPath));
      }
     }
     catch (error) { throw error.status ? error : fault(error.message); }
    } finally { scenarioRunning = false; }
    return true;
   }
   if (req.method !== 'GET') throw fault('MarketCore endpoints are read only', 405);
   if (route === 'capabilities') {
    if (params.size) throw fault('Unsupported MarketCore capability query');
    reply(res,200,{schemaVersion:1,...await marketCoreCapability()});
    return true;
   }
   if (route === 'fixtures') {
    if (params.size) throw fault('Unsupported fixture query');
    reply(res,200,{schemaVersion:1,defaultDatasetId:DEFAULT_MBO_FIXTURE,fixtures:listMboFixtures()});
    return true;
   }
   const allowedByRoute = {dataset:[],quality:[],replay:replayParams,observations:['sequence','depthLevels'],liquidity:['sequence','windowEvents','depthLevels'],
    markouts:['sequence','windowEvents','horizonEvents']};
   if (!Object.hasOwn(allowedByRoute,route)) throw fault('Unknown MarketCore endpoint', 404);
   const allowed = ['datasetId',...allowedByRoute[route]];
   if ([...params.keys()].some(key => !allowed.includes(key) || params.getAll(key).length !== 1)) {
    throw fault('Unsupported MarketCore query');
   }
   const {dataset,input,snapshots} = await fixtureFor(params.get('datasetId'));
   if (route === 'dataset') {
    reply(res, 200, dataset);
    return true;
   }
   if (route === 'quality') {
    if (analysisRunning) throw fault('A market analysis is already running. Retry shortly.',429);
    analysisRunning = true;
    try { reply(res,200,await inspectMboQuality(dataset,cliPath)); }
    finally { analysisRunning = false; }
    return true;
   }
   const sequence = integer(params.get('sequence'), 'Sequence', 1, 1000000000);
   const eventIndex = dataset.events.findIndex(row => row.sequence === sequence);
   const event = dataset.events[eventIndex];
   if (!event) throw fault('Select a sequence present in the dataset', 404);
   if (route === 'liquidity' || route === 'markouts') {
    const windowEvents = integer(params.get('windowEvents') ?? '20','Window events',1,64);
    const depthLevels = integer(params.get('depthLevels') ?? '5','Depth levels',1,20);
    const horizonEvents = integer(params.get('horizonEvents') ?? '1','Horizon events',1,32);
    const window = dataset.events.slice(Math.max(0,eventIndex-windowEvents),eventIndex+1);
    if (analysisRunning) throw fault('A market analysis is already running. Retry shortly.',429);
    analysisRunning = true;
    try {
     const frames = await reconstructMbo(cliPath,input,window);
     const result = route === 'liquidity' ? summarizeMboLiquidity(window,frames,depthLevels) :
      summarizeRetrospectiveMarkouts(window,frames,horizonEvents);
     reply(res,200,{schemaVersion:1,source:'synthetic',datasetId:dataset.manifest.datasetId,
      sha256:dataset.manifest.sha256,throughSequence:sequence,...result});
    } finally { analysisRunning = false; }
    return true;
   }
   const order = replayOrder(params);
   const maxSpreadTicks = params.has('maxSpreadTicks') ? integer(params.get('maxSpreadTicks'), 'Maximum spread', 0, 1000000000) : null;
   const observationLevels=route==='observations'?integer(params.get('depthLevels')??'5','Depth levels',1,20):null;
   if (!snapshots.has(sequence)) {
    snapshots.set(sequence, replaySnapshot(cliPath, {dataset,input}, event, snapshots).catch(error => {
     snapshots.delete(sequence);
     throw error;
    }));
   }
   const book = await snapshots.get(sequence);
   if (observationLevels!==null) {
    reply(res,200,projectMboObservations(dataset,book,observationLevels));
    return true;
   }
   const metrics = topOfBookMetrics(book);
   const decision = strategyDecision(metrics, maxSpreadTicks);
   const simulation = order && (!decision || decision.triggered) ? simulateMboSweep(book, order) : null;
   reply(res, 200, {
    schemaVersion: 1,
    datasetId: dataset.manifest.datasetId,
    sha256: dataset.manifest.sha256,
    engine: 'market-core-cpp',
    book,
    metrics,
    decision,
    simulation
   });
  } catch (error) {
   reply(res, error.status ?? 500, {error: error.status ? error.message : 'The synthetic replay dataset is unavailable.'});
  }
  return true;
 };
}
