import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
 classifyCandlePattern,
 wilsonInterval,
 evaluatePredictiveBaseline,
 createPredictiveBaselineApi,
 PREDICTIVE_MODEL_VERSION
} from '../lib/predictive-baseline.mjs';
import {createIntradayChartApi,createIntradayResearch,normalizeIntradayBars} from '../lib/intraday-chart.mjs';

const STEP_5M=300000;
const START=Date.parse('2026-11-10T14:30:00.000Z');

function makeBar(index,{open=100,high=102,low=99,close=101,volume=1000,stepMs=STEP_5M}={}){
 return {
  time:new Date(START+index*stepMs).toISOString(),
  open,high,low,close,volume
 };
}

async function serve(t,handler){
 const server=http.createServer((req,res)=>void handler(req,res,new URL(req.url,'http://localhost')));
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 t.after(async()=>{server.closeAllConnections();await new Promise(ok=>server.close(ok));});
 return 'http://127.0.0.1:'+server.address().port;
}

test('classifyCandlePattern applies uniform two-bar engulfing precedence only across contiguous bars',()=>{
 const bars=[
  makeBar(0,{open:105,high:106,low:99,close:100}), // red candle
  makeBar(1,{open:99.5,high:106,low:99,close:105.5}), // bullish engulfing
  makeBar(3,{open:105,high:106,low:99,close:100}), // gap before index 2 (time index 3)
  makeBar(4,{open:99.5,high:106,low:99,close:105.5}) // contiguous bullish engulfing
 ];
 assert.equal(classifyCandlePattern(bars,1,STEP_5M),'Bullish engulfing');
 // At index 3, prev (index 2) is at index 3 vs index 1 -> gap of 2 steps, so engulfing must NOT match if we test index 2:
 const gapped=[
  makeBar(0,{open:105,high:106,low:99,close:100}),
  makeBar(2,{open:99.5,high:106,low:99,close:105.5}) // gap!
 ];
 assert.equal(classifyCandlePattern(gapped,1,STEP_5M),'Up candle');
 // Single-bar shapes
 const doji=[makeBar(0,{open:100,high:105,low:95,close:100.5})];
 assert.equal(classifyCandlePattern(doji,0,STEP_5M),'Doji');
 const hammer=[makeBar(0,{open:104,high:105,low:95,close:102.5})];
 assert.equal(classifyCandlePattern(hammer,0,STEP_5M),'Hammer-shaped');
});

test('evaluatePredictiveBaseline abstains below minSamples and reports Wilson CI + unconditional baseline when sufficient',()=>{
 // Build 220 contiguous 5Min bars of alternating up/down/up... where "Up candle" repeats > 20 times non-overlapping
 const bars=[];
 for(let i=0;i<220;i++){
  const up=i%2===0;
  const open=100+(i%5)*0.1;
  const close=up?open+0.5:open-0.2;
  bars.push(makeBar(i,{open,high:Math.max(open,close)+0.1,low:Math.min(open,close)-0.1,close}));
 }
 // Force last bar to be Up candle (not engulfing) by making i=218 and i=219 both Up candles
 bars[218]=makeBar(218,{open:100,high:101,low:99.9,close:100.8});
 bars[219]=makeBar(219,{open:100.5,high:101.5,low:100.4,close:101.2});

 const report=evaluatePredictiveBaseline(bars,{symbol:'NVDA',interval:'5Min'});
 assert.equal(report.schemaVersion,1);
 assert.equal(report.modelVersion,PREDICTIVE_MODEL_VERSION);
 assert.equal(report.latestPattern,'Up candle');
 assert.equal(report.coverage.totalBars,220);
 assert.equal(report.coverage.contiguousPairs,219);
 assert.equal(report.coverage.discontinuities,0);
 assert.equal(report.horizons.length,5);

 const t1=report.horizons[0];
 assert.equal(t1.label,'T+1');
 assert(t1.n>=20);
 assert.equal(t1.abstained,false);
 assert.equal(t1.abstentionReason,null);
 assert.ok(t1.upCi95&&t1.upCi95.low<=t1.upRate&&t1.upRate<=t1.upCi95.high);
 assert.ok(t1.unconditional.n>=t1.n);

 // Small sample abstention
 const small=evaluatePredictiveBaseline(bars.slice(0,15),{symbol:'NVDA',interval:'5Min'});
 assert.equal(small.abstained,true);
 assert(small.horizons.every(h=>h.abstained&&/Fewer than 20/.test(h.abstentionReason)));
});

