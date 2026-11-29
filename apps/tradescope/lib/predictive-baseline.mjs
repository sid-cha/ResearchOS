/**
 * Pure backend statistical baseline for next 1-5 completed candle outcomes.
 * Refactored from PR #21 to separate domain logic from browser rendering,
 * enforce uniform pattern-classification precedence, report Wilson 95% CIs,
 * compare against unconditional baselines, and enforce chronological splits.
 */
import {normalizeIntradayBars} from './intraday-chart.mjs';

export const PREDICTIVE_INTERVALS=Object.freeze({'1Min':60000,'5Min':300000});
export const PREDICTIVE_MODEL_VERSION='predictive-baseline-v1';
export const DEFAULT_NEUTRAL_BAND_BPS=5;
export const DEFAULT_MIN_SAMPLES=20;

const SYMBOLS=new Set(['NVDA','AAPL','MSFT','TSLA','SPY','AMD','QQQ','META','AMZN','PLTR']);
const fail=(message,status=400)=>Object.assign(new Error(message),{status});

export function isContiguousBar(prev,curr,stepMs){
 if(!prev||!curr||!Number.isFinite(stepMs)||stepMs<=0)return false;
 const tPrev=Date.parse(prev.time),tCurr=Date.parse(curr.time);
 return Number.isFinite(tPrev)&&Number.isFinite(tCurr)&&(tCurr-tPrev)===stepMs;
}

/**
 * Uniform candle pattern classifier with identical precedence for every bar:
 * 1) Contiguous 2-bar engulfing (Bullish / Bearish engulfing)
 * 2) Single-bar geometry (Doji, Hammer-shaped, Shooting-star-shaped, Up/Down candle)
 */
export function classifyCandlePattern(bars,index,stepMs){
 if(!Array.isArray(bars)||index<0||index>=bars.length)return null;
 const curr=bars[index];
 if(!curr||![curr.open,curr.high,curr.low,curr.close].every(Number.isFinite))return null;
 const prev=index>0?bars[index-1]:null;
 if(prev&&[prev.open,prev.high,prev.low,prev.close].every(Number.isFinite)&&isContiguousBar(prev,curr,stepMs)){
  if(prev.close<prev.open&&curr.close>curr.open&&curr.open<=prev.close&&curr.close>=prev.open)return 'Bullish engulfing';
  if(prev.close>prev.open&&curr.close<curr.open&&curr.open>=prev.close&&curr.close<=prev.open)return 'Bearish engulfing';
 }
 const range=curr.high-curr.low,body=Math.abs(curr.close-curr.open);
 if(range===0||body<=range*0.1)return 'Doji';
 if(Math.min(curr.open,curr.close)-curr.low>=2*body&&curr.high-Math.max(curr.open,curr.close)<=body)return 'Hammer-shaped';
 if(curr.high-Math.max(curr.open,curr.close)>=2*body&&Math.min(curr.open,curr.close)-curr.low<=body)return 'Shooting-star-shaped';
 return curr.close>curr.open?'Up candle':'Down candle';
}

export function wilsonInterval(successes,total,z=1.96){
 if(!Number.isInteger(total)||total<=0||!Number.isInteger(successes)||successes<0||successes>total)return null;
 const p=successes/total,z2=z*z,denom=1+z2/total;
 const center=(p+z2/(2*total))/denom;
 const half=(z*Math.sqrt((p*(1-p)+z2/(4*total))/total))/denom;
 return {low:Math.max(0,Number((center-half).toFixed(4))),high:Math.min(1,Number((center+half).toFixed(4)))};
}

function summarizeReturns(returns,bandRatio){
 const n=returns.length;
 let up=0,down=0;
 for(const r of returns){
  if(r>bandRatio)up++;
  else if(r<-bandRatio)down++;
 }
 const neutral=n-up-down;
 return {n,up,down,neutral,
  upRate:n>0?Number((up/n).toFixed(4)):null,
  downRate:n>0?Number((down/n).toFixed(4)):null,
  neutralRate:n>0?Number((neutral/n).toFixed(4)):null,
  upCi95:wilsonInterval(up,n),
  downCi95:wilsonInterval(down,n)};
}

