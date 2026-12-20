import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePulse} from '../services/pulse-model.ts';
import {normalizeIntelligence,normalizeHeatmap,observedThemes,eventNotices,scenarioBranches} from '../services/intelligence-model.ts';
const observed='2026-01-01T00:00:00Z',asOf='2026-01-04T00:00:00Z';
test('archive coordinates and revision notices require captured source provenance; scenarios stay conditional',()=>{
 const e={id:'official-events|USGS|one',title:'Earthquake',provider:'USGS',observed,revisionAt:'2026-01-02T00:00:00Z',location:[-75,42]};
 const p=normalizePulse({schemaVersion:1,asOf,items:[e,{...e,id:'corporate|USGS|two'},{...e,id:'official-events|USGS|three',location:[22,91]}]},null);
 assert.deepEqual(p.events[0].location,[-75,42]);assert.equal(p.events[1].location,undefined);assert.equal(p.events[2].location,undefined);
 assert.equal(eventNotices(p).filter(x=>x.type==='Source revision').length,3);
 assert.equal(observedThemes(p)[0].current,3);
 assert.equal(scenarioBranches(p.events[0]).length,3);
});
test('heatmap rejects missing, truncated and non-split bars',()=>{
 const values={SPY:{symbol:'SPY',asOf:'2026-01-03',bars:[{date:'2026-01-02',close:100},{date:'2026-01-03',close:102}]}};
 const fixture={source:'ALPACA_IEX',feed:'iex',adjustment:'SPLIT_ONLY_NOT_DIVIDENDS',completeCurrentSessionExcluded:true,hasMore:false,values};
 const get=x=>normalizeHeatmap(null,x).find(r=>r.symbol==='SPY').change;
 assert.ok(Math.abs(get(fixture)-2)<1e-9);
 assert.equal(get({...fixture,hasMore:true}),null);assert.equal(get({...fixture,adjustment:'ALL_CORPORATE_ACTIONS'}),null);
 assert.equal(get(null),null);
});
test('missing data, inadequate coverage, invalid chronology and outcome agreement never become accuracy',()=>{
 const empty=normalizeIntelligence();assert.equal(empty.validationCounts,null);assert.equal(empty.graphAvailable,false);assert.equal(empty.heatmap.every(x=>x.change===null),true);
 const fixture={schemaVersion:1,source:'ALPACA_IEX',feed:'iex',partialHistory:false,status:'NOT_PRODUCTION_QUALIFIED',horizons:[{horizon:1,scoredN:15,status:'EXPLORATORY_OOS',chronology:true,brierPattern:.2,brierUnconditional:.25},{horizon:2,scoredN:15,status:'EXPLORATORY_OOS',chronology:false,brierPattern:.1,brierUnconditional:.25}]};
 const r=normalizeIntelligence({precursors:{schemaVersion:1,evaluations:[{source:'USGS',eligible:false,status:'INVESTIGATE_OBSERVED_ACTIVITY',counts:{current:10}}]},validation:{schemaVersion:1,registered:2,agreedUnverified:1},benchmark:{validationAcceptance:fixture}});
 assert.equal(r.early[0].status,'ABSTAIN_COVERAGE');assert.equal(r.early[0].count,null);assert.equal(r.validationCounts.agreed,1);assert.ok(Math.abs(r.horizons[0].skill-.2)<1e-9);assert.equal(r.horizons[1].skill,null);
 assert.deepEqual(normalizeIntelligence({benchmark:{validationAcceptance:{...fixture,partialHistory:true}}}).horizons,[]);
});
test('phase 2 company heatmap stays blank without licensed source rows',()=>{
 const r=normalizeHeatmap(null,null,null);assert.equal(r.length,22);assert.equal(r.find(x=>x.symbol==='NVDA').change,null);
});
