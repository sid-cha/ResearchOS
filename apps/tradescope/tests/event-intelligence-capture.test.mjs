import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {Readable} from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createEventArchive} from '../lib/event-archive.mjs';
import {createEventIntelligenceApi,normalizeFaaAirportEvents} from '../lib/event-intelligence.mjs';

async function serve(api,t){
 const server=http.createServer((req,res)=>void api(req,res,new URL(req.url,'http://127.0.0.1')));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 return `http://127.0.0.1:${server.address().port}/api/event-intelligence/`;
}

function snapshot(){
 const raw=JSON.stringify([{airportId:'JFK',groundStop:{id:'nyc1',reason:'Weather',startTime:'2026-11-12T10:00:00Z'}}]);
 return {...normalizeFaaAirportEvents(JSON.parse(raw),{fetchedAt:'2026-11-12T10:05:00Z'}),
  sourceHash:createHash('sha256').update(raw).digest('hex')};
}

test('explicit FAA capture archives canonical source evidence and unchanged repeats are idempotent',async t=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'faa-event-capture-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const archive=createEventArchive({filename:path.join(directory,'events.json'),now:()=>Date.parse('2026-11-12T10:06:00Z')});
 const api=createEventIntelligenceApi({archive,live:async()=>snapshot()});
 const root=await serve(api,t),options={method:'POST',headers:{origin:new URL(root).origin}};
 assert.equal((await fetch(root+'faa-live')).status,200);
 assert.equal((await archive.list()).events.length,0,'read-only refresh must not persist the live snapshot');
 const first=await fetch(root+'faa-capture',options),created=await first.json();
 assert.equal(first.status,200);
 assert.deepEqual(created.archive,{snapshotPersisted:true,total:1,created:1,revised:0,observed:0});
 assert.equal(created.snapshot.nationwideOrderVerified,false);
 const second=await fetch(root+'faa-capture',options),observed=await second.json();
 assert.equal(second.status,200);
 assert.deepEqual(observed.archive,{snapshotPersisted:true,total:1,created:0,revised:0,observed:1});
 const saved=await archive.get('faa:JFK:nyc1');
 assert.deepEqual(saved.latest.event.canonical.sourceHashes,[created.snapshot.sourceHash]);
 assert.equal(saved.latest.event.canonical.region.level,'airport');
 assert.equal(saved.latest.event.canonical.uncertainty.level,'unverified');
});

test('empty FAA feeds report that no archive snapshot was persisted',async t=>{
 let writes=0;
 const api=createEventIntelligenceApi({
  live:async()=>({...snapshot(),events:[]}),
  archive:{ingestBatch:async()=>{writes++;return [];}}
 });
 const root=await serve(api,t),response=await fetch(root+'faa-capture',{
  method:'POST',headers:{origin:new URL(root).origin}
 });
 const result=await response.json();
 assert.equal(response.status,200);
 assert.deepEqual(result.archive,{snapshotPersisted:false,total:0,created:0,revised:0,observed:0});
 assert.equal(writes,0);
});

test('FAA capture is same-origin loopback POST only and refuses oversized atomic batches',async t=>{
 let fetches=0,writes=0;
 const api=createEventIntelligenceApi({
  live:async()=>{fetches++;return {...snapshot(),events:Array.from({length:201},(_,i)=>({id:'id'+i,airport:'JFK',type:'GROUND_STOP'}))};},
  archive:{ingestBatch:async()=>{writes++;return [];}}
 });
 const root=await serve(api,t),origin=new URL(root).origin;
 assert.equal((await fetch(root+'faa-capture',{headers:{origin}})).status,405);
 assert.equal((await fetch(root+'faa-capture?unexpected=1',{method:'POST',headers:{origin}})).status,400);
 assert.equal((await fetch(root+'faa-capture',{method:'POST',headers:{origin:'http://attacker.example'}})).status,403);
 const remoteRequest=Object.assign(Readable.from([]),{
  method:'POST',headers:{host:'127.0.0.1:8000',origin:'http://127.0.0.1:8000'},socket:{remoteAddress:'192.0.2.10'}
 });
 const remoteResponse={writeHead(status){this.status=status;},end(){this.writableEnded=true;}};
 await api(remoteRequest,remoteResponse,new URL('http://127.0.0.1:8000/api/event-intelligence/faa-capture'));
 assert.equal(remoteResponse.status,403);
 assert.equal(fetches,0);
 const oversized=await fetch(root+'faa-capture',{method:'POST',headers:{origin}});
 assert.equal(oversized.status,413);
 assert.equal(writes,0);
});
