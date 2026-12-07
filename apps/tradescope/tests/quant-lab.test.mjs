import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import {createQuantLabApi} from '../lib/quant-lab.mjs';

test('quant research resolves sourced anchors, filters historical captures, and isolates manual studies from providers',async t=>{
 const calls=[];
 const api=createQuantLabApi({
  now:()=>new Date('2026-11-30T15:00:00Z'),
  series:async(symbols,range,options)=>{
   calls.push({symbols,range,options});
   return {requestedFrom:'2020-01-01',source:'fixture',adjustment:options.adjustment==='all'?'ALL_CORPORATE_ACTIONS':'SPLIT_ONLY_NOT_DIVIDENDS',
    values:{KRE:{bars:[{date:'2023-03-10',close:40,raw:'private'}]}}};
  },
  detail:async(id,options)=>{
   calls.push({id,options});
   return {id,source:'USGS',firstObservedAt:'2023-03-10T16:10:00.000Z',revisions:[
    {version:1,capturedAt:'2023-03-10T16:10:00.000Z',event:{title:'Fixture observation',eventTime:'2023-03-10T16:05:00.000Z'}}
   ]};
  },
  evaluate:async input=>input
 });
 const server=createServer(async(req,res)=>{await api(req,res,new URL(req.url,'http://localhost'));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port+'/api/quant-lab/';
 const run=body=>fetch(base+'run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const catalog=await (await fetch(base+'catalog')).json();
 assert.equal(catalog.modes.length,9);
 assert.equal(catalog.cases.find(row=>row.id==='svb-fed').anchor,'2023-03-12T22:15:00Z');
 const replay=await (await run({mode:'event-study',caseId:'svb-fed'})).json();
 assert.deepEqual(replay.symbols,['KRE','SPY']);
 assert(!replay.matches.some(row=>row.episode==='svb'));
 assert.deepEqual(replay.history.prices.KRE,[['2023-03-10',40]]);
 assert(replay.overlapping.some(row=>row.id==='svb-fdic'));
 assert.equal((await run({mode:'event-study',caseId:'svb-fed',actual:2,expectation:1,
  consensusSource:'fixture',expectedAt:'2023-03-13T00:00:00Z'})).status,400);
 const dated=await (await run({mode:'event-study',eventId:'USGS:example',cutoff:'2023-03-11T00:00:00Z',symbol:'KRE',benchmark:'SPY'})).json();
 assert.equal(dated.event.anchor,'2023-03-10T16:10:00.000Z');
 assert.deepEqual(calls.find(row=>row.id).options,{asOf:'2023-03-11T00:00:00Z'});
 const before=calls.length;
 assert.equal((await run({mode:'stress',weights:{SPY:1},shocks:{SPY:-.2},horizon:1,lossLimit:.1})).status,200);
 assert.equal((await run({mode:'options',right:'call',style:'american',spot:100,strike:100,days:365,
  rate:.05,dividend:0,volatility:.2})).status,200);
 assert.equal(calls.length,before);
 assert.equal((await run({mode:'stress',weights:{SPY:1},shocks:{QQQ:-.2},horizon:1,lossLimit:.1})).status,400);
 const configured={mode:'strategy',symbol:'KRE',costBps:5,momentumSessions:42,reversionZ:1.5};
 assert.equal((await run({...configured,momentumSessions:1.5})).status,400);
 const strategy=await (await run(configured)).json();
 assert.equal(strategy.momentumSessions,42);
 assert.equal(strategy.reversionZ,1.5);
 assert.equal((await run({...configured,includeRobustness:true,bootstrapBlockSessions:21})).status,400);
 assert.equal((await run({...configured,bootstrapSeed:7})).status,400);
 const robust=await (await run({...configured,includeRobustness:true,bootstrapBlockSessions:7,bootstrapSeed:18})).json();
 assert.equal(robust.bootstrapBlockSessions,7);
 assert.equal(robust.bootstrapSeed,18);
 const factorCsv=',Mkt-RF,SMB,HML,RMW,CMA,RF\n20260105,0,0,0,0,0,0';
 await run({mode:'factors',asOf:'2026-11-27',weights:{SPY:1},factorCsv});
 assert.equal(calls.at(-1).options.adjustment,'all');
});
