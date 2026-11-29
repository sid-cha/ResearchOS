import {once} from 'node:events';
import {createServer} from 'node:http';
import {arch,availableParallelism,cpus,platform} from 'node:os';
import {performance} from 'node:perf_hooks';
import {createIntradayResearch} from '../lib/intraday-chart.mjs';
import {createPredictiveBaselineApi} from '../lib/predictive-baseline.mjs';
import {evaluateWithQuantCore} from '../lib/quant-core-adapter.mjs';

function summarize(times){
 const sorted=times.toSorted((a,b)=>a-b);
 const percentile=p=>Number(sorted[Math.ceil(p*sorted.length)-1].toFixed(2));
 return {p50Ms:percentile(0.5),p95Ms:percentile(0.95),
  serialRequestsPerSecond:Number((1000*times.length/times.reduce((a,b)=>a+b,0)).toFixed(2))};
}

const barsN=Number(process.argv[2]??1000),iterations=Number(process.argv[3]??20);
if(!Number.isInteger(barsN)||barsN<60||barsN>4000||!Number.isInteger(iterations)||iterations<1||iterations>100){
 throw new Error('Usage: benchmark-predictive.mjs [bars 60–4000] [iterations 1–100]');
}
const bars=Array.from({length:barsN},(_,i)=>{
 const o=100+(i%17)*0.05,c=o+(i%3===0?-0.18:0.24);
 const t=Date.UTC(2026,10,2,14,30)+Math.floor(i/78)*86400000+(i%78)*300000;
 return {t:new Date(t).toISOString(),o,h:Math.max(o,c)+0.05,l:Math.min(o,c)-0.05,c,v:900+i%101};
});
const servers=[];
try{
 const modes=[];
 for(const enableNative of [false,true]){
  const engine=enableNative?'quant-core-cpp':'js-reference';
  let clock=Date.parse(bars.at(-1).t)+300000;
  const loadIntraday=createIntradayResearch({
   now:()=>clock,
   sources:{async intradayBars(){return {source:'ALPACA_IEX',feed:'iex',interval:'5Min',bars};}},
   evaluate:(sample,options)=>evaluateWithQuantCore(sample,{...options,enableNative})
  });
  const api=createPredictiveBaselineApi({loadIntraday});
  const server=createServer((req,res)=>void api(req,res,new URL(req.url,'http://localhost')));
  servers.push(server);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/api/research/predictive?symbol=SPY&interval=5Min';
  modes.push({engine,cold:[],warm:[],async request(miss){
   if(miss)clock+=46000;
   const start=performance.now();
   const response=await fetch(url);
   const result=await response.json();
   const duration=performance.now()-start;
   if(response.status!==200||result.engine!==engine||result.coverage.totalBars!==barsN){
    throw new Error('Benchmark requires '+engine+' and a complete fixture. Build the native CLI or set QUANT_CORE_CLI_PATH.');
   }
   return duration;
  }});
 }
 for(const mode of modes){
  for(let i=0;i<3;i++){
   await mode.request(true);
   await mode.request(false);
  }
 }
 for(let i=0;i<iterations;i++){
  const order=i%2===0?modes:modes.toReversed();
  for(const mode of order){
   mode.cold.push(await mode.request(true));
   mode.warm.push(await mode.request(false));
  }
 }
 console.log(JSON.stringify({
  workload:'Loopback predictive HTTP API with synthetic 5Min bars',
  node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model,logicalConcurrency:availableParallelism(),
  bars:barsN,iterationsPerMode:iterations,warmupPairsPerMode:3,
  modes:modes.map(({engine,cold,warm})=>({engine,cacheMiss:summarize(cold),cacheHit:summarize(warm)}))
 },null,2));
}finally{
 for(const server of servers)server.close();
}
