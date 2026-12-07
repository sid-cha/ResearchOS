import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {potashDossier} from '../lib/potash-case.mjs';
import {createQuantRunStore} from '../lib/quant-runs.mjs';
import {createQuantLabApi} from '../lib/quant-lab.mjs';
import {createMacroReleases,parseBlsCpi} from '../lib/macro-releases.mjs';
import {normalizeFuturesStatistics,normalizeOptionChain} from '../lib/research-data.mjs';

const workspace=async t=>{
 const dir=await mkdtemp(join(tmpdir(),'tradescope-research-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));return dir;
};

test('potash dossier gates USGS, World Bank and EDGAR evidence by their release clocks',()=>{
 assert.equal(potashDossier('2023-02-01T04:59:59.999Z').production,null);
 const february=potashDossier('2023-02-01T05:00:00Z');
 assert.equal(february.production.release,'2023-01-31');
 assert.equal(february.production.availableFrom,'2023-02-01T05:00:00Z');
 assert.deepEqual(february.production.estimates,[{period:'2021',value:7630},{period:'2022',value:3000}]);
 assert.equal(february.issuer,null);
 assert.equal(february.benchmark,null);
 const march=potashDossier('2023-03-07T18:03:41Z');
 assert.equal(march.timeline.length,2);assert.equal(march.issuer.observed[1].value,713);
 assert.equal(march.benchmark,null);
 assert.equal(potashDossier('2021-12-02T23:59:59Z').timeline.length,0);
 assert.equal(potashDossier().benchmark.observed[1].value,863.4);
 assert.throws(()=>potashDossier('2022-02-30T09:00:00Z'),{status:400});
});
test('run persistence survives restart and preserves immutable strategy and stress results',async t=>{
 const file=join(await workspace(t),'studies.json');
 const store=createQuantRunStore(file);
 const report={study:'strategy',status:'available',methodVersion:'v1',inputs:{costBps:5},
  net:{totalReturn:.02},inputSha256:'a'.repeat(64)};
 const [a,b]=await Promise.all([store.append('Benchmark',report),store.append('Shock',{...report,study:'stress',portfolioReturn:-.1})]);
 const restarted=createQuantRunStore(file);
 assert.equal((await restarted.list('strategy'))[0].id,a.id);
 assert.equal((await restarted.get(b.id)).report.portfolioReturn,-.1);
 await assert.rejects(restarted.get('../../file'),{status:404});
});
test('saved-study transfer preserves IDs and rejects conflicting or damaged snapshots atomically',async t=>{
 const dir=await workspace(t);
 const source=createQuantRunStore(join(dir,'source.json'));
 const target=createQuantRunStore(join(dir,'target.json'));
 const strategy={study:'strategy',status:'available',methodVersion:'v1',inputs:{costBps:5},
  net:{totalReturn:.02},inputSha256:'a'.repeat(64)};
 const a=await source.append('Benchmark',strategy);
 const b=await source.append('Shock',{...strategy,study:'stress',portfolioReturn:-.1});
 const snapshot=await source.exportSnapshot();
 await assert.rejects(target.importSnapshot({...snapshot,snapshotSha256:'0'.repeat(64)}),/checksum mismatch/);
 const results=await Promise.all([target.importSnapshot(snapshot),target.importSnapshot(snapshot)]);
 assert.deepEqual(results,[{imported:2,alreadyPresent:0},{imported:0,alreadyPresent:2}]);
 assert.deepEqual(await target.get(a.id),await source.get(a.id));
 assert.equal((await target.get(b.id)).report.inputSha256,strategy.inputSha256);
 assert.deepEqual(await target.list('strategy'),await source.list('strategy'));
 const other=createQuantRunStore(join(dir,'other.json'));
 const c=await other.append('New study',strategy);
 const {snapshotSha256,...altered}=structuredClone(snapshot);
 altered.runs.push(await other.get(c.id));
 altered.runs[0].name='Different record';
 await assert.rejects(target.importSnapshot({...altered,
  snapshotSha256:createHash('sha256').update(JSON.stringify(altered)).digest('hex')}),{status:409});
 await assert.rejects(target.get(c.id),{status:404});
 assert.deepEqual(await target.exportSnapshot(),snapshot);
});
test('quant requests send adjusted prices and FX and save only confirmed results',async t=>{
 const store=createQuantRunStore(join(await workspace(t),'runs.json'));
 const api=createQuantLabApi({now:()=>new Date('2026-11-30T15:00:00Z'),savedRuns:store,
  series:async(symbols,range,options)=>{
   assert.equal(options.adjustment,'all');
   return {values:{IPI:{bars:[]}},adjustment:'ALL_CORPORATE_ACTIONS'};
  },
  fx:async currency=>({source:'test',rates:[],currency}),
  evaluate:async request=>{
   assert.equal(request.fx.currency,'EUR');
   return {study:'stress',status:'available',portfolioReturn:.07,methodVersion:'stress-v1',inputs:{},inputSha256:'fixture'};
  }});
 const server=http.createServer((req,res)=>void api(req,res,new URL(req.url,'http://localhost')));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api/quant-lab/';
 const body=JSON.stringify({mode:'stress',caseId:'potash-ofac',weights:{IPI:1},horizon:1,lossLimit:.1,saveLabel:'Test',
  returnBasis:'total',baseCurrency:'EUR'});
 const send=headers=>fetch(url+'run',{method:'POST',headers:{'Content-Type':'application/json',...headers},body});
 assert.equal((await send({})).status,403);
 const saved=await send({'X-TradeScope-Research':'save-study'});
 assert.equal(saved.status,200);
 assert((await saved.json()).savedRun.id);
 assert.equal((await (await fetch(url+'saved?mode=stress')).json()).runs.length,1);
});

test('BLS release and recorded pre-release consensus are matched on the precise release clock',async t=>{
 const html='<pre>Embargo until 8:30 a.m. (ET) Wednesday, November 13, 2024. The Consumer Price Index for All Urban Consumers (CPI-U) increased 0.2 percent on a seasonally adjusted basis in October.</pre>';
 assert.deepEqual(parseBlsCpi(html,'2024-11-13'),{actual:.2,anchor:'2024-11-13T13:30:00Z'});
 let now=new Date('2024-11-12T14:00:00Z');
 const service=createMacroReleases({now:()=>now,filename:join(await workspace(t),'consensus.jsonl'),
  env:{TE_API_KEY:'synthetic',TE_CONSENSUS_CAPTURE_ENABLED:'true'},fetchImpl:async url=>{
   if(url.hostname==='api.tradingeconomics.com')return Response.json([{Event:'Inflation Rate MoM',Country:'United States',Date:'2024-11-13T13:30:00',Forecast:'0.1%',Actual:''}]);
   return new Response(html);
  }});
 await service.capture();now=new Date('2024-11-13T14:00:00Z');
 const release=await service.get('2024-11-13');
 assert.equal(release.surprise.expectation,.1);assert.equal(release.surprise.expectedAt,'2024-11-12T14:00:00.000Z');
});
test('derivatives normalization emits quote-supported skew and separates futures settlement and interest',()=>{
 const at='2026-11-30T15:00:00Z';
 const chain=normalizeOptionChain({snapshots:{
  SPY261231C00620000:{latestQuote:{bp:1,ap:2,t:at},impliedVolatility:.16,greeks:{delta:.24}},
  SPY261231P00580000:{latestQuote:{bp:3,ap:4,t:at},impliedVolatility:.22,greeks:{delta:-.26}}
 }},'SPY','2026-12-31');
 assert.equal(chain.rows.length,2);assert(Math.abs(chain.skew.putMinusCallVolPoints-6)<1e-10);
 const stats=normalizeFuturesStatistics([{ts_recv:at,ts_ref:at,stat_type:3,price:'6100.25'},
  {ts_recv:at,ts_ref:at,stat_type:9,quantity:'123456'}].map(JSON.stringify).join('\n'),'2026-11-29','2026-11-30');
 assert.equal(stats[0].settlement,6100.25);assert.equal(stats[0].openInterest,123456);
});
