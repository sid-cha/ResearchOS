import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createPulsePipeline,historicalPulseStudy,precursorReplay} from '../lib/pulse-pipeline.mjs';
import {normalizeEonet} from '../lib/global-event-collector.mjs';
const day='2026-01-01T00:00:00.000Z',day2='2026-01-02T00:00:00.000Z',day3='2026-01-03T00:00:00.000Z';
test('durable rules process only future captures, deduplicate across restart, preserve revisions, reject corrupt journal',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'pulse-'));t.after(()=>rm(dir,{recursive:true,force:true}));const filename=path.join(dir,'pulse.json');
 let now=day,rev=[{version:1,capturedAt:day,event:{title:'earlier'}}];
 const collector={precursorEvidence:async()=>({events:[{id:'USGS:test',source:'USGS',revisionCount:rev.length}]}),detail:async()=>({revisions:rev})};
 const options={filename,collector,enabled:true,now:()=>now};
 let p=createPulsePipeline(options);const rule=await p.addRule({source:'USGS',kind:'ANY'});await p.tick();
 assert.equal((await p.status()).notificationCount,0);
 now=day2;rev.push({version:2,capturedAt:day2,event:{title:'changed'}});await p.tick();assert.equal((await p.status()).notifications[0].kind,'REVISION');await p.close();
 p=createPulsePipeline(options);await p.tick();assert.equal((await p.status()).notificationCount,1);
 await p.disableRule(rule.id);now=day3;rev.push({version:3,capturedAt:day3,event:{title:'next'}});await p.tick();assert.equal((await p.status()).notificationCount,1);await p.close();
 const d=JSON.parse(await readFile(filename,'utf8'));d.notifications[0].title='tampered';await writeFile(filename,JSON.stringify(d));
 await assert.rejects(createPulsePipeline(options).status(),{status:503});
});
test('study requires comparable completed licensed bars, anchor is local capture',async()=>{
 const collector={detail:async()=>({firstObservedAt:day2})};const sources={researchBars:async(symbol,args)=>{assert.equal(args.feed,'iex');assert.equal(args.adjustment,'split');return {symbol,source:'ALPACA_IEX',feed:'iex',adjustment:'split',hasMore:false,partialHistory:false,bars:[{t:'2026-01-01',c:100},{t:'2026-01-02',c:symbol==='SPY'?101:102}]}}};
 const r=await historicalPulseStudy({collector,sources,eventId:'USGS:test',symbol:'AAPL',now:()=>Date.parse(day3)+86400000});assert.equal(r.knowledgeAnchor,day2);assert.equal(r.study.horizons[0].relativeReturnPct,1);
 await assert.rejects(historicalPulseStudy({collector,sources:{researchBars:async()=>({hasMore:true})},eventId:'USGS:test',symbol:'AAPL',now:()=>Date.parse(day3)}),{status:503});
});
test('replay reads each historical cutoff independently and abstains without coverage',async()=>{
 const cutoffs=[],collector={precursorEvidence:async({asOf})=>{cutoffs.push(asOf);return {events:[],pollWindows:[]};}};
 const r=await precursorReplay({collector,asOf:day3,windows:3});assert.equal(cutoffs.length,3);assert.deepEqual(cutoffs.slice().sort(),cutoffs);assert.equal(r.eligible,0);assert.equal(r.precision,null);assert.equal(r.calibratedProbability,null);
});
test('EONET geometry uses newest valid timestamp, not response array order',()=>{
 const r=normalizeEonet({events:[{id:'EONET_1',title:'Fire',categories:[{id:'wildfires'}],geometry:[{date:day2,type:'Point',coordinates:[14,20]},{date:day,type:'Point',coordinates:[19,21]}]}]});
 assert.deepEqual(r[0].location,[14,20]);assert.equal(r[0].eventTime,day2);
});
test('candidate checkpoint includes exact archived event links only with proof gates retained',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'pulse-graph-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const collector={precursorEvidence:async()=>({events:[{id:'USGS:test',source:'USGS',revisionCount:1}]}),detail:async()=>({revisions:[{version:1,capturedAt:day,event:{title:'test'}}]})};
 const p=createPulsePipeline({filename:path.join(dir,'journal.json'),collector,enabled:true,now:()=>day2,exposureView:async()=>({paths:[{id:'valid',originNodeId:'event:USGS:test',issuerNodeId:'cik:1',openProofGates:['VERIFY_DAMAGE']},{id:'other',originNodeId:'event:USGS:other'}]})});
 await p.tick();const s=await p.status();assert.equal(s.exposureSnapshot.paths.length,1);assert.equal(s.exposureSnapshot.paths[0].id,'valid');assert.equal(s.exposureSnapshot.verifiedCausality,false);await p.close();
});
test('calibration never substitutes unverified annotations for ground truth',async()=>{
 const {calibrationReadiness}=await import('../lib/pulse-pipeline.mjs');
 const r=await calibrationReadiness({datasetRows:async()=>({rows:[{groundTruthVerified:false,agreedHumanAttestation:'YES'}]})});
 assert.equal(r.registeredRows,1);assert.equal(r.verifiedRows,0);assert.equal(r.probability,null);
});
