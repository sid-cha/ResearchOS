import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createPortfolioLedger,portfolioHistory} from '../lib/portfolio-ledger.mjs';
import {localRequest} from '../lib/local-workflow-api.mjs';
import {researchRadar} from '../lib/research-overview.mjs';
import {createCaseStore} from '../lib/cases.mjs';
const fixture=async t=>{const dir=await mkdtemp(join(tmpdir(),'batch4-'));t.after(()=>rm(dir,{recursive:true,force:true}));return dir;};
test('journal survives restart, enforces revision and idempotency, computes FIFO with fees',async t=>{
 const file=join(await fixture(t),'journal.json'),options={filename:file,today:()=> '2026-12-19',validateSymbol:async s=>s==='AAPL'},l=createPortfolioLedger(options);
 const add=(revision,type,other,id=randomUUID())=>l.append({expectedRevision:revision,id,transaction:{date:'2026-12-01',type,...other}});
 const id=randomUUID();await add(0,'DEPOSIT',{amountCents:100000},id);
 assert.equal((await add(0,'DEPOSIT',{amountCents:100000},id)).duplicate,true);
 await assert.rejects(add(0,'DEPOSIT',{amountCents:10000}),{status:409});
 await add(1,'BUY',{symbol:'AAPL',shares:4,priceCents:1000,feeCents:100});
 await add(2,'BUY',{symbol:'AAPL',shares:2,priceCents:2000,feeCents:0});
 await add(3,'SELL',{symbol:'AAPL',shares:5,priceCents:3000,feeCents:50});
 const s=await createPortfolioLedger(options).snapshot();
 assert.equal(s.cashCents,106850);assert.equal(s.realizedPLCents,8850);assert.deepEqual(s.positions,[{symbol:'AAPL',shares:1,costBasisCents:2000}]);
 await assert.rejects(add(4,'SELL',{symbol:'AAPL',shares:2,priceCents:3000,feeCents:0}),{status:409});
 await assert.rejects(add(4,'WITHDRAW',{amountCents:200000}),{status:409});
 const data=JSON.parse(await readFile(file,'utf8'));data.entries[0].transaction.amountCents=1;await writeFile(file,JSON.stringify(data));
 await assert.rejects(createPortfolioLedger(options).snapshot(),{status:503});
});
test('portfolio history uses raw completed marks and does not fill missing positions',async t=>{
 const l=createPortfolioLedger({filename:join(await fixture(t),'journal.json'),today:()=> '2026-12-19'});
 for(const [i,transaction] of [{date:'2026-12-01',type:'DEPOSIT',amountCents:100000},{date:'2026-12-01',type:'BUY',symbol:'AAPL',shares:2,priceCents:10000,feeCents:0},{date:'2026-12-02',type:'BUY',symbol:'MSFT',shares:1,priceCents:20000,feeCents:0}].entries())await l.append({expectedRevision:i,id:randomUUID(),transaction});
 const sources={researchBars:async(s,opt)=>{assert.equal(opt.adjustment,'raw');return {source:'ALPACA_IEX',adjustment:'raw',bars:s==='AAPL'?[{t:'2026-12-01T05:00:00Z',c:110},{t:'2026-12-02T05:00:00Z',c:111}]:[]};}};
 const r=await portfolioHistory({ledger:l,sources,start:'2026-12-01',end:'2026-12-03',today:'2026-12-19'});
 assert.equal(r.points[0].navCents,102000);assert.equal(r.points[1].navCents,null);assert.deepEqual(r.points[1].missingSymbols,['MSFT']);
});
test('local routes reject external hosts and cross-origin clients',()=>{
 const request={socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:3000',origin:'http://localhost:3000'}};
 assert.doesNotThrow(()=>localRequest(request,'127.0.0.1'));
 assert.throws(()=>localRequest(request,'0.0.0.0'),{status:403});
 assert.throws(()=>localRequest({...request,headers:{...request.headers,origin:'https://evil.invalid'}},'127.0.0.1'),{status:403});
});
test('radar shares cutoff and distinguishes missing sources and future capture',async()=>{
 const t='2026-12-01T00:00:00.000Z',future='2026-12-02T00:00:00Z',source={id:'id',source:'USGS',title:'Observed',family:'climate',firstObservedAt:t,location:[-75,42],eventTime:t};
 const d=await researchRadar({asOf:t,now:future,globalEvents:{list:async x=>{assert.equal(x.asOf,t);return {events:[source,{...source,id:'future',firstObservedAt:future}]};}},
 corporatePrecursor:{view:async()=>{throw Error('unavailable');}},mechanismRadar:{view:async()=>({results:[]})},climateNumeric:{view:async()=>({metrics:[]})}});
 assert.equal(d.items.length,1);assert.deepEqual(d.items[0].location,[-75,42]);assert.equal(d.items[0].eventTime,t);assert.equal(d.partial,true);assert.equal(d.sources[0].rejected,1);assert.equal(d.sources[1].available,false);
});
test('saved desk run becomes a durable unverified case, without duplicates',async t=>{
 const file=join(await fixture(t),'cases.json'),store=createCaseStore(file);
 const run={id:'desk-'+randomUUID(),integrity:'a'.repeat(64),asOf:'2026-12-01T00:00:00Z',mode:'DETERMINISTIC',evidence:[{id:'usgs:example',ref:'EV-1',title:'Fixture observation',source:'USGS',family:'climate',sourceUrl:'https://earthquake.usgs.gov/example',sourceLinkVerified:true}],debate:{focusEventId:'usgs:example',arbiter:{disposition:'HUMAN_REVIEW_REQUIRED',unresolved:['Verify issuer']},stages:[{role:'Analyst',claims:[{text:'Hypothesis'}]}]}};
 const a=await store.createFromDeskRun({run,symbol:'AAPL'}),b=await store.createFromDeskRun({run,symbol:'AAPL'});
 assert.equal(a.id,b.id);assert.equal(a.relationship,'UNVERIFIED');assert.equal(a.status,'NEEDS_EVIDENCE');
 assert.equal((await createCaseStore(file).get(a.id)).researchRun.integrity,run.integrity);
});
