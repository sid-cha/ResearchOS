import test from 'node:test';
import assert from 'node:assert/strict';
import {clusterEvents} from '../lib/event-clustering.mjs';

const event=(id,changes={})=>({
 id,family:'natural_hazard',subtype:'earthquake',
 region:{code:'JP-13',name:'Tokyo',level:'admin1'},
 occurredAt:'2026-11-12T10:00:00Z',
 sourceIds:[`source:${id}`],evidenceIds:[`evidence:${id}`],
 ...changes
});

test('merges only on shared identity references and preserves evidence, causes, regions, and updates',()=>{
 const first=event('a',{
  sourceIds:['usgs:abc'],evidenceIds:['ev:shared','ev:first'],
  causeHypotheses:[{id:'cause-1',hypothesis:'tectonic movement',evidenceIds:['ev:first-cause']}],
  updates:[{field:'magnitude',value:5.8,sourceId:'operator:observation-1',evidenceIds:['ev:first-update']}]
 });
 const second=event('b',{
  sourceIds:['usgs:abc'],evidenceIds:['ev:shared','ev:second'],
  causeHypotheses:[{id:'cause-2',hypothesis:'volcanic activity',evidenceIds:['ev:second-cause']}],
  updates:[{field:'magnitude',value:6.1,sourceId:'usgs:abc'}],
  regions:[{code:'JP-13',name:'Tokyo',level:'admin1'},{code:'JP-14',name:'Kanagawa',level:'admin1'}]
 });

 const result=clusterEvents([second,first]);
 assert.equal(result.clusters.length,1);
 const [cluster]=result.clusters;
 assert.deepEqual(cluster.eventIds,['a','b']);
 assert.deepEqual(cluster.sourceIds,['operator:observation-1','usgs:abc']);
 assert.deepEqual(cluster.evidenceIds,['ev:first','ev:first-cause','ev:first-update','ev:second','ev:second-cause','ev:shared']);
 assert.deepEqual(cluster.regions.map(region=>region.code),['JP-13','JP-14']);
 assert.deepEqual(cluster.causeHypotheses.map(cause=>cause.status),['hypothesis','hypothesis']);
 assert.equal(cluster.conflictingUpdates[0].field,'magnitude');
 assert.deepEqual(cluster.conflictingUpdates[0].values.map(item=>item.value),[5.8,6.1]);
 assert.deepEqual(cluster.members[0].evidenceIds,['ev:first','ev:first-cause','ev:first-update','ev:shared']);
 assert.equal(result.decisions.find(item=>item.action==='merge').reasonCodes.includes('shared_source_identifier'),true);
 assert.match(result.policy.interpretation,/not a finding of causation/);
});

test('does not group by ticker, theme, family, region, and time proximity alone',()=>{
 const one=event('one',{sourceIds:[],evidenceIds:[],symbols:['ABC'],theme:'shipping'});
 const two=event('two',{sourceIds:[],evidenceIds:[],symbols:['ABC'],theme:'shipping'});
 const result=clusterEvents([one,two]);
 assert.equal(result.clusters.length,2);
 assert.deepEqual(result.decisions.find(item=>item.eventIds.length===2).reasonCodes,['no_shared_event_identity_reference']);
 assert.deepEqual(result.policy.ignoredSignals,['ticker','symbol','theme','headline similarity']);
});

test('keeps canonical family, subtype, and distinct region boundaries as split decisions',()=>{
 const reference=event('reference',{sourceIds:['shared:1'],evidenceIds:[]});
 const wrongType=event('wrong-type',{sourceIds:['shared:1'],evidenceIds:[],subtype:'wildfire'});
 const wrongRegion=event('wrong-region',{sourceIds:['shared:1'],evidenceIds:[],region:{code:'US-CA',name:'California'}});
 const result=clusterEvents([reference,wrongType,wrongRegion]);
 assert.equal(result.clusters.length,3);
 assert(result.decisions.some(item=>item.reasonCodes.includes('canonical_type_mismatch')));
 assert(result.decisions.some(item=>item.reasonCodes.includes('region_mismatch')));
});

test('uses configurable family/subtype windows and records the applicable window',()=>{
 const first=event('first',{sourceIds:['same'],evidenceIds:[],occurredAt:'2026-11-12T10:00:00Z'});
 const second=event('second',{sourceIds:['same'],evidenceIds:[],occurredAt:'2026-11-12T11:00:00Z'});
 const defaultResult=clusterEvents([first,second]);
 assert.equal(defaultResult.clusters.length,1);
 assert.equal(defaultResult.decisions.find(item=>item.action==='merge').windowMs,24*60*60*1000);
 const narrow=clusterEvents([first,second],{timeWindows:{'natural_hazard.earthquake':30*60*1000}});
 assert.equal(narrow.clusters.length,2);
 assert(narrow.decisions.find(item=>item.eventIds.length===2).reasonCodes.includes('outside_time_window'));
});

