import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createLiveSignalStore} from '../lib/live-signal-store.mjs';
import {createLiveEvaluation} from '../lib/live-evaluation.mjs';
import {normalizeAlpacaEvent} from '../lib/market-events.mjs';
import {makeSources} from '../lib/sources.mjs';
import {createCommodityFundamentals} from '../lib/commodity-fundamentals.mjs';
import {createProviderControl} from '../lib/provider-control.mjs';
import {predictiveValidationSummary} from '../lib/predictive-validation-summary.mjs';
const base=Date.parse('2026-11-13T14:30:00Z');
const raw=i=>({t:new Date(base+i*60000).toISOString(),o:100+i,h:101+i,l:99+i,c:100+i,v:100});
function setup(backfill,signalStore){
 let clock=base;
 const stream=new EventEmitter();stream.getHealth=()=>({status:'streaming',symbols:['AAPL']});
 const evaluation=createLiveEvaluation({stream,now:()=>clock,backfill,signalStore});
 function bar(i){clock=base+(i+1)*60000;stream.emit('observation',normalizeAlpacaEvent({T:'b',S:'AAPL',...raw(i)},{symbols:['AAPL'],receivedAt:new Date(clock).toISOString()}));}
 return {stream,evaluation,bar};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('recovery rebuilds only contiguous suffix and never overwrites current observation; alert appears on next live bar',async()=>{
 const prior=Array.from({length:21},(_,i)=>raw(i));prior.splice(0,1);
 const {evaluation,bar}=setup(async()=>({symbol:'AAPL',feed:'iex',adjustment:'raw',bars:[...prior,{...raw(21),c:999}]}));
 bar(21);assert.equal(evaluation.snapshot().rows[0].status,'RECOVERING');
 await flush();const row=evaluation.snapshot().rows[0];assert.equal(row.completedBars,21);assert.equal(row.close,121);
 assert.equal(row.recoveryStatus,'RECOVERED_CONTIGUOUS_SUFFIX');assert.equal(evaluation.alerts().records.length,0);
 bar(22);assert.ok(evaluation.alerts().records.some(r=>r.type==='SIGNAL_CHANGE'));
 evaluation.close();
});
test('stale recovery responses after disconnect cannot restore state',async()=>{
 let finish;
 const {evaluation,bar,stream}=setup(()=>new Promise(r=>finish=r));
 bar(10);await flush();stream.emit('health',{status:'reconnecting'});stream.emit('health',{status:'streaming'});
 finish({symbol:'AAPL',feed:'iex',adjustment:'raw',bars:Array.from({length:10},(_,i)=>raw(i))});
 await flush();assert.equal(evaluation.snapshot().rows[0].completedBars,0);evaluation.close();
});
test('bounded persistence survives restart and keeps recent record order',t=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'trade-signal-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const filename=path.join(dir,'history.json'),store=createLiveSignalStore({filename,maxRecords:2});
 for(let i=0;i<3;i++)store.append({type:'SIGNAL_CHANGE',symbol:'AAPL',observedAt:new Date(base+i*60000).toISOString(),signals:['RSI_HIGH']});
 const restarted=createLiveSignalStore({filename,maxRecords:2}).snapshot();
 assert.equal(restarted.status,'READY');assert.equal(restarted.records.length,2);assert.equal(restarted.records[0].observedAt,new Date(base+120000).toISOString());
});
test('recovery source uses exact raw IEX bounded request and rejects truncation',async()=>{
 let url;
 const sources=makeSources({env:{APCA_API_KEY_ID:'test',APCA_API_SECRET_KEY:'test'},fetchImpl:async u=>{url=new URL(u);return new Response(JSON.stringify({bars:[],next_page_token:'more'}))}});
 await assert.rejects(sources.recoveryBars('AAPL',{start:new Date(base).toISOString(),end:new Date(base+60000).toISOString()}),{status:502});
 assert.equal(url.searchParams.get('adjustment'),'raw');assert.equal(url.searchParams.get('timeframe'),'1Min');assert.equal(url.searchParams.get('feed'),'iex');
});
test('GDELT service accepts valid response clock and flags media as unverified',async t=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'gdelt-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const service=createCommodityFundamentals({usgsFile:path.join(dir,'usgs.json'),clock:()=>new Date(base),fetchImpl:async()=>new Response(JSON.stringify({articles:[{title:'Potash mine outage',seendate:'20261112120000',url:'https://example.test/a',domain:'example.test'}]}),{headers:{'content-type':'application/json'}})});
 const result=await service.gdelt({commodity:'potash'});
 assert.equal(result.results.length,1);assert.equal(result.results[0].confirmedDisruption,false);
});
test('provider probes distinguish auth and schema failures without exposing upstream text',async()=>{
 const providers=createProviderControl({env:{APCA_API_KEY_ID:'x',APCA_API_SECRET_KEY:'y'},probes:{alpaca:async()=>{throw Object.assign(Error('PRIVATE_FIXTURE_UPSTREAM_VALUE'),{status:502,upstreamStatus:401})},gdelt:async()=>{throw Object.assign(Error('PRIVATE_FIXTURE_UPSTREAM_VALUE'),{status:502,diagnostic:'SCHEMA_MISMATCH'})}}});
 const a=await providers.probe('alpaca'),g=await providers.probe('gdelt');
 assert.equal(a.failureCategory,'AUTHORIZATION_REJECTED');assert.equal(g.failureCategory,'SCHEMA_MISMATCH');assert.ok(!JSON.stringify(providers.catalog()).includes('PRIVATE_FIXTURE_UPSTREAM_VALUE'));
});
test('chronological comparison stays exploratory even if Brier score improves',()=>{
 const report={walkForward:{method:'expanding-window-v2',horizons:[{horizon:1,scoredN:40,eligibleN:50,brier:{pattern:.2,unconditional:.4},folds:[{trainThrough:'2026-01-01',testFrom:'2026-01-02',testThrough:'2026-01-03'}]}]}};
 const result=predictiveValidationSummary(report,{partialHistory:true},{source:'ALPACA_IEX',feed:'iex',interval:'1Min',quality:{totalCompletedBars:100}});
 assert.equal(result.status,'NOT_PRODUCTION_QUALIFIED');assert.equal(result.horizons[0].relativeBrierSkill,.5);assert.equal(result.horizons[4].status,'INSUFFICIENT_OR_UNVERIFIED');
});
test('holdings values use a common dated source and withhold partial allocation',async()=>{
 const {createPortfolioHoldings}=await import('../lib/portfolio-holdings.mjs');
 const holdings=[{symbol:'AAPL',shares:10,costPerShare:100},{symbol:'MSFT',shares:5,costPerShare:200}];
 let same=true;
 const value=createPortfolioHoldings({series:async()=>({source:'ALPACA_IEX',values:{AAPL:{last:{date:'2026-11-12',close:120}},MSFT:{last:{date:same?'2026-11-12':'2026-11-11',close:240}}}})});
 const report=await value(holdings);assert.equal(report.marketValue,2400);assert.equal(report.unrealizedPL,400);assert.equal(report.rows[0].allocation,.5);
 same=false;assert.equal((await value(holdings)).marketValue,null);assert.equal((await value(holdings)).rows[0].allocation,null);
 await assert.rejects(value([holdings[0],holdings[0]]),{status:400});
});
