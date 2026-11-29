import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createEventArchive} from '../lib/event-archive.mjs';
import {createEventCollector} from '../lib/event-collector.mjs';

const BASE=Date.parse('2026-11-12T20:00:00Z');
const quake=()=>({id:'usgs:collector-fixture',source:'USGS',title:'Controlled earthquake fixture',type:'EARTHQUAKE',
 occurredAt:'2026-11-12T19:00:00Z',sourceUrl:'https://earthquake.usgs.gov/earthquakes/eventpage/collector-fixture',
 latitude:35,longitude:140,depthKm:20,magnitude:6.3});

async function setup(t,{adapters,collectorOptions={}}={}){
 const directory=await mkdtemp(join(process.cwd(),'.event-collector-test-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 let time=BASE;
 const archive=createEventArchive({filename:join(directory,'archive.json'),now:()=>time});
 const filename=join(directory,'collector.json');
 const open=(sources=adapters,extra={})=>createEventCollector({
  filename,archive,sources,now:()=>time,sleep:async()=>{},...collectorOptions,...extra
 });
 return {directory,filename,archive,open,setTime:value=>{time=value;}};
}

test('durable cursors survive restart and repeated capture stays idempotent',async t=>{
 const seen=[];
 const adapter={id:'fixture',async fetch({cursor,limit}){
  seen.push({cursor,limit});return {events:[{event:quake()}],nextCursor:'page-1',coverage:{status:'complete',recordsAvailable:1}};
 }};
 const h=await setup(t,{adapters:[adapter]});
 const first=h.open();
 const firstRun=await first.pollOnce();
 assert.equal(firstRun.action,'completed');assert.equal(firstRun.sources[0].cursorAdvanced,true);
 first.close();
 const restarted=h.open();
 const secondRun=await restarted.pollOnce();
 assert.deepEqual(seen,[{cursor:null,limit:200},{cursor:'page-1',limit:200}]);
 assert.equal(secondRun.sources[0].cursorAdvanced,false);
 assert.equal((await h.archive.get('usgs:collector-fixture')).revisionCount,1);
 const persisted=JSON.parse(await readFile(h.filename,'utf8'));
 assert.equal(persisted.sources[0].cursor,'page-1');
 assert.equal(persisted.sources[0].coverage.status,'complete');
 restarted.close();
});

test('fetch retries are bounded, failures are explicit and provider errors stay private',async t=>{
 let attempts=0;
 const adapter={id:'flaky',async fetch(){
  attempts++;
  if(attempts===1)throw new Error('PRIVATE_CREDENTIAL_PROVIDER_ERROR');
  if(attempts>=3)throw new Error('PRIVATE_CREDENTIAL_PROVIDER_ERROR');
  return {events:[{event:quake()}],nextCursor:'safe-cursor'};
 }};
 const h=await setup(t,{adapters:[adapter],collectorOptions:{maxRetries:1}});
 const collector=h.open();
 assert.equal((await collector.pollOnce()).action,'completed');
 assert.equal(attempts,2);
 const failed=await collector.pollOnce();
 assert.equal(failed.action,'partial');assert.equal(failed.sources[0].status,'failed');
 assert.equal(failed.sources[0].failure,'source_failed');assert.equal(failed.sources[0].cursorPresent,true);
 assert.equal(attempts,4);
 const contents=await readFile(h.filename,'utf8');
 assert(!contents.includes('PRIVATE_CREDENTIAL'));assert(!JSON.stringify(failed).includes('PRIVATE_CREDENTIAL'));
 collector.close();
});

test('archive write failure leaves the durable cursor unchanged for restart retry',async t=>{
 const requests=[];
 const adapter={id:'write-failure',async fetch({cursor}){requests.push(cursor);return {events:[{event:quake()}],nextCursor:'next-page'};}};
 const h=await setup(t,{adapters:[adapter]});
 const failingArchive={async ingestBatch(){throw new Error('PRIVATE_ARCHIVE_FAILURE');}};
 const collector=h.open(undefined,{archive:failingArchive});
 const result=await collector.pollOnce();
 assert.equal(result.action,'partial');assert.equal(result.sources[0].failure,'archive_failed');
 assert.equal(result.sources[0].cursorPresent,false);
 const saved=JSON.parse(await readFile(h.filename,'utf8'));
 assert.equal(saved.sources[0].cursor,null);
 collector.close();
 const retrying=h.open();
 await retrying.pollOnce();
 assert.deepEqual(requests,[null,null]);
 assert.equal((await h.archive.get('usgs:collector-fixture')).revisionCount,1);
 retrying.close();
});

test('collector bounds adapters, retries and every archive page to two hundred items',async t=>{
 assert.throws(()=>createEventCollector({filename:'collector.json',archive:{ingestBatch(){}},sources:[{id:'one',fetch(){}}],
  maxEventsPerPoll:201}),/supported bound/);
 assert.throws(()=>createEventCollector({filename:'collector.json',archive:{ingestBatch(){}},sources:Array.from({length:51},(_,index)=>({id:`source-${index}`,fetch(){}}))}),
  /one and fifty/);
 const adapter={id:'oversized',async fetch({limit}){return {events:Array.from({length:limit+1},()=>({event:quake()})),nextCursor:'must-not-advance'};}};
 const h=await setup(t,{adapters:[adapter]});
 let archiveCalls=0;
 const collector=h.open(undefined,{archive:{async ingestBatch(){archiveCalls++;return [];}},maxEventsPerPoll:200});
 const result=await collector.pollOnce();
 assert.equal(result.action,'partial');assert.equal(result.sources[0].failure,'source_failed');
 assert.equal(result.sources[0].cursorPresent,false);assert.equal(archiveCalls,0);
 collector.close();
 const accepted=await setup(t,{adapters:[{id:'maximum-page',async fetch({limit}){return {
  events:Array.from({length:limit},()=>({event:quake()})),nextCursor:'page-200'
 };}}]});
 let capturedCount=0;
 const bounded=accepted.open(undefined,{archive:{async ingestBatch(events){capturedCount=events.length;return events.map(()=>({action:'observed'}));}}});
 const boundedResult=await bounded.pollOnce();
 assert.equal(boundedResult.sources[0].recordsFetched,200);assert.equal(capturedCount,200);
 bounded.close();
});
