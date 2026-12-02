import test from 'node:test';
import assert from 'node:assert/strict';
import route from '../api/live.js';

test('Vercel IEX route uses Preview secrets for fixed symbol snapshots',async t=>{
 const keys=['VERCEL_ENV','APCA_API_KEY_ID','APCA_API_SECRET_KEY'];
 const backup=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 t.after(()=>{
  for(const key of keys){
   if(backup[key]===undefined)delete process.env[key];
   else process.env[key]=backup[key];
  }
 });
 const request=new Request('https://preview.example.com/api/live');
 const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url.origin,'https://data.alpaca.markets');
  assert.equal(url.pathname,'/v2/stocks/snapshots');
  assert.equal(url.searchParams.get('feed'),'iex');
  assert.match(url.searchParams.get('symbols'),/\bAAPL\b/);
  assert.equal(options.redirect,'error');
  assert.equal(options.headers['APCA-API-KEY-ID'],'test-key');
  assert.equal(options.headers['APCA-API-SECRET-KEY'],'test-secret');
  return Response.json({AAPL:{latestTrade:{t:'2026-11-12T19:59:59Z',p:255,s:20},prevDailyBar:{c:250}},
   UNLISTED:{latestTrade:{t:'2026-11-12T19:59:59Z',p:50}}});
 });
 process.env.VERCEL_ENV='production';
 assert.equal((await route.fetch(request)).status,503);
 process.env.VERCEL_ENV='preview';
 delete process.env.APCA_API_KEY_ID;
 delete process.env.APCA_API_SECRET_KEY;
 assert.match(await (await route.fetch(request)).text(),/Preview settings/);
 process.env.APCA_API_KEY_ID='test-key';
 process.env.APCA_API_SECRET_KEY='test-secret';
 assert.equal((await route.fetch(new Request(request.url+'?feed=sip'))).status,400);
 assert.equal(fetch.mock.callCount(),0);
 const response=await route.fetch(request);
 assert.equal(response.status,200);
 assert.match(response.headers.get('Cache-Control'),/private, no-store/);
 const body=await response.text();
 assert.doesNotMatch(body,/test-key|test-secret|UNLISTED/);
 const result=JSON.parse(body);
 assert.equal(result.mode,'LATEST_AVAILABLE');
 assert.equal(result.snapshots.AAPL.trade.price,255);
 assert.equal(result.snapshots.AAPL.previousClose,250);
 fetch.mock.mockImplementation(async()=>new Response('raw upstream error contains test-secret',{status:403}));
 const denied=await route.fetch(request);
 assert.equal(denied.status,503);
 assert.doesNotMatch(await denied.text(),/test-secret|raw upstream/);
});
