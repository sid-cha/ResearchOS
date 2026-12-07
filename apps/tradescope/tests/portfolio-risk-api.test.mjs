import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {createMarketHub} from '../lib/market-hub.mjs';
import {createPortfolioRiskApi} from '../lib/portfolio-risk-api.mjs';

test('portfolio risk requests anchor history to the cutoff and pass only required closes to the model',async t=>{
 const now=()=>new Date('2026-11-30T16:00:00Z');
 const market=createMarketHub({now,env:{APCA_API_KEY_ID:'fixture',APCA_API_SECRET_KEY:'fixture'},fetchImpl:async url=>{
  const params=new URL(url).searchParams;
  assert.equal(params.get('end'),'2026-11-26T00:00:00Z');
  assert.equal(params.get('symbols'),'SPY,TLT');
  const bar={o:100,h:101,l:99,c:100,v:1000};
  return Response.json({bars:{
   SPY:[{...bar,t:'2026-11-25T05:00:00Z'},{...bar,t:'2026-11-26T05:00:00Z'}],
   TLT:[{...bar,t:'2026-11-25T05:00:00Z'}]
  }});
 }});
 let calls=0;
 const api=createPortfolioRiskApi({now,series:market.series,evaluate:async request=>{
  calls++;
  assert.deepEqual(request.weights,{SPY:0.6,TLT:0.4});
  assert.equal(request.asOf,'2026-11-25');
  assert.deepEqual(request.history.values.SPY.bars,[{date:'2026-11-25',close:100}]);
  assert.equal(request.history.adjustment,'SPLIT_ONLY_NOT_DIVIDENDS');
  if(calls===2){
   assert.equal(request.benchmarkSymbol,'SPY');
   assert.equal(request.rollingWindow,20);
  }
  return {status:'insufficient-common-sessions'};
 }});
 const server=http.createServer((req,res)=>void api(req,res,new URL(req.url,'http://localhost')));
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(()=>new Promise(ok=>server.close(ok)));
 const url='http://127.0.0.1:'+server.address().port+'/api/market-hub/portfolio-risk';
 const valid={weights:{SPY:0.6,TLT:0.4},asOf:'2026-11-25',horizon:5,confidence:0.95};
 const send=body=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await send({...valid,asOf:'2026-11-30'})).status,400);
 assert.equal((await send({...valid,weights:{SPY:0.3}})).status,400);
 assert.equal((await send({...valid,benchmarkSymbol:'QQQ',rollingWindow:20})).status,400);
 assert.equal((await send({...valid,rollingWindow:20})).status,400);
 assert.equal((await fetch(url)).status,405);
 assert.equal((await send({...valid,unused:'X'.repeat(4100)})).status,413);
 const result=await send(valid);
 assert.equal(result.status,200);
 assert.equal((await result.json()).status,'insufficient-common-sessions');
 assert.equal(calls,1);
 assert.equal((await send({...valid,benchmarkSymbol:'SPY',rollingWindow:20})).status,200);
 assert.equal(calls,2);
});
