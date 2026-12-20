import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePulse,eventHypothesis} from '../services/pulse-model.ts';
test('market pulse does not invent events, prices or breadth when sources are missing',()=>{
 const x=normalizePulse(null,null);assert.equal(x.eventStatus,'unavailable');assert.equal(x.evaluationStatus,'unavailable');assert.deepEqual(x.events,[]);assert.deepEqual(x.rows,[]);
});
test('market pulse preserves provenance and hides stale data; hypotheses are qualified',()=>{
 const earlier='2026-01-01T00:00:00Z';
 const radar={schemaVersion:1,asOf:earlier,items:[{id:'official-events|USGS|test',provider:'USGS',title:'Earthquake observation',category:'climate',observed:earlier,status:'OFFICIAL_SOURCE_OBSERVATION',url:'https://earthquake.usgs.gov/'},{id:'future',title:'Future',observed:'2099-01-01T00:00:00Z'}],sources:[]};
 const e={schemaVersion:1,transportStatus:'streaming',rows:[{symbol:'AAPL',status:'STALE',close:123,aboveSma20:true,signals:['signal']},{symbol:'SPY',status:'READY',close:100,aboveSma20:true}]};
 const x=normalizePulse(radar,e);assert.equal(x.events.length,1);assert.equal(x.events[0].provider,'USGS');assert.equal(x.rows[0].close,null);assert.equal(x.rows[0].aboveSma20,null);assert.equal(x.rows[1].close,100);
 const h=eventHypothesis(x.events[0]);assert.match(h.next,/Confirm/);assert.match(h.alternative,/may/);
});
