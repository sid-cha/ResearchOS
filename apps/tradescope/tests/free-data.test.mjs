import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,chmod,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFreeDataGateway,rights,archiveFreeHistory,validateHistory,createFreeDataApi} from '../lib/free-data.mjs';
const now=()=>Date.parse('2026-12-20T05:00:00Z');
const req={symbol:'NVDA',start:'2026-12-17',end:'2026-12-18'};
const env={FREE_DATA_PRIVATE_RESEARCH_ENABLED:'1',FREE_DATA_RIGHTS_JSON:JSON.stringify({massive:{reference:'test only',research:true,capture:true},alpaca:{reference:'test only',research:true},finnhub:{reference:'test only',research:true}}),MASSIVE_API_KEY:'TEST-secret',APCA_API_KEY_ID:'TEST-id',APCA_API_SECRET_KEY:'TEST-key',FINNHUB_API_KEY:'TEST-token'};
const bar={t:Date.parse('2026-12-18T05:00:00Z'),o:10,h:12,l:9,c:11,v:13};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
test('permission fails closed and no network is attempted',async()=>{
 let calls=0;const g=createFreeDataGateway({env:{},now,fetchImpl:()=>{calls++;}});
 assert.equal((await g.history(req)).attempts[0].status,'RIGHTS_NOT_CONFIRMED');assert.equal(calls,0);
 assert.equal(rights({...env,VERCEL:'1'},'massive'),false);assert.equal(rights(env,'alpaca','capture'),false);
 assert.equal(rights({...env,FREE_DATA_RIGHTS_JSON:'bad'},'massive'),false);
});
test('valid bars, source lineage, sanitized output, no mixing',async()=>{
 const g=createFreeDataGateway({env,now,fetchImpl:(u,opt)=>{assert.match(u,/api.massive.com/);assert.equal(opt.headers.Authorization,'Bearer TEST-secret');return response({ticker:'NVDA',status:'OK',results:[bar]});}});
 const r=await g.history(req);assert.equal(r.provider,'massive');assert.equal(r.bars[0].close,11);assert.equal(r.coverageUnverified,true);assert.ok(!JSON.stringify(r).includes('TEST-secret'));
});
test('fallback is explicit; no cross-source splicing',async()=>{
 const g=createFreeDataGateway({env,now,fetchImpl:u=>u.includes('massive')?response({},403):response({symbol:'NVDA',bars:[{...bar,t:'2026-12-18T05:00:00Z'}]})});
 const r=await g.history(req,{allowAlternate:true});assert.equal(r.provider,'alpaca');assert.equal(r.alternateCoverage,true);assert.equal(r.attempts[0].status,'ENTITLEMENT_DENIED');
});
test('bad data and partial pagination rejected',async()=>{
 for(const data of [{ticker:'OTHER',status:'OK',results:[bar]},{ticker:'NVDA',status:'OK',results:[bar],next_url:'https://evil.example'},{ticker:'NVDA',status:'OK',results:[{...bar,h:3}]},{ticker:'NVDA',status:'OK',results:[bar,bar]}]){
  const g=createFreeDataGateway({env,now,fetchImpl:()=>response(data)});assert.equal((await g.history(req)).status,'UNAVAILABLE');}
 assert.throws(()=>validateHistory({...req,end:'2026-12-20'},now()));assert.throws(()=>validateHistory({...req,symbol:'../x'},now()));
});
test('quote and government diagnostics report source time only',async()=>{
 const g=createFreeDataGateway({env,now,fetchImpl:u=>u.includes('finnhub')?response({c:10,t:Math.floor(now()/1000)-60}):response({status:'REQUEST_SUCCEEDED',Results:{series:[{seriesID:'CUUR0000SA0',data:[{year:'2026',period:'M11',value:'321.2'}]}]}})});
 assert.equal((await g.probe('finnhub')).status,'RESPONSE_VALIDATED');assert.equal((await g.probe('bls')).latest,'2026-11');
});
test('capture private immutable digest; capture rights required',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'free-data-test-'));await chmod(dir,0o700);
 try{const g=createFreeDataGateway({env,now,fetchImpl:()=>response({ticker:'NVDA',status:'OK',results:[bar]})});const r=await g.history(req);
  // use past dates relative to actual execution clock for archive validation
  const old={...r,request:{symbol:'NVDA',start:'2024-01-01',end:'2024-01-02'},bars:[{...r.bars[0],date:'2024-01-02'}]};
  const a=await archiveFreeHistory(dir,old,env);assert.equal(a.rows,1);assert.equal((await archiveFreeHistory(dir,old,env)).sha256,a.sha256);
  assert.equal(JSON.parse(await readFile(join(dir,a.sha256+'.json'),'utf8')).scope,'PRIVATE_RESEARCH');
  await assert.rejects(()=>archiveFreeHistory(dir,{...old,provider:'alpaca'},env));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('hosted route does not disclose catalog',async()=>{
 const handler=createFreeDataApi({host:'0.0.0.0',gateway:createFreeDataGateway({env})});let status,body;
 await handler({method:'GET',socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost'}},{writeHead:s=>status=s,end:b=>body=b},new URL('http://localhost/api/v1/local/free-data/catalog'));
 assert.equal(status,403);assert.ok(!body.includes('Massive'));
});
