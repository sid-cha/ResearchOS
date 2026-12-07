import {encodeMboEvents,mboCutoffFilter} from './mbo-dataset.mjs';
import {quoteState} from './mbo-liquidity.mjs';
import {defaultMarketCoreBinary,reconstructMbo} from './market-core.mjs';

export function projectMboObservations(dataset, book, depthLevels) {
 const {manifest}=dataset;
 if (!Number.isInteger(depthLevels)||depthLevels<1||depthLevels>20) throw new Error('Choose 1 to 20 depth levels');
 const status=quoteState(book);
 const levels=side=>side.slice(0,depthLevels).map(({priceTicks,quantity})=>({priceTicks,quantity}));
 const bids=levels(book.bids), asks=levels(book.asks);
 const common={schemaVersion:1,source:{
  kind:'derived-from-mbo',datasetId:manifest.datasetId,datasetSha256:manifest.datasetSha256??manifest.sha256,
  datasetSourceKind:manifest.source.kind,engineVersion:book.engineVersion??null
 },instrument:manifest.instrument,sequence:book.sequence,eventTimeNs:book.eventTimeNs,status};
 return {
  quote:{...common,kind:'top-of-book-quote',bid:bids[0]??null,ask:asks[0]??null},
  depth:{...common,kind:'market-by-price-snapshot',depthLevels,bids,asks,
   truncated:book.bids.length>depthLevels||book.asks.length>depthLevels}
 };
}

export async function observeMboDataset(dataset,sequence,depthLevels,cli=defaultMarketCoreBinary()) {
 const index=dataset.events.findIndex(event=>event.sequence===sequence);
 if(index<0||!mboCutoffFilter(dataset.manifest)(sequence))throw new Error('Select an observed source boundary in the dataset');
 const observed=dataset.events.slice(0,index+1);
 const [book]=await reconstructMbo(cli,encodeMboEvents(observed),[observed.at(-1)]);
 return projectMboObservations(dataset,book,depthLevels);
}
