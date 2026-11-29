import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluatePredictiveBaseline} from '../lib/predictive-baseline.mjs';
import {evaluateWithQuantCore} from '../lib/quant-core-adapter.mjs';

const STEP_5M=300000;
const START=Date.parse('2026-11-10T14:30:00.000Z');

function buildSampleBars(count=240){
 const bars=[];
 for(let i=0;i<count;i++){
  const up=i%2===0;
  const open=100+(i%7)*0.1;
  const close=up?open+0.5:open-0.25;
  bars.push({
   time:new Date(START+i*STEP_5M).toISOString(),
   open,high:Math.max(open,close)+0.1,low:Math.min(open,close)-0.1,close,volume:1000+i
  });
 }
 // Inject a gap and a final Up candle
 bars.splice(100,1);
 bars[bars.length-2]={...bars[bars.length-2],open:100,high:101,low:99.9,close:100.8};
 bars[bars.length-1]={...bars[bars.length-1],open:100.5,high:101.5,low:100.4,close:101.2};
 return bars;
}

test('QuantCore adapter falls back cleanly to JS reference when native binary is disabled or missing',async()=>{
 const bars=buildSampleBars(60);
 const disabled=await evaluateWithQuantCore(bars,{symbol:'NVDA',interval:'5Min',enableNative:false});
 assert.equal(disabled.engine,'js-reference');
 assert.equal(disabled.result.schemaVersion,1);

 const missing=await evaluateWithQuantCore(bars,{symbol:'NVDA',interval:'5Min',cliPath:'nonexistent-quant-core-cli'});
 assert.equal(missing.engine,'js-reference');
 assert.deepEqual(missing.result,disabled.result);
});

test('QuantCore C++ CLI output matches JS reference predictive baseline on identical bars and gaps',async t=>{
 const bars=buildSampleBars(240);
 const jsRef=evaluatePredictiveBaseline(bars,{symbol:'NVDA',interval:'5Min'});
 const nativeRes=await evaluateWithQuantCore(bars,{symbol:'NVDA',interval:'5Min'});
 if(nativeRes.engine!=='quant-core-cpp'&&process.env.REQUIRE_QUANT_CORE!=='1'){
  t.skip('quant_core_cli binary not built in this environment');
  return;
 }
 assert.equal(nativeRes.engine,'quant-core-cpp','The native QuantCore CLI must run in the parity job');
 assert.equal(nativeRes.result.latestPattern,jsRef.latestPattern);
 assert.equal(nativeRes.result.horizons.length,jsRef.horizons.length);
 for(let i=0;i<jsRef.horizons.length;i++){
  const a=nativeRes.result.horizons[i],b=jsRef.horizons[i];
  assert.equal(a.horizon,b.horizon);
  assert.equal(a.n,b.n);
  assert.equal(a.up,b.up);
  assert.equal(a.down,b.down);
  assert.equal(a.neutral,b.neutral);
  assert.equal(a.abstained,b.abstained);
  assert.equal(a.unconditional.n,b.unconditional.n);
  if(b.n>0){
   assert(Math.abs(a.upRate-b.upRate)<=1e-4);
   assert(Math.abs(a.downRate-b.downRate)<=1e-4);
  }
 }
});
