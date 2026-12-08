import {createHash} from 'node:crypto';
import {marketEventTimeNs,validEventTimestamp} from './market-events.mjs';

const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function verified(input,kind){
 const {evidenceSha256,...body}=input??{};
 if(body.schemaVersion!==1||body.kind!==kind||evidenceSha256!==sha(body))throw new Error('Invalid '+kind+' evidence');
 return evidenceSha256;
}
const positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>0;

export function comparePrivateVenueQuotes(nasdaq,alpaca,config){
 const nasdaqSha256=verified(nasdaq,'private-itch-liquidity-samples');
 const iexSha256=verified(alpaca,'private-alpaca-observations');
 const {quantity,maxAgeNs,iexSharesPerSizeUnit,feeBps=0}=config??{};
 if(nasdaq.instrument?.venue!=='XNAS'||nasdaq.instrument.currency!=='USD'||nasdaq.instrument.tickSize!=='0.0001'||
    alpaca.provider!=='alpaca'||alpaca.feed!=='iex'||!Array.isArray(nasdaq.rows)||!Array.isArray(alpaca.observations)||
    !Number.isInteger(quantity)||quantity<1||quantity>1000000||
    typeof maxAgeNs!=='string'||!/^[1-9][0-9]{0,9}$/.test(maxAgeNs)||
    ![1,100].includes(iexSharesPerSizeUnit)||!Number.isFinite(feeBps)||feeBps<0||feeBps>1000){
  throw new Error('Choose verified XNAS and IEX inputs, quantity, maximum quote age, IEX size unit and fee');
 }
 const maxAge=BigInt(maxAgeNs);
 const quotes=alpaca.observations.flatMap(({event})=>{
  const quote=event?.quote;
  if(event?.symbol!==nasdaq.instrument.symbol||!quote||
     !validEventTimestamp(event.exchangeEventTime)||!validEventTimestamp(event.receivedAt)||!validEventTimestamp(event.ingestedAt)||
     quote.bidExchange!=='V'||quote.askExchange!=='V'||!positive(quote.bidPrice)||!positive(quote.askPrice)||
     quote.bidPrice>quote.askPrice)return [];
  const eventTime=marketEventTimeNs(event.exchangeEventTime),received=marketEventTimeNs(event.receivedAt);
  const ingested=marketEventTimeNs(event.ingestedAt);
  const available=[eventTime,received,ingested].reduce((a,b)=>a>b?a:b);
  return [{quote,eventTime,available}];
 }).sort((a,b)=>a.eventTime<b.eventTime?-1:a.eventTime>b.eventTime?1:a.available<b.available?-1:a.available>b.available?1:0);
 function costs(bid,ask,bidSize,askSize){
  const mid=(bid+ask)/2;
  return {spreadBps:(ask-bid)/mid*10000,
   buy:{sufficientDepth:positive(askSize)&&askSize>=quantity,
    costBps:positive(askSize)&&askSize>=quantity?(ask-mid)/mid*10000+feeBps:null},
   sell:{sufficientDepth:positive(bidSize)&&bidSize>=quantity,
    costBps:positive(bidSize)&&bidSize>=quantity?(mid-bid)/mid*10000+feeBps:null}};
 }
 const rows=nasdaq.rows.map(row=>{
  const time=BigInt(row.eventTimeNs);
  const pair=quotes.findLast(quote=>quote.available<=time&&time-quote.eventTime<=maxAge);
  const bid=row.bids?.[0],ask=row.asks?.[0];
  if(!pair||!positive(bid?.priceTicks)||!positive(ask?.priceTicks)||bid.priceTicks>ask.priceTicks){
   return {sourceCutoff:row.sourceCutoff,sequence:row.sequence,status:pair?'nasdaq-quote-unavailable':'iex-quote-unavailable'};
  }
  const quote=pair.quote;
  return {sourceCutoff:row.sourceCutoff,sequence:row.sequence,status:'paired',
   iexAgeNs:String(time-pair.eventTime),nasdaq:costs(bid.priceTicks/10000,ask.priceTicks/10000,bid.quantity,ask.quantity),
   iex:costs(quote.bidPrice,quote.askPrice,(quote.bidSize??0)*iexSharesPerSizeUnit,(quote.askSize??0)*iexSharesPerSizeUnit)};
 });
 const report={schemaVersion:1,kind:'private-venue-quote-comparison',nasdaqSha256,iexSha256,
  instrument:nasdaq.instrument.id,assumptions:{quantity,maxAgeNs,iexSharesPerSizeUnit,feeBps},
  pairingScope:'retrospective-recorded-event-and-receive-clocks',paired:rows.filter(row=>row.status==='paired').length,rows};
 return {...report,evidenceSha256:sha(report)};
}
