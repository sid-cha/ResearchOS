import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {comparePrivateVenueQuotes} from '../lib/private-venue-comparison.mjs';

const seal=body=>({...body,evidenceSha256:createHash('sha256').update(JSON.stringify(body)).digest('hex')});

test('venue comparison pairs only already received IEX quotes and abstains on insufficient size',()=>{
 const ms=Date.parse('2026-12-08T14:30:00.000Z');
 const row={eventTimeNs:String(BigInt(ms)*1000000n),sourceCutoff:'9',sequence:7,
  bids:[{priceTicks:1000000,quantity:100}],asks:[{priceTicks:1000200,quantity:150}]};
 const nasdaq=seal({schemaVersion:1,kind:'private-itch-liquidity-samples',
  instrument:{venue:'XNAS',currency:'USD',tickSize:'0.0001',symbol:'AAPL',id:'XNAS:AAPL'},rows:[row]});
 const quote={bidPrice:100,askPrice:100.01,bidSize:1,askSize:2,bidExchange:'V',askExchange:'V'};
 const body={schemaVersion:1,kind:'private-alpaca-observations',provider:'alpaca',feed:'iex',
  observations:[{event:{symbol:'AAPL',quote,exchangeEventTime:'2026-12-08T14:29:59.990Z',receivedAt:'2026-12-08T14:29:59.999Z',ingestedAt:'2026-12-08T14:29:59.999Z'}},
   {event:{symbol:'AAPL',quote:{...quote,askPrice:101},exchangeEventTime:'2026-12-08T14:29:59.999Z',receivedAt:'2026-12-08T14:30:00.001Z',ingestedAt:'2026-12-08T14:30:00.001Z'}}]};
 const config={quantity:125,maxAgeNs:'20000000',iexSharesPerSizeUnit:100,feeBps:1};
 const report=comparePrivateVenueQuotes(nasdaq,seal(body),config);
 assert.equal(report.paired,1);
 assert.equal(report.rows[0].iexAgeNs,'10000000');
 assert.equal(report.rows[0].iex.sell.costBps,null);
 assert(report.rows[0].iex.buy.costBps<report.rows[0].nasdaq.buy.costBps);
 assert.equal(comparePrivateVenueQuotes(nasdaq,seal(body),{...config,maxAgeNs:'9000000'}).paired,0);
 assert.throws(()=>comparePrivateVenueQuotes(nasdaq,seal({...body,feed:'sip'}),config),/XNAS and IEX/);
});
