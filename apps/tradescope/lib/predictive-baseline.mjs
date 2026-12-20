/**
 * Pure backend statistical baseline for next 1-5 completed candle outcomes.
 * Refactored from PR #21 to separate domain logic from browser rendering,
 * enforce uniform pattern-classification precedence, report Wilson 95% CIs,
 * compare against unconditional baselines, and enforce chronological splits.
 */
import {createIntradayResearch} from './intraday-chart.mjs';
import {buildMarketContexts,CONTEXT_FEATURES,CONTEXT_LOOKBACK_BARS} from './predictive-market-context.mjs';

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

// The label is known only when the last bar of its forward window closes.
function outcomeClass(change,bandRatio){
 return change>bandRatio?0:change<-bandRatio?1:2;
}

function evaluateWalkForward(bars,stepMs,maxHorizons,bandRatio,minSamples,{volatilityScaled=false,contexts=null}={}){
 const momentumLookbackBars=CONTEXT_LOOKBACK_BARS;
 const classes=['up','down','neutral'];
 const calibrationBinCount=5;
 const embargoBars=maxHorizons+momentumLookbackBars;
 const end=bars.length-1;
 const midpoint=Math.floor(end/2);
 const folds=Array.from({length:3},(_,i)=>{
  const boundary=midpoint+Math.floor((end-midpoint)*i/3);
  return {boundary,start:boundary+embargoBars,end:midpoint+Math.floor((end-midpoint)*(i+1)/3)};
 }).filter(fold=>fold.boundary>1&&fold.start<fold.end);
 const horizons=[];
 for(let horizon=1;horizon<=maxHorizons;horizon++){
  const observations=[];
  let contiguous=0;
  for(let j=1;j<end;j++){
   contiguous=isContiguousBar(bars[j-1],bars[j],stepMs)?contiguous+1:0;
   if(contiguous<=horizon)continue;
   const index=j-horizon;
   const hasLookback=contiguous>=horizon+momentumLookbackBars;
   let meanAbsoluteReturn=null;
   if(hasLookback){
    let total=0;
    for(let k=index-momentumLookbackBars+1;k<=index;k++){
     total+=Math.abs(bars[k].close/bars[k-1].close-1);
    }
    meanAbsoluteReturn=total/momentumLookbackBars;
   }
   observations.push({
    index,labelEnd:j,
    pattern:classifyCandlePattern(bars,index,stepMs),
    forwardReturn:bars[j].close/bars[index].close-1,
    priorReturn:bars[index].close/bars[index-1].close-1,
    meanAbsoluteReturn,
    momentumReturn:hasLookback
     ?(bars[index].close/bars[index-momentumLookbackBars].close)**(1/momentumLookbackBars)-1
     :null
   });
  }

  let eligibleN=0,scoredN=0,neutralN=0;
  const loss={pattern:0,unconditional:0,persistence:0,momentum:0};
  const calibration=classes.map(()=>Array.from({length:calibrationBinCount},()=>({
   n:0,probabilitySum:0,observed:0
  })));
  const foldResults=[];
  const contextResults=contexts?Object.fromEntries(CONTEXT_FEATURES.map(feature=>[
   feature,{scoredN:0,contextLoss:0,patternLoss:0}
  ])):null;
  const regimes={
   lowerVolatility:{eligibleN:0,scoredN:0,patternLoss:0,unconditionalLoss:0},
   higherVolatility:{eligibleN:0,scoredN:0,patternLoss:0,unconditionalLoss:0}
  };
  for(const fold of folds){
   const unconditional=[0,0,0],byPattern=new Map();
   const byContext=new Map();
   const trainingRows=[],trainingVolatility=[];
   let nextIndex=1;
   for(const row of observations){
    if(row.labelEnd>=fold.boundary)break;
    if(row.index<nextIndex)continue;
    trainingRows.push(row);
    if(row.meanAbsoluteReturn!==null)trainingVolatility.push(row.meanAbsoluteReturn);
    nextIndex=row.labelEnd+2;
   }

   trainingVolatility.sort((a,b)=>a-b);
   const middle=Math.floor(trainingVolatility.length/2);
   const volatilityThreshold=trainingVolatility.length
    ?(trainingVolatility[middle]+trainingVolatility[Math.floor((trainingVolatility.length-1)/2)])/2
    :null;
   // Fit one threshold per horizon and fold using earlier observations only.
   const foldBand=volatilityScaled
    ?(volatilityThreshold===null?null:Math.max(bandRatio,volatilityThreshold*Math.sqrt(horizon)))
    :bandRatio;
   const trainN=trainingRows.length;
   if(foldBand!==null){
    for(const row of trainingRows){
     const outcome=outcomeClass(row.forwardReturn,foldBand);
     const counts=byPattern.get(row.pattern)||[0,0,0];
     counts[outcome]++;
     byPattern.set(row.pattern,counts);
     unconditional[outcome]++;
     if(contextResults){
      for(const feature of CONTEXT_FEATURES){
       const value=contexts[row.index]?.[feature];
       if(value==null)continue;
       const key=JSON.stringify([row.pattern,feature,value]);
       const contextCounts=byContext.get(key)||[0,0,0];
       contextCounts[outcome]++;
       byContext.set(key,contextCounts);
      }
     }
    }
   }
   let foldEligibleN=0,foldScoredN=0;
   nextIndex=fold.start;
   for(const row of observations){
    if(row.labelEnd>=fold.end)break;
    if(row.index<nextIndex||row.momentumReturn===null)continue;
    nextIndex=row.labelEnd+momentumLookbackBars+1;
    foldEligibleN++;
    const regime=volatilityThreshold===null?null:row.meanAbsoluteReturn>volatilityThreshold
     ?regimes.higherVolatility:regimes.lowerVolatility;
    if(regime)regime.eligibleN++;
    const counts=byPattern.get(row.pattern);
    const patternN=counts?.reduce((sum,count)=>sum+count,0)??0;
    if(patternN<minSamples)continue;
    const outcome=outcomeClass(row.forwardReturn,foldBand);
    const persistence=outcomeClass(row.priorReturn,volatilityScaled?foldBand/horizon:foldBand);
    const momentum=outcomeClass(row.momentumReturn,volatilityScaled?foldBand/horizon:foldBand);
    neutralN+=Number(outcome===2);
    foldScoredN++;
    if(regime)regime.scoredN++;
    for(let k=0;k<3;k++){
     const actual=Number(k===outcome);
     const probability=counts[k]/patternN;
     const patternLoss=(probability-actual)**2;
     const unconditionalLoss=(unconditional[k]/trainN-actual)**2;
     loss.pattern+=patternLoss;
     loss.unconditional+=unconditionalLoss;
     if(regime){
      regime.patternLoss+=patternLoss;
      regime.unconditionalLoss+=unconditionalLoss;
     }
     const binIndex=Math.min(calibrationBinCount-1,Math.floor(probability*calibrationBinCount));
     const bin=calibration[k][binIndex];
     bin.n++;
     bin.probabilitySum+=probability;
     bin.observed+=actual;
     loss.persistence+=(Number(k===persistence)-actual)**2;
     loss.momentum+=(Number(k===momentum)-actual)**2;
    }
    if(contextResults){
     for(const feature of CONTEXT_FEATURES){
      const value=contexts[row.index]?.[feature];
      const contextCounts=value==null?null:byContext.get(JSON.stringify([row.pattern,feature,value]));
      const support=contextCounts?.reduce((sum,count)=>sum+count,0)??0;
      if(support<minSamples)continue;
      const result=contextResults[feature];
      result.scoredN++;
      for(let k=0;k<3;k++){
       const actual=Number(k===outcome);
       result.contextLoss+=(contextCounts[k]/support-actual)**2;
       result.patternLoss+=(counts[k]/patternN-actual)**2;
      }
     }
    }
   }
   eligibleN+=foldEligibleN;
   scoredN+=foldScoredN;
   foldResults.push({trainThrough:bars[fold.boundary-1].time,testFrom:bars[fold.start].time,
    testThrough:bars[fold.end-1].time,volatilityThreshold,neutralBandBps:foldBand===null?null:foldBand*10000,trainN,eligibleN:foldEligibleN,scoredN:foldScoredN});
  }

  const abstained=scoredN<minSamples;
  const brier=abstained?null:Object.fromEntries(Object.entries(loss).map(
   ([model,total])=>[model,Number((total/scoredN).toFixed(4))]
  ));
  const reliability=abstained?null:Object.fromEntries(classes.map((label,k)=>[
   label,calibration[k].flatMap(({n,probabilitySum,observed},i)=>n?[{
    lower:i/calibrationBinCount,upper:(i+1)/calibrationBinCount,n,
    meanProbability:Number((probabilitySum/n).toFixed(4)),
    observedRate:Number((observed/n).toFixed(4)),observedCi95:wilsonInterval(observed,n)
   }]:[])
  ]));
  const volatilityRegimes=Object.fromEntries(Object.entries(regimes).map(
   ([name,{eligibleN,scoredN,patternLoss,unconditionalLoss}])=>[name,{eligibleN,scoredN,
    brier:scoredN<minSamples?null:{
     pattern:Number((patternLoss/scoredN).toFixed(4)),
     unconditional:Number((unconditionalLoss/scoredN).toFixed(4))
    }}]
  ));
  const marketContext=contextResults?Object.fromEntries(Object.entries(contextResults).map(
   ([feature,{scoredN:matchedN,contextLoss,patternLoss}])=>[feature,{
    scoredN:matchedN,coverage:eligibleN?Number((matchedN/eligibleN).toFixed(4)):null,
    brier:matchedN<minSamples?null:{
     context:Number((contextLoss/matchedN).toFixed(4)),pattern:Number((patternLoss/matchedN).toFixed(4))
    }
   }]
  )):null;
  horizons.push({horizon,label:`T+${horizon}`,eligibleN,scoredN,
   coverage:eligibleN?Number((scoredN/eligibleN).toFixed(4)):null,abstained,observedNeutralRate:abstained?null:Number((neutralN/scoredN).toFixed(4)),
   brier,reliability,volatilityRegimes,...(marketContext?{marketContext}:{}),folds:foldResults});
 }
 const abstained=horizons.every(h=>h.abstained);
 return {method:'expanding-window-v2',neutralBandMethod:volatilityScaled?'training-volatility-scaled':'fixed',abstained,
  abstentionReason:abstained?`Fewer than ${minSamples} scoreable out-of-sample observations at every horizon.`:null,
  embargoBars,momentumLookbackBars,foldCount:folds.length,horizons};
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

 // Reject non-chronological input rather than letting input order influence folds.
 if(bars.some((bar,i)=>!Number.isFinite(Date.parse(bar?.time))||(i>0&&Date.parse(bar.time)<=Date.parse(bars[i-1].time)))){
  return {schemaVersion:1,modelVersion:PREDICTIVE_MODEL_VERSION,symbol,interval,feedScope,
   abstained:true,abstentionReason:'Completed bars must have strictly increasing timestamps.',
   featureAsOf:null,latestPattern:null,neutralBandBps,minSamples,
   coverage:{totalBars:bars.length,contiguousPairs:0,discontinuities:0},horizons:[],
   walkForward:{abstained:true,abstentionReason:'Non-chronological input',horizons:[]},
   limitations:['Rejects duplicate or reversed timestamps before model fitting.']};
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

 const contexts=buildMarketContexts(bars,stepMs,bandRatio);
 const walkForward=evaluateWalkForward(bars,stepMs,maxHorizons,bandRatio,minSamples,{contexts});

 const allAbstained=horizons.every(h=>h.abstained);
 return {schemaVersion:1,modelVersion:PREDICTIVE_MODEL_VERSION,symbol,interval,feedScope,
  abstained:allAbstained,
  abstentionReason:allAbstained?`All horizons have fewer than ${minSamples} non-overlapping observations.`:null,
  featureAsOf,latestPattern,neutralBandBps,minSamples,
  coverage:{totalBars:bars.length,contiguousPairs,discontinuities},
  horizons,
  marketContext:{method:'ohlcv-context-v1',lookbackBars:CONTEXT_LOOKBACK_BARS,
   sessionBasis:'US Eastern time-of-day buckets; exchange closures and early closes are not inferred.',
   latest:contexts.at(-1)},
  walkForward:{...walkForward,volatilityScaled:evaluateWalkForward(bars,stepMs,maxHorizons,bandRatio,minSamples,{volatilityScaled:true})},
  limitations:[
   'Single-venue IEX historical sample only; not a calibrated forecast or live signal.',
   'No bid/ask, executed order flow, futures, or options inputs in this baseline.',
   'No transaction costs, slippage, or cross-venue consolidation.'
  ]};
}

export function createPredictiveBaselineApi({sources,now=Date.now,evaluate=null,
 loadIntraday=createIntradayResearch({sources,now,evaluate})}={}){
 return async(req,res,url)=>{
  if(url.pathname!=='/api/research/predictive')return false;
  const reply=(status,data)=>{if(!res.writableEnded){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}};
  try{
   if(req.method!=='GET')throw fail('Method not allowed',405);
   const symbol=url.searchParams.get('symbol')||'',interval=url.searchParams.get('interval')||'5Min';
   if(!SYMBOLS.has(symbol)||!Object.hasOwn(PREDICTIVE_INTERVALS,interval))throw fail('Choose supported security and 1Min or 5Min interval');
   const {predictiveResearch}=await loadIntraday(symbol,interval);
   reply(200,predictiveResearch);
  }catch(error){
   const status=[400,405,429,503,504].includes(error?.status)?error.status:502;
   reply(status,{error:status===502?'Predictive baseline unavailable; check source configuration, entitlement and coverage.':error.message});
  }
  return true;
 };
}
