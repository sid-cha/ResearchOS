import assert from 'node:assert/strict';
import test from 'node:test';
import {createIntradaySnapshot,replayIntradaySnapshot} from '../lib/intraday-replay.mjs';

const time=minute=>'2026-11-12T14:'+String(minute).padStart(2,'0')+':00Z';
const capturedAt=time(55);
const input={
 schemaVersion:1,symbol:'SPY',interval:'1Min',source:'Fixture',feed:'iex',adjustment:'raw',capturedAt,
 calendar:{source:'Fixture calendar',sessions:[
  {open:time(30),close:time(34)},
  {open:time(34),close:time(42)}
 ]},
 bars:[30,31,32,33,34,35,36,38,39,40].map((minute,i)=>({
  time:time(minute),open:100+i,high:102+i,low:99+i,close:101+i,volume:1000
 }))
};

test('snapshot validates raw bars against session windows and fingerprints canonical content',()=>{
 const snapshot=createIntradaySnapshot(input);
 assert.equal(createIntradaySnapshot({...input,bars:input.bars.toReversed()}).sha256,snapshot.sha256);
 assert.throws(()=>createIntradaySnapshot({...input,adjustment:'split'}),/raw/);
 assert.throws(()=>createIntradaySnapshot({...input,bars:[...input.bars,input.bars[0]]}),/Overlapping/);
 assert.throws(()=>createIntradaySnapshot({...input,capturedAt:time(40)}),/incomplete/);
 assert.throws(()=>createIntradaySnapshot({...input,bars:[{...input.bars[0],time:time(29)}]}),/session/);
 assert.throws(()=>replayIntradaySnapshot({...snapshot,feed:'sip'}),/checksum/);
});

test('replay fills only after a known signal and resets at both sessions and gaps',()=>{
 const snapshot=createIntradaySnapshot(input);
 const report=replayIntradaySnapshot(snapshot,{asOf:time(40)});
 assert.equal(report.completedBarN,9);
 // Only minutes 32, 33 and 36 can be filled with the required history by this cutoff.
 assert.equal(report.eligibleN,3);
 assert.equal(report.strategies.persistence.trades,3);
 assert.deepEqual(report.strategies.persistence,report.strategies.alwaysLong);
 assert.ok(report.strategies.persistence.netMeanBpsPerOpportunity<report.strategies.persistence.grossMeanBpsPerOpportunity);
 assert.equal(replayIntradaySnapshot(snapshot).eligibleN,4);
 assert.equal(replayIntradaySnapshot(snapshot,{asOf:time(30)}).strategies.alwaysLong.netMeanBpsPerOpportunity,null);
 assert.throws(()=>replayIntradaySnapshot(snapshot,{asOf:time(56)}),/capture time/);
});

test('supplied effective actions reset the raw-price signal and cannot straddle a bar',()=>{
 const actions={source:'Fixture actions',events:[{kind:'split',effectiveAt:time(32),knownAt:time(30)}]};
 const snapshot=createIntradaySnapshot({...input,corporateActions:actions});
 const report=replayIntradaySnapshot(snapshot);
 assert.equal(report.corporateActions.resets,1);
 assert.equal(report.eligibleN,2);
 const invalid={...actions,events:[{...actions.events[0],effectiveAt:'2026-11-12T14:32:30Z'}]};
 assert.throws(()=>createIntradaySnapshot({...input,corporateActions:invalid}),/straddles/);
});
