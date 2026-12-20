import test from 'node:test';
import assert from 'node:assert/strict';
import {checkAlpacaEntitlements} from '../lib/alpaca-entitlement.mjs';
test('entitlement probes fail closed without secrets and test IEX and SIP separately',async()=>{
 const absent=await checkAlpacaEntitlements({env:{},fetchImpl:()=>{throw Error('must not call');}});
 assert(absent.probes.every(x=>x.status==='NOT_CONFIGURED'));
 const r=await checkAlpacaEntitlements({env:{APCA_API_KEY_ID:'test-key',APCA_API_SECRET_KEY:'test-secret'},now:()=>Date.parse('2026-12-19T20:00:00Z'),fetchImpl:async(url,opts)=>{
  assert.equal(url.origin,'https://data.alpaca.markets');assert.equal(opts.redirect,'error');
  assert.equal(opts.headers['APCA-API-SECRET-KEY'],'test-secret');
  if(url.searchParams.get('feed')==='sip')return new Response('forbidden',{status:403});
  const kind=url.pathname.split('/').at(-2);
  return Response.json({[kind]:{SPY:{t:'2026-12-18T20:00:00Z'}}});
 }});
 assert(r.probes.filter(x=>x.feed==='iex').every(x=>x.status==='OBSERVATION_RECEIVED'&&x.ageSeconds===86400));
 assert(r.probes.filter(x=>x.feed==='sip').every(x=>x.status==='ACCESS_FORBIDDEN'));
 assert(!JSON.stringify(r).includes('test-secret'));assert(!r.streamingVerified);assert(!r.redistributionVerified);
});