test('discontinuities reject forward windows and current observation is excluded from historical outcomes',()=>{
 // 5 bars: 0,1,2,3,(gap at 4->6)
 const bars=[
  makeBar(0,{open:100,high:101,low:99.9,close:100.5}),
  makeBar(1,{open:100.5,high:101.5,low:100.4,close:101.0}), // Up candle
  makeBar(2,{open:101.0,high:102.0,low:100.9,close:102.0}), // T+1 for bar 1
  makeBar(4,{open:102.0,high:103.0,low:101.9,close:103.0})  // Gap! Also current observation
 ];
 const report=evaluatePredictiveBaseline(bars,{symbol:'AAPL',interval:'5Min',minSamples:1});
 // Bar 1 has T+1 at bar 2 (index 2 < endLimit=3), so n=1; bar 2 cannot use bar 3 because of gap and endLimit.
 assert.equal(report.coverage.discontinuities,1);
 assert.equal(report.horizons[0].n,1);
 // T+2 from bar 1 would land on index 3 (gap + current observation), so n=0
 assert.equal(report.horizons[1].n,0);
});

test('normalizeIntradayBars separates 400-bar visible window from larger completed research dataset',()=>{
 const rawBars=Array.from({length:500},(_,i)=>({
  t:new Date(START+i*STEP_5M).toISOString(),
  o:100+i*0.01,h:101+i*0.01,l:99+i*0.01,c:100.5+i*0.01,v:1000
 }));
 const normalized=normalizeIntradayBars({source:'ALPACA_IEX',feed:'iex',interval:'5Min',bars:rawBars},
  {symbol:'NVDA',interval:'5Min',now:START+505*STEP_5M});
 assert.equal(normalized.bars.length,400);
 assert.equal(normalized.quality.totalCompletedBars,500);
 assert.equal(normalized.predictiveResearch.coverage.totalBars,500);
});

test('wilsonInterval handles edge cases cleanly',()=>{
 assert.equal(wilsonInterval(0,0),null);
 const ci=wilsonInterval(10,20);
 assert(ci.low>0&&ci.low<0.5&&ci.high>0.5&&ci.high<1);
});

test('createPredictiveBaselineApi validates parameters, rejects POST and masks provider errors',async t=>{
 const api=createPredictiveBaselineApi({
  now:()=>START+10*STEP_5M,
  sources:{
   async intradayBars(symbol,opts){
    assert.equal(opts.feed,'iex');
    return {source:'ALPACA_IEX',feed:'iex',interval:opts.interval,bars:[
     {t:new Date(START).toISOString(),o:100,h:101,l:99,c:100.5,v:500},
     {t:new Date(START+STEP_5M).toISOString(),o:100.5,h:102,l:100,c:101.5,v:600}
    ]};
   }
  }
 });
 const base=await serve(t,api);
 assert.equal((await fetch(base+'/api/research/predictive?symbol=FAKE&interval=5Min')).status,400);
 assert.equal((await fetch(base+'/api/research/predictive?symbol=NVDA&interval=1Hour')).status,400);
 assert.equal((await fetch(base+'/api/research/predictive?symbol=NVDA&interval=5Min',{method:'POST'})).status,405);
 const ok=await fetch(base+'/api/research/predictive?symbol=NVDA&interval=5Min');
 assert.equal(ok.status,200);
 const body=await ok.json();
 assert.equal(body.schemaVersion,1);
 assert.equal(body.abstained,true);

 const failingApi=createPredictiveBaselineApi({
  now:()=>START,
  sources:{async intradayBars(){throw Error('SECRET_PROVIDER_TOKEN');}}
 });
 const badBase=await serve(t,failingApi);
 const badRes=await fetch(badBase+'/api/research/predictive?symbol=NVDA&interval=5Min');
 assert.equal(badRes.status,502);
 assert.doesNotMatch(JSON.stringify(await badRes.json()),/SECRET_PROVIDER_TOKEN/);
});

