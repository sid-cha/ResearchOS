import {reconstructMbo, defaultMarketCoreBinary, createMarketCoreCapabilityProbe} from './market-core.mjs';
import {encodeMboEvents, loadMboDataset} from './mbo-dataset.mjs';
import {runMboPassive} from './mbo-passive.mjs';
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

function topOfBookMetrics(book) {
 const [bid] = book.bids;
 const [ask] = book.asks;
 if (book.status !== 'ready' || !bid || !ask || bid.priceTicks > ask.priceTicks) {
  return {spreadTicks: null, midTicks: null, imbalance: null};
 }
 return {
  spreadTicks: ask.priceTicks - bid.priceTicks,
  midTicks: (bid.priceTicks + ask.priceTicks) / 2,
  imbalance: (bid.quantity - ask.quantity) / (bid.quantity + ask.quantity)
 };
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
 let fixture;
 let scenarioRunning = false;
 const snapshots = new Map();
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
   if (route === 'scenario' || route === 'passive') {
    if (req.method !== 'POST') throw fault('Submit a synthetic scenario via POST', 405);
    if (params.size) throw fault('Unsupported scenario query');
    const configuration = await scenarioConfiguration(req);
    if (scenarioRunning) throw fault('A scenario is already running. Retry shortly.', 429);
    scenarioRunning = true;
    try {
     const dataset = await loadMboDataset();
     const simulate = route === 'passive' ? runMboPassive : runMboScenario;
     try { reply(res, 200, await simulate(dataset, configuration, cliPath)); }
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
   if (route !== 'dataset' && route !== 'replay') throw fault('Unknown MarketCore endpoint', 404);
   const allowed = route === 'dataset' ? [] : replayParams;
   if ([...params.keys()].some(key => !allowed.includes(key) || params.getAll(key).length !== 1)) {
    throw fault('Unsupported MarketCore query');
   }
   fixture ??= loadMboDataset().then(dataset => ({dataset, input: encodeMboEvents(dataset.events)})).catch(error => {
    fixture = undefined;
    throw error;
   });
   const {dataset, input} = await fixture;
   if (route === 'dataset') {
    reply(res, 200, dataset);
    return true;
   }
   const sequence = integer(params.get('sequence'), 'Sequence', 1, 1000000000);
   const event = dataset.events.find(row => row.sequence === sequence);
   if (!event) throw fault('Select a sequence present in the dataset', 404);
   const order = replayOrder(params);
   const maxSpreadTicks = params.has('maxSpreadTicks') ? integer(params.get('maxSpreadTicks'), 'Maximum spread', 0, 1000000000) : null;
   if (!snapshots.has(sequence)) {
    snapshots.set(sequence, replaySnapshot(cliPath, {dataset,input}, event, snapshots).catch(error => {
     snapshots.delete(sequence);
     throw error;
    }));
   }
   const book = await snapshots.get(sequence);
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
