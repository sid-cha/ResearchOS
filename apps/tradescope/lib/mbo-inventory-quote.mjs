import {defaultMarketCoreBinary, reconstructMbo} from './market-core.mjs';
import {encodeMboEvents} from './mbo-dataset.mjs';
import {mboExperimentIdentity} from './mbo-experiment-contract.mjs';
import {createMboLedger, mboBidMark} from './mbo-ledger.mjs';
import {topOfBookMetrics} from './mbo-liquidity.mjs';
import {runMboPassive} from './mbo-passive.mjs';
import {normalizeMboOrder} from './mbo-simulation.mjs';

const fields = new Set(['sequence','throughSequence','initialCashTicks','initialPosition','initialBasisTicks',
 'targetPosition','maximumQuoteQuantity','maxSpreadTicks','latencyNs','feeBps','rebateBps','cancelSequence']);
const methodVersion = 'inventory-target-post-only-v1';
const whole = (value,min,max) => Number.isSafeInteger(value) && value >= min && value <= max;

export async function runMboInventoryQuote(dataset, input, cli = defaultMarketCoreBinary()) {
 const {manifest,events} = dataset;
 if (manifest.source.kind !== 'synthetic') throw new Error('Inventory targeting requires the synthetic event contract');
 if (!input || typeof input !== 'object' || Array.isArray(input) ||
     Object.keys(input).some(key=>!fields.has(key))) throw new Error('Invalid inventory quote configuration');
 const {sequence,throughSequence = manifest.lastSequence,initialCashTicks,initialPosition = 0,initialBasisTicks = '0',
  targetPosition,maximumQuoteQuantity,maxSpreadTicks = null,latencyNs = '0',feeBps,rebateBps,cancelSequence = null} = input;
 const start = events.findIndex(event=>event.sequence===sequence);
 const end = events.findIndex(event=>event.sequence===throughSequence);
 const cancellation = events.findIndex(event=>event.sequence===cancelSequence);
 if (start < 0 || end < start ||
     (cancelSequence !== null && (cancellation <= start || cancellation > end)) ||
     typeof latencyNs !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(latencyNs)) {
  throw new Error('Choose observed submission, cutoff and optional cancellation events with valid latency');
 }
 if (!whole(targetPosition,0,1000000) || !whole(maximumQuoteQuantity,1,1000000) ||
     (maxSpreadTicks !== null && !whole(maxSpreadTicks,0,1000000000))) {
  throw new Error('Supply a nonnegative inventory target, positive quote size cap and optional spread ceiling');
 }
 const opening = {initialCashTicks,initialPosition,initialBasisTicks};
 const ledger = createMboLedger(opening);
 const difference = targetPosition-initialPosition;
 const costs = normalizeMboOrder({side:'buy',quantity:1,feeBps,rebateBps});
 const options = {feeBps:costs.feeBps,rebateBps:costs.rebateBps,latencyNs,cancelSequence};
 const [decisionBook] = await reconstructMbo(cli,encodeMboEvents(events.slice(0,start+1)),[events[start]]);
 const {quoteStatus,spreadTicks} = topOfBookMetrics(decisionBook);
 let reason = null;
 if (!difference) reason = 'already-at-target';
 else if (quoteStatus !== 'two-sided') reason = 'two-sided-unlocked-quote-required';
 else if (maxSpreadTicks !== null && spreadTicks > maxSpreadTicks) reason = 'spread-exceeds-limit';
 let order = null, passive = null, portfolio;
 if (reason) {
  const closing = end === start ? decisionBook :
   (await reconstructMbo(cli,encodeMboEvents(events.slice(0,end+1)),[events[end]]))[0];
  portfolio = {opening,...ledger.mark(mboBidMark(closing))};
 } else {
  const side = difference > 0 ? 'buy' : 'sell';
  const level = side === 'buy' ? decisionBook.bids[0] : decisionBook.asks[0];
  order = {side,quantity:Math.min(Math.abs(difference),maximumQuoteQuantity),limitPriceTicks:level.priceTicks};
  passive = await runMboPassive(dataset,{...opening,...options,...order,sequence,throughSequence},cli);
  portfolio = passive.portfolio;
 }
 const kind = 'hypothetical-mbo-inventory-quote';
 const experiment = mboExperimentIdentity({kind,manifest,throughSequence,methodVersion,frame:decisionBook,
  inputs:{sequence,opening,targetPosition,maximumQuoteQuantity,maxSpreadTicks,...options}});
 return {schemaVersion:1,kind,manifest,throughSequence,experiment,
  decision:{sequence,targetPosition,startingPosition:initialPosition,quoteStatus,spreadTicks,reason,order},
  status:passive?.status ?? 'abstained',filledQuantity:passive?.filledQuantity ?? 0,
  portfolio,passive};
}
