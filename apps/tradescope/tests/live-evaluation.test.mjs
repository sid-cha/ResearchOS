import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createLiveEvaluation} from '../lib/live-evaluation.mjs';
import {createWorkspaceApi} from '../lib/workspace-api.mjs';
import {normalizeAlpacaEvent} from '../lib/market-events.mjs';
const base=Date.parse('2026-11-13T14:30:00Z');
function setup(){
 let clock=base;
 const stream=new EventEmitter();
 stream.getHealth=()=>({status:'streaming',symbols:['AAPL']});
 const evaluation=createLiveEvaluation({stream,now:()=>clock});
 function bar(i,override={}){
  clock=base+(i+1)*60000;
  const receivedAt=new Date(clock).toISOString();
  const event=normalizeAlpacaEvent({T:'b',S:'AAPL',t:new Date(base+i*60000).toISOString(),o:100+i,h:101+i,l:99+i,c:100+i,v:100},{symbols:['AAPL'],receivedAt});
  stream.emit('observation',{...event,...override});
 }
 return {stream,evaluation,bar,advance:ms=>clock+=ms};
}
test('live evaluations warm up, use completed contiguous bars, and never publish a prediction',()=>{
 const {bar,evaluation}=setup();
 for(let i=0;i<19;i++)bar(i);
 assert.equal(evaluation.snapshot().rows[0].status,'WARMING_UP');
 bar(19);const row=evaluation.snapshot().rows[0];
 assert.equal(row.status,'READY');assert.equal(row.sma20,109.5);assert.equal(row.relativeVolume,null);
 bar(20);assert.equal(evaluation.snapshot().rows[0].relativeVolume,1);
 assert.equal(evaluation.snapshot().rows[0].prediction,null);
 evaluation.close();
});
test('gaps, duplicate bars, stale values and transport interruptions cannot masquerade as ready',()=>{
 const {bar,evaluation,stream,advance}=setup();
 bar(0);bar(0);assert.equal(evaluation.snapshot().rows[0].completedBars,1);
 bar(2);assert.equal(evaluation.snapshot().rows[0].completedBars,1);
 advance(181000);assert.equal(evaluation.snapshot().rows[0].status,'STALE');
 assert.equal(evaluation.snapshot().rows[0].close,null);
 stream.emit('health',{status:'reconnecting'});
 stream.emit('health',{status:'streaming'});
 assert.equal(evaluation.snapshot().rows[0].completedBars,0);
 bar(4,{mode:'HISTORICAL'});assert.equal(evaluation.snapshot().rows[0].completedBars,0);
 evaluation.close();assert.equal(stream.listenerCount('observation'),0);
});
test('versioned API rejects writes, undocumented paths and query inputs',async()=>{
 const {evaluation,stream}=setup();
 const handle=createWorkspaceApi({evaluation,stream,providers:{catalog:()=>({sources:[]})}});
 async function get(path,method='GET'){
  let status,body;
  assert(await handle({method},{writeHead:s=>status=s,end:s=>body=JSON.parse(s)},new URL(path,'http://localhost')));
  return {status,body};
 }
 assert.equal((await get('/api/v1/market/evaluations')).body.schemaVersion,1);
 assert.equal((await get('/api/v1/market/evaluations','POST')).status,405);
 assert.equal((await get('/api/v1/market/feed?x=1')).status,400);
 assert.equal((await get('/api/v1/other')).status,404);
 evaluation.close();
});
test('recent provider corrections replace known bars without creating continuity',()=>{
 const {bar,evaluation,stream}=setup();bar(0);bar(1);
 const revision=normalizeAlpacaEvent({T:'b',S:'AAPL',t:new Date(base+60000).toISOString(),o:101,h:105,l:100,c:104,v:200},{symbols:['AAPL'],receivedAt:new Date(base+120000).toISOString()});
 stream.emit('bar-revision',revision);stream.emit('bar-revision',revision);
 assert.equal(evaluation.snapshot().rows[0].close,104);
 assert.equal(evaluation.snapshot().rows[0].completedBars,2);
 assert.equal(evaluation.snapshot().correctionsApplied,1);
 stream.emit('bar-revision',{...revision,exchangeEventTime:new Date(base-60000).toISOString()});
 assert.equal(evaluation.snapshot().correctionsApplied,1);
 evaluation.close();
});