function collectHorizonReturns(bars,stepMs,horizon,targetPattern,startIndex=1,endLimit=bars.length-1){
 const matched=[],unconditional=[];
 // Matched non-overlapping windows (excluding current observation >= endLimit)
 for(let i=startIndex;i+horizon<endLimit;){
  const a=bars[i-1],b=bars[i];
  if(!isContiguousBar(a,b,stepMs)){i++;continue;}
  let allContiguous=true;
  for(let j=0;j<horizon;j++){
   if(!isContiguousBar(bars[i+j],bars[i+j+1],stepMs)){allContiguous=false;break;}
  }
  if(!allContiguous){i++;continue;}
  if(classifyCandlePattern(bars,i,stepMs)===targetPattern){
   matched.push(bars[i+horizon].close/b.close-1);
   i+=horizon+2;
  }else{
   i++;
  }
 }
 // Unconditional non-overlapping baseline over the same eligible range
 for(let i=startIndex;i+horizon<endLimit;){
  if(!isContiguousBar(bars[i-1],bars[i],stepMs)){i++;continue;}
  let allContiguous=true;
  for(let j=0;j<horizon;j++){
   if(!isContiguousBar(bars[i+j],bars[i+j+1],stepMs)){allContiguous=false;break;}
  }
  if(!allContiguous){i++;continue;}
  unconditional.push(bars[i+horizon].close/bars[i].close-1);
  i+=horizon+1;
 }
 return {matched,unconditional};
}

export function evaluatePredictiveBaseline(bars,{symbol=null,interval='5Min',feedScope='single-venue IEX',
 neutralBandBps=DEFAULT_NEUTRAL_BAND_BPS,minSamples=DEFAULT_MIN_SAMPLES,maxHorizons=5}={}){
 const stepMs=PREDICTIVE_INTERVALS[interval];
 if(!stepMs){
  return {schemaVersion:1,modelVersion:PREDICTIVE_MODEL_VERSION,symbol,interval,feedScope,
   abstained:true,abstentionReason:'Predictive baseline only supports 1Min and 5Min completed bars.',
   featureAsOf:null,latestPattern:null,neutralBandBps,minSamples,
   coverage:{totalBars:Array.isArray(bars)?bars.length:0,contiguousPairs:0,discontinuities:0},
   horizons:[],walkForward:{abstained:true,abstentionReason:'Unsupported interval',horizons:[]},
   limitations:['Only 1Min and 5Min completed bars are evaluated.']};
 }
 if(!Array.isArray(bars)||bars.length<2){
  return {schemaVersion:1,modelVersion:PREDICTIVE_MODEL_VERSION,symbol,interval,feedScope,
   abstained:true,abstentionReason:'Insufficient completed bars to classify latest candle pattern.',
   featureAsOf:Array.isArray(bars)&&bars.length?bars.at(-1).time:null,latestPattern:null,neutralBandBps,minSamples,
   coverage:{totalBars:Array.isArray(bars)?bars.length:0,contiguousPairs:0,discontinuities:0},
   horizons:[],walkForward:{abstained:true,abstentionReason:'Insufficient bars',horizons:[]},
   limitations:['At least 2 completed bars are required.']};
 }

 let contiguousPairs=0;
 for(let i=1;i<bars.length;i++){
  if(isContiguousBar(bars[i-1],bars[i],stepMs))contiguousPairs++;
 }
 const discontinuities=(bars.length-1)-contiguousPairs;
 const latestPattern=classifyCandlePattern(bars,bars.length-1,stepMs);
 const featureAsOf=bars.at(-1).time;
 const bandRatio=neutralBandBps/10000;

 const horizons=[];
 for(let h=1;h<=maxHorizons;h++){
  const {matched,unconditional}=collectHorizonReturns(bars,stepMs,h,latestPattern,1,bars.length-1);
  const cond=summarizeReturns(matched,bandRatio);
  const base=summarizeReturns(unconditional,bandRatio);
  const abstained=cond.n<minSamples;
  horizons.push({horizon:h,label:`T+${h}`,...cond,abstained,
   abstentionReason:abstained?`Fewer than ${minSamples} non-overlapping contiguous observations (${cond.n}/${minSamples}).`:null,
   unconditional:{n:base.n,upRate:base.upRate,downRate:base.downRate,neutralRate:base.neutralRate}});
 }

 // Chronological walk-forward split with embargo to prevent target overlap leakage
 const splitIndex=Math.floor((bars.length-1)/2);
 const embargo=maxHorizons+1;
 const wfHorizons=[];
 let anyWfReady=false;
 if(splitIndex>2&&splitIndex+embargo+2<bars.length-1){
  for(let h=1;h<=maxHorizons;h++){
   const train=collectHorizonReturns(bars,stepMs,h,latestPattern,1,splitIndex);
   const test=collectHorizonReturns(bars,stepMs,h,latestPattern,splitIndex+embargo,bars.length-1);
   const trainSummary=summarizeReturns(train.matched,bandRatio);
   const testSummary=summarizeReturns(test.matched,bandRatio);
   const wfAbstained=trainSummary.n<minSamples||testSummary.n<minSamples;
   if(!wfAbstained)anyWfReady=true;
   wfHorizons.push({horizon:h,label:`T+${h}`,
    trainN:trainSummary.n,trainUpRate:trainSummary.upRate,
    testN:testSummary.n,testUpRate:testSummary.upRate,
    abstained:wfAbstained});
  }
 }

 const allAbstained=horizons.every(h=>h.abstained);
 return {schemaVersion:1,modelVersion:PREDICTIVE_MODEL_VERSION,symbol,interval,feedScope,
  abstained:allAbstained,
  abstentionReason:allAbstained?`All horizons have fewer than ${minSamples} non-overlapping observations.`:null,
  featureAsOf,latestPattern,neutralBandBps,minSamples,
  coverage:{totalBars:bars.length,contiguousPairs,discontinuities},
  horizons,
  walkForward:{
   abstained:!anyWfReady,
   abstentionReason:anyWfReady?null:`Insufficient chronological split samples (need >= ${minSamples} in both train and purged test windows).`,
   embargoBars:embargo,
   horizons:wfHorizons
  },
  limitations:[
   'Single-venue IEX historical sample only; not a calibrated forecast or live signal.',
   'No bid/ask, executed order flow, futures, or options inputs in this baseline.',
   'No transaction costs, slippage, or cross-venue consolidation.'
  ]};
}