test('preserves non-event clocks without using them as event-time evidence',()=>{
 const first=event('first',{sourceIds:['shared'],evidenceIds:[],occurredAt:null,clocks:{publishedAt:'2026-11-12T10:00:00Z'}});
 const second=event('second',{sourceIds:['shared'],evidenceIds:[],occurredAt:null,clocks:{publishedAt:'2026-11-12T10:01:00Z'}});
 const result=clusterEvents([first,second]);
 assert.equal(result.clusters.length,2);
 assert(result.decisions.find(item=>item.eventIds.length===2).reasonCodes.includes('missing_event_clock'));
 assert.equal(result.clusters[0].members[0].clocks.publishedAt,'2026-11-12T10:00:00.000Z');
});

test('does not bridge a cluster through a chain when the full set lacks pairwise identity evidence',()=>{
 const first=event('a',{sourceIds:['source:a'],evidenceIds:[]});
 const middle=event('b',{sourceIds:['source:a','source:c'],evidenceIds:[]});
 const last=event('c',{sourceIds:['source:c'],evidenceIds:[]});
 const result=clusterEvents([first,middle,last]);
 assert.equal(result.clusters.length,2);
 assert(result.decisions.some(item=>item.eventIds.join(',')==='b,c'&&item.action==='split'&&item.reasonCodes.includes('complete_link_constraint')));
});

test('retains conflicting updates without elevating one observation over another',()=>{
 const first=event('a',{sourceIds:['same'],evidenceIds:[],updates:[{field:'status',value:'open'}]});
 const second=event('b',{sourceIds:['same'],evidenceIds:[],updates:[{field:'status',value:'closed'}]});
 const cluster=clusterEvents([first,second]).clusters[0];
 assert.deepEqual(cluster.conflictingUpdates[0].values.map(item=>item.value),['closed','open']);
 assert.deepEqual(cluster.updates.map(item=>item.value),['open','closed']);
});

test('returns stable cluster IDs and decisions regardless of input order',()=>{
 const events=[event('z',{sourceIds:['shared'],evidenceIds:[]}),event('a',{sourceIds:['shared'],evidenceIds:[]}),event('m')];
 const first=clusterEvents(events),second=clusterEvents([...events].reverse());
 assert.deepEqual(second,first);
});

test('rejects invalid, duplicate, and oversized inputs and invalid window configuration',()=>{
 assert.throws(()=>clusterEvents({}),/events must be an array/);
 assert.throws(()=>clusterEvents([event('bad',{occurredAt:'yesterday'})]),/full ISO instant/);
 assert.throws(()=>clusterEvents([event('impossible-date',{occurredAt:'2026-02-31T12:00:00Z'})]),/valid ISO instant/);
 assert.throws(()=>clusterEvents([event('duplicate'),event('duplicate')]),/identifiers must be unique/);
 assert.throws(()=>clusterEvents(Array.from({length:101},(_,index)=>event(String(index)))),/at most 100 records/);
 assert.throws(()=>clusterEvents([event('bad-region',{region:{name:''}})]),/region name is invalid/);
 assert.throws(()=>clusterEvents([event('oversized',{notes:'x'.repeat(1024*1024)})]),/1 MB input limit/);
 assert.throws(()=>clusterEvents(new Array(1)),/Each event must be an object/);
 assert.throws(()=>clusterEvents([],{timeWindowMs:-1}),/timeWindowMs/);
 assert.throws(()=>clusterEvents([],{timeWindows:{'natural_hazard.earthquake':Number.MAX_SAFE_INTEGER}}),/timeWindows/);
});

test('requires a mergeable event clock and preserves cause hypotheses as hypotheses',()=>{
 const first=event('first',{sourceIds:['shared'],evidenceIds:[],occurredAt:null,causeHypotheses:['reported equipment failure']});
 const second=event('second',{sourceIds:['shared'],evidenceIds:[],occurredAt:null});
 const result=clusterEvents([first,second]);
 assert.equal(result.clusters.length,2);
 assert(result.decisions.find(item=>item.eventIds.length===2).reasonCodes.includes('missing_event_clock'));
 assert.equal(result.clusters.find(item=>item.eventIds.includes('first')).causeHypotheses[0].status,'hypothesis');
});
