// Completed minute-bar indicators, with explicit minimum sample sizes.
function emaSeries(values,period){
 if(values.length<period)return [];
 let prev=values.slice(0,period).reduce((a,b)=>a+b,0)/period;
 const result=[prev],alpha=2/(period+1);
 for(const value of values.slice(period)){prev+=alpha*(value-prev);result.push(prev);}
 return result;
}
export function liveIndicators(bars){
 const prices=bars.map(b=>b.close),fast=emaSeries(prices,12),slow=emaSeries(prices,26);
 const macdSeries=slow.map((v,i)=>fast[i+14]-v),signalSeries=emaSeries(macdSeries,9);
 const macd=macdSeries.at(-1)??null,macdSignal=signalSeries.at(-1)??null;
 let rsi14=null,returnZScore=null;
 if(prices.length>=15){
  let gains=0,losses=0;
  for(let i=prices.length-14;i<prices.length;i++){const d=prices[i]-prices[i-1];gains+=Math.max(d,0);losses+=Math.max(-d,0);}
  rsi14=losses===0?(gains===0?50:100):100-100/(1+gains/losses);
 }
 if(prices.length>=22){
  const returns=prices.slice(-22).slice(1).map((p,i)=>p/prices[prices.length-22+i]-1);
  const last=returns.pop(),mean=returns.reduce((s,v)=>s+v,0)/20;
  const sd=Math.sqrt(returns.reduce((s,v)=>s+(v-mean)**2,0)/19);
  if(sd>1e-12)returnZScore=(last-mean)/sd;
 }
 return {ema12:fast.at(-1)??null,ema26:slow.at(-1)??null,rsi14,macd,macdSignal,
  macdHistogram:macdSignal===null?null:macd-macdSignal,returnZScore};
}
export function descriptiveSignals(metrics,relativeVolume){
 const signals=[];
 if(metrics.rsi14!==null&&metrics.rsi14>=70)signals.push('RSI_HIGH');
 if(metrics.rsi14!==null&&metrics.rsi14<=30)signals.push('RSI_LOW');
 if(metrics.macdHistogram!==null&&metrics.macdHistogram!==0)signals.push(metrics.macdHistogram>0?'MACD_ABOVE_SIGNAL':'MACD_BELOW_SIGNAL');
 if(metrics.returnZScore!==null&&Math.abs(metrics.returnZScore)>=3)signals.push('RETURN_ANOMALY');
 if(relativeVolume!==null&&relativeVolume>=2)signals.push('VOLUME_ANOMALY');
 return signals;
}