test('chart and predictive endpoints share one evaluation of all completed bars',async t=>{
 const rawBars=Array.from({length:501},(_,i)=>{
  const {time,open,high,low,close,volume}=makeBar(i);
  return {t:time,o:open,h:high,l:low,c:close,v:volume};
 });
 let loads=0,evaluations=0;
 const loadIntraday=createIntradayResearch({
  now:()=>START+500*STEP_5M,
  sources:{async intradayBars(symbol,{interval}){
   loads++;
   return {source:'ALPACA_IEX',feed:'iex',interval,bars:rawBars};
  }},
  async evaluate(bars,options){
   evaluations++;
   assert.equal(bars.length,500);
   return {result:evaluatePredictiveBaseline(bars,options),engine:'quant-core-cpp'};
  }
 });
 const chartApi=createIntradayChartApi({loadIntraday});
 const predictiveApi=createPredictiveBaselineApi({loadIntraday});
 const base=await serve(t,async(req,res,url)=>{
  if(await chartApi(req,res,url))return;
  if(await predictiveApi(req,res,url))return;
  res.writeHead(404).end();
 });
 const query='?symbol=NVDA&interval=5Min';
 const [chartResponse,predictiveResponse]=await Promise.all([
  fetch(base+'/api/chart/intraday'+query),
  fetch(base+'/api/research/predictive'+query)
 ]);
 assert.equal(chartResponse.status,200);
 assert.equal(predictiveResponse.status,200);
 const chart=await chartResponse.json();
 const report=await predictiveResponse.json();
 assert.equal(chart.bars.length,400);
 assert.equal(chart.quality.rejectedBars,1);
 assert.equal(report.coverage.totalBars,500);
 assert.equal(report.engine,'quant-core-cpp');
 assert.deepEqual(chart.predictiveResearch,report);
 assert.deepEqual(await (await fetch(base+'/api/research/predictive'+query)).json(),report);
 assert.equal(loads,1);
 assert.equal(evaluations,1);
});

test('walk-forward scores the same held-out samples for each baseline without using the latest candle',()=>{
 const bars=Array.from({length:500},(_,i)=>makeBar(i,{
  open:100+i,high:102+i,low:99+i,close:101+i
 }));
 const {walkForward}=evaluatePredictiveBaseline(bars);
 assert.equal(walkForward.method,'expanding-window-v2');
 assert.equal(walkForward.foldCount,3);
 const scaled=walkForward.volatilityScaled;
 assert.equal(scaled.neutralBandMethod,'training-volatility-scaled');
 for(const [i,horizon] of scaled.horizons.entries()){
  assert.equal(horizon.scoredN,walkForward.horizons[i].scoredN);
  for(const fold of horizon.folds){
   assert.equal(fold.neutralBandBps,10000*Math.max(0.0005,fold.volatilityThreshold*Math.sqrt(horizon.horizon)));
  }
 }
 assert.ok(scaled.horizons[0].observedNeutralRate>walkForward.horizons[0].observedNeutralRate);
 const first=walkForward.horizons[0];
 assert.equal(first.scoredN,first.eligibleN);
 assert.deepEqual(first.brier,{pattern:0,unconditional:0,persistence:0,momentum:0});
 assert.deepEqual(first.reliability.up,[{
  lower:0.8,upper:1,n:first.scoredN,meanProbability:1,observedRate:1,
  observedCi95:wilsonInterval(first.scoredN,first.scoredN)
 }]);
 assert.equal(first.reliability.down[0].meanProbability,0);
 for(const [i,fold] of first.folds.entries()){
  assert.equal(Date.parse(fold.testFrom)-Date.parse(fold.trainThrough),(walkForward.embargoBars+1)*STEP_5M);
  if(i)assert.ok(fold.testFrom>first.folds[i-1].testThrough);
 }
 bars[499].close=bars[499].open-0.5;
 assert.deepEqual(evaluatePredictiveBaseline(bars).walkForward,walkForward);
 assert.equal(evaluatePredictiveBaseline(bars,{minSamples:500}).walkForward.horizons[0].brier,null);
});


test('market context uses completed lookbacks without bridging gaps and compares matched samples',()=>{
 const bars=Array.from({length:500},(_,i)=>makeBar(i,{open:100+i,high:102+i,low:99+i,close:101+i}));
 const report=evaluatePredictiveBaseline(bars);
 assert.equal(report.marketContext.latest.trend,'up');
 assert.equal(report.marketContext.latest.volumeRatio,1);
 assert.equal(report.marketContext.latest.completedAt,new Date(START+500*STEP_5M).toISOString());
 const trend=report.walkForward.horizons[0].marketContext.trend;
 assert.ok(trend.scoredN>20);
 assert.deepEqual(trend.brier,{context:0,pattern:0});

 const opening=bars.slice(0,4);
 opening[3]={...opening[3],volume:2000};
 const short=evaluatePredictiveBaseline(opening).marketContext.latest;
 assert.equal(short.session,'openingHour');
 assert.equal(short.relativeVolume,'high');
 assert.equal(short.volumeRatio,2);
 const gapped=evaluatePredictiveBaseline([opening[0],...opening.slice(2)]).marketContext.latest;
 assert.equal(gapped.trend,null);
 assert.equal(gapped.relativeVolume,null);
});
