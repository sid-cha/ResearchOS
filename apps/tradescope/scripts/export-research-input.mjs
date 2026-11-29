import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {makeSources} from '../lib/sources.mjs';
import {createMarketCapture} from '../lib/market-capture.mjs';
import {PREDICTIVE_INTERVALS} from '../lib/predictive-baseline.mjs';

async function exportBars(symbol,interval,days,feed,output){
 if(!Object.hasOwn(PREDICTIVE_INTERVALS,interval)){
  throw new Error('Use 1Min or 5Min bars for the research archive');
 }
 const source=await makeSources().intradayBars(symbol,{interval,days:Number(days),feed,adjustment:'raw'});
 if(source.partialHistory)throw new Error('Provider history was truncated. Request fewer days or a longer interval.');
 const cutoff=Math.min(Date.parse(source.end),Date.parse(source.fetchedAt));
 const bars=source.bars
  .map(({t,o,h,l,c,v})=>{
   if(!Number.isFinite(Date.parse(t)))throw new Error('Provider returned an invalid bar timestamp');
   return {time:new Date(t).toISOString(),open:o,high:h,low:l,close:c,volume:v};
  })
  .filter(bar=>Date.parse(bar.time)+PREDICTIVE_INTERVALS[interval]<=cutoff);
 if(bars.length===0)throw new Error('No completed intraday bars were returned');
 await writeFile(output,JSON.stringify({
  schemaVersion:1,symbol,interval,source:source.source,feed:source.feed,adjustment:'raw',capturedAt:source.fetchedAt,bars
 })+'\n',{flag:'wx',mode:0o600});
}

async function exportCapture(dir,id,symbol,kind,output){
 if(!['quotes','trades'].includes(kind)||!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)){
  throw new Error('Choose a capture symbol and quotes or trades');
 }
 const capture=createMarketCapture({
  stream:{on(){},start(){},getHealth(){return {configured:false};}},
  dir:resolve(dir),enabled:true,rightsAcknowledged:true,maxRows:100000,maxBytes:50000000
 });
 const session=await capture.readSession(id);
 const records=new Map();
 for(const {entry,hash} of session.observations){
  const item=entry.observation;
  if(item.symbol!==symbol||item.eventType!==kind.slice(0,-1)||!item.exchangeEventTime)continue;
  const availability=Math.max(...[item.ingestedAt,item.receivedAt,entry.at].map(Date.parse));
  if(!Number.isFinite(availability)||availability<Date.parse(item.exchangeEventTime))continue;
  // Captures carry sub-millisecond exchange times. Round availability forward so it cannot precede the event.
  const eventAt=item.exchangeEventTime;
  const knownAt=new Date(availability+1).toISOString();
  if(kind==='quotes'){
   const {bidPrice,askPrice,bidSize,askSize}=item.quote;
   if(bidPrice<=askPrice)records.set(hash,{eventAt,knownAt,bidPrice,askPrice,bidSize,askSize});
  }else{
   const {price,size}=item.trade;
   const tradeId=item.sourceEventId?[item.exchange,eventAt,item.sourceEventId].join(':'):hash;
   if(size>0&&!records.has(tradeId))records.set(tradeId,{eventAt,knownAt,id:tradeId,price,size});
  }
 }
 if(records.size===0)throw new Error('No usable observations of this kind for the chosen symbol');
 await writeFile(output,JSON.stringify({
  schemaVersion:1,kind,symbol,source:'ALPACA_IEX_CAPTURE',feed:'iex',
  captureId:id,captureHash:session.terminalHash,captureStatus:session.status,records:[...records.values()]
 })+'\n',{flag:'wx',mode:0o600});
}

async function exportActions(symbol,start,end,output){
 const data=await makeSources().corporateActions(symbol,{start,end});
 await writeFile(output,JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});
}

try{
 const [command,...args]=process.argv.slice(2);
 if(!((command==='actions'&&args.length===4)||(['bars','capture'].includes(command)&&args.length===5))){
  throw new Error('Usage: export-research-input.mjs bars SYMBOL INTERVAL DAYS FEED OUTPUT | capture DIR ID SYMBOL KIND OUTPUT | actions SYMBOL PROCESS_START PROCESS_END OUTPUT');
 }
 if(command==='bars')await exportBars(...args);
 else if(command==='capture')await exportCapture(...args);
 else await exportActions(...args);
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