export function createPredictiveBaselineApi({sources,now=Date.now,evaluate=null}={}){
 if(typeof sources?.intradayBars!=='function')throw new TypeError('Predictive baseline API requires a bounded intraday source adapter');
 return async(req,res,url)=>{
  if(url.pathname!=='/api/research/predictive')return false;
  const reply=(status,data)=>{if(!res.writableEnded){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}};
  try{
   if(req.method!=='GET')throw fail('Method not allowed',405);
   const symbol=url.searchParams.get('symbol')||'',interval=url.searchParams.get('interval')||'5Min';
   if(!SYMBOLS.has(symbol)||!Object.hasOwn(PREDICTIVE_INTERVALS,interval))throw fail('Choose supported security and 1Min or 5Min interval');
   const source=await sources.intradayBars(symbol,{interval,days:7,feed:'iex'});
   const normalized=normalizeIntradayBars(source,{symbol,interval,now:now()});
   if(typeof evaluate==='function'){
    const evaluated=await evaluate(normalized.bars,{symbol,interval,feedScope:'single-venue IEX'});
    const payload=evaluated?.result?{...evaluated.result,engine:evaluated.engine}:{...evaluated,engine:'custom'};
    reply(200,payload);
   }else{
    reply(200,{...normalized.predictiveResearch,engine:'js-reference'});
   }
  }catch(error){
   const status=[400,405,429,503,504].includes(error?.status)?error.status:502;
   reply(status,{error:status===502?'Predictive baseline unavailable; check source configuration, entitlement and coverage.':error.message});
  }
  return true;
 };
}
