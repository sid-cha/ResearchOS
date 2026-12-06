import {reconstructMbo, defaultMarketCoreBinary} from './market-core.mjs';
import {encodeMboEvents, loadMboDataset} from './mbo-dataset.mjs';
import {simulateMboSweep} from './mbo-simulation.mjs';
import {fault} from './research-provider.mjs';

const replayParams = ['sequence', 'side', 'quantity', 'limitPriceTicks', 'feeBps', 'maxSpreadTicks'];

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
 return {
  side,
  quantity: integer(params.get('quantity'), 'Quantity', 1, 1000000),
  limitPriceTicks: params.has('limitPriceTicks') ? integer(params.get('limitPriceTicks'), 'Limit price', 1, 1000000000) : null,
  feeBps: params.has('feeBps') ? integer(params.get('feeBps'), 'Fee', 0, 10000) : 0
 };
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

export function createMboApi({cliPath = defaultMarketCoreBinary()} = {}) {
 let fixture;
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
   if (req.method !== 'GET') throw fault('MarketCore endpoints are read only', 405);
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
    snapshots.set(sequence, reconstructMbo(cliPath, input, [event]).then(([book]) => book).catch(error => {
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
