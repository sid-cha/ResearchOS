/* Completed-session candlesticks for the local TradeScope Monitor.
 * No external chart dependency, licensed price proxy, fake tick candles, or forecasts.
 * Demo mode retains the original explicitly synthetic replay plot.
 */
(() => {
 'use strict';
 const box=document.getElementById('marketChart');
 const meta=document.getElementById('chartHistoryMeta');
 const readWindow=document.getElementById('chartDayWindow');
 const refresh=document.getElementById('chartHistoryRefresh');
 const intervalControl=document.getElementById('chartInterval');
 const dayWindowWrap=document.getElementById('chartDayWindowWrap');
 const scope=document.getElementById('chartSourceScope');
 const timeframe=()=>['1Min','5Min','15Min','1Hour'].includes(intervalControl?.value)?intervalControl.value:'1Day';
 if(!box||!meta||!readWindow||!refresh)return;
 let context=null,activeKey=null,generation=0,controller=null,shownKey=null;
 const cache=new Map();
 const datePattern=/^\d{4}-\d{2}-\d{2}$/;
 const money=n=>'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const volume=n=>Number(n).toLocaleString('en-US',{notation:'compact',maximumFractionDigits:1});
 const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function validData(value,symbol,sessions){
  const intraday=timeframe()!=='1Day';
  if(value?.schemaVersion!==1||value.symbol!==symbol||value.mode!==(intraday?'HISTORICAL_COMPLETED_INTRADAY_BARS':'HISTORICAL_COMPLETED_DAILY_BARS')
   ||value.source!=='ALPACA_IEX'||value.feed!=='iex'||value.coverage!=='single-venue'
   ||value.interval!==timeframe()||value.includesLivePrice!==false||(!intraday&&value.windowSessions!==sessions)
   ||!Array.isArray(value.bars)||value.bars.length>(intraday?400:sessions))return false;
  let prior='';
  for(const bar of value.bars){
   if(!(intraday?typeof bar.time==='string'&&Number.isFinite(Date.parse(bar.time)):datePattern.test(bar.time))||bar.time<=prior)return false;
   if(![bar.open,bar.high,bar.low,bar.close,bar.volume].every(Number.isFinite)
     ||Math.min(bar.open,bar.high,bar.low,bar.close)<=0||bar.low>Math.min(bar.open,bar.close)
     ||bar.high<Math.max(bar.open,bar.close)||bar.high<bar.low||bar.volume<0)return false;
   prior=bar.time;
  }
  return true;
 }
 function sourceLabel(s){
  if(!s){meta.textContent='No completed IEX daily bars loaded.';return;}
  const last=s.asOf||'unavailable',quality=s.quality||{};
  const intraday=s.interval!=='1Day';
  meta.textContent='HISTORICAL / COMPLETED '+(s.interval==='1Day'?'1D':s.interval)+' IEX BARS · '+s.bars.length+(intraday?' BARS':' SESSIONS')+' · THROUGH '+last+
   ' · SPLIT ADJUSTED · SINGLE VENUE'+(quality.partialHistory||quality.incompleteWindow?' · PARTIAL COVERAGE':'')+
   '. Observed LIVE price above is independent of the historical bar close. No price prediction.';
 }
 function movingAverage(bars,period){
  return bars.map((b,i)=>{
   if(i+1<period)return null;
   const prev=bars.slice(i-period+1,i+1).reduce((sum,row)=>sum+row.close,0)/period;
   return Number.isFinite(prev)?prev:null;
  });
 }

 function predictiveResearch(result){
  const report=result?.predictiveResearch;
  if(!report||!['1Min','5Min'].includes(result.interval))return '';
  const fmtPct=v=>v===null||v===undefined?'—':(100*v).toFixed(1)+'%';
  const fmtCi=(rate,ci)=>rate===null||!ci?'—':fmtPct(rate)+' ('+(100*ci.low).toFixed(0)+'–'+(100*ci.high).toFixed(0)+'%)';
  const rows=(report.horizons||[]).map(h=>
   '<tr><td>'+escapeText(h.label)+'</td><td>'+h.n+'</td><td>'+
   (h.abstained?'—':fmtCi(h.upRate,h.upCi95))+'</td><td>'+
   (h.abstained?'—':fmtCi(h.downRate,h.downCi95))+'</td><td>'+
   (h.abstained?'—':fmtPct(h.neutralRate))+'</td><td>'+
   (h.unconditional?.n?fmtPct(h.unconditional.upRate)+' (n='+h.unconditional.n+')':'—')+'</td></tr>'
  ).join('');
  const cov=report.coverage||{};
  const wf=report.walkForward||{};
  const wfRows=(wf.horizons||[]).filter(h=>h.brier).map(h=>
   '<tr><td>'+escapeText(h.label)+'</td><td>'+h.scoredN+'/'+h.eligibleN+'</td><td>'+
   h.brier.pattern.toFixed(3)+'</td><td>'+h.brier.unconditional.toFixed(3)+'</td><td>'+
   h.brier.persistence.toFixed(3)+'</td><td>'+(h.brier.momentum?.toFixed(3)??'—')+'</td></tr>'
  ).join('');
  const reliabilityRows=(wf.horizons||[]).flatMap(h=>
   Object.entries(h.reliability||{}).flatMap(([outcome,bins])=>bins.map(bin=>
    '<tr><td>'+escapeText(h.label)+'</td><td>'+escapeText(outcome)+'</td><td>'+
    fmtPct(bin.lower)+'–'+fmtPct(bin.upper)+'</td><td>'+escapeText(String(bin.n))+'</td><td>'+
    fmtPct(bin.meanProbability)+'</td><td>'+fmtCi(bin.observedRate,bin.observedCi95)+'</td></tr>'
   ))
  ).join('');
  const scaledRows=(wf.volatilityScaled?.horizons||[]).map((h,i)=>
   '<tr><td>'+escapeText(h.label)+'</td><td>'+escapeText(String(h.scoredN))+'</td><td>'+
   fmtPct(wf.horizons?.[i]?.observedNeutralRate)+'</td><td>'+fmtPct(h.observedNeutralRate)+'</td><td>'+
   h.folds.map(f=>f.neutralBandBps===null?'—':f.neutralBandBps.toFixed(1)).join(' / ')+'</td></tr>'
  ).join('');
  const contextNames={trend:'Trend',relativeVolume:'Relative volume',session:'Session time'};
  const contextRows=(wf.horizons||[]).flatMap(h=>
   Object.entries(h.marketContext||{}).map(([feature,score])=>
    '<tr><td>'+escapeText(h.label)+'</td><td>'+escapeText(contextNames[feature]||feature)+'</td><td>'+
    escapeText(String(score.scoredN))+'</td><td>'+fmtPct(score.coverage)+'</td><td>'+
    (score.brier?.pattern.toFixed(3)??'—')+'</td><td>'+(score.brier?.context.toFixed(3)??'—')+'</td></tr>'
   )
  ).join('');
  const context=report.marketContext?.latest;
  const sessionNames={openingHour:'Opening hour',midSession:'Mid-session',closingHour:'Closing hour',outsideRegularHours:'Outside regular hours'};
  const contextLine=context
   ?'<p>Latest context · trend '+escapeText(context.trend??'unavailable')+' · relative volume '+
    (context.volumeRatio==null?'unavailable':context.volumeRatio.toFixed(2)+'×')+' · '+
    escapeText(sessionNames[context.session]||context.session)+' (ET clock)</p>'
   :'';
  const wfText=wf.abstained
   ?'Walk-forward evaluation withheld ('+escapeText(wf.abstentionReason||'insufficient chronological samples')+')'
   :'Walk-forward evaluation across '+escapeText(String(wf.foldCount||1))+' folds with a '+escapeText(String(wf.embargoBars||0))+'-bar embargo.';
  const patternLine=report.latestPattern
   ?'Latest completed pattern: <strong>'+escapeText(report.latestPattern)+'</strong> · '+escapeText(report.featureAsOf||'')
   :escapeText(report.abstentionReason||'Pattern classification withheld.');
  return '<section class="candle-metrics" style="display:block"><h3>Predictive Intelligence · '+escapeText(report.modelVersion||'baseline')+'</h3>'+
   '<p>'+patternLine+'</p>'+
   '<p>Coverage: '+escapeText(String(cov.totalBars||0))+' bars · '+escapeText(String(cov.contiguousPairs||0))+' contiguous · '+escapeText(String(cov.discontinuities||0))+' gaps. Neutral ±'+escapeText(String(report.neutralBandBps||5))+' bps. Min '+escapeText(String(report.minSamples||20))+' non-overlapping observations per horizon (95% Wilson CI).</p>'+
   (rows?'<table style="width:100%;text-align:left"><thead><tr><th>Horizon</th><th>Samples</th><th>Up (95% CI)</th><th>Down (95% CI)</th><th>Neutral</th><th>Baseline Up</th></tr></thead><tbody>'+rows+'</tbody></table>':'')+
   '<p>'+wfText+'</p>'+
   (wfRows?'<table style="width:100%;text-align:left"><caption>Out-of-sample Brier scores (lower is better)</caption><thead><tr><th>Horizon</th><th>Scored / eligible</th><th>Pattern</th><th>Unconditional</th><th>Persistence</th><th>Momentum</th></tr></thead><tbody>'+wfRows+'</tbody></table>':'')+
   (contextRows?'<details><summary>Point-in-time market context</summary>'+contextLine+
    '<table style="width:100%;text-align:left"><caption>Matched out-of-sample Brier scores (lower is better)</caption>'+
    '<thead><tr><th>Horizon</th><th>Feature</th><th>Scored</th><th>Coverage</th><th>Pattern</th>'+
    '<th>Pattern + feature</th></tr></thead><tbody>'+contextRows+'</tbody></table></details>':contextLine)+
   (scaledRows?'<details><summary>Experimental volatility-scaled neutral band</summary>'+
    '<table style="width:100%;text-align:left"><thead><tr><th>Horizon</th><th>Scored</th><th>Fixed neutral rate</th>'+
    '<th>Scaled neutral rate</th><th>Band by fold (bps)</th></tr></thead><tbody>'+scaledRows+'</tbody></table></details>':'')+
   (reliabilityRows?'<details><summary>Out-of-sample probability reliability</summary>'+
    '<table style="width:100%;text-align:left"><thead><tr><th>Horizon</th><th>Outcome</th><th>Probability bin</th>'+
    '<th>Samples</th><th>Mean probability</th><th>Observed (95% CI)</th></tr></thead><tbody>'+reliabilityRows+'</tbody></table></details>':'')+
   '<p>'+escapeText((report.limitations||[]).join(' '))+'</p></section>';
 }
 function draw(result){
  const bars=result.bars;
  if(!bars.length){
   box.innerHTML='<div class="candle-empty">NO COMPLETED DAILY IEX BARS AVAILABLE FOR THIS SECURITY. CHECK SOURCE ENTITLEMENTS AND PERIOD COVERAGE.</div>';
   sourceLabel(result);return;
  }
  const width=920,height=282,left=12,right=75,top=17,priceBottom=210,volumeTop=223,volumeBottom=252;
  const usable=width-left-right;
  const allHigh=Math.max(...bars.map(b=>b.high)),allLow=Math.min(...bars.map(b=>b.low));
  const spread=Math.max(.01,allHigh-allLow),lo=allLow-spread*.08,hi=allHigh+spread*.08;
  const y=v=>top+(hi-v)/(hi-lo)*(priceBottom-top);
  const x=i=>left+(i+.5)*usable/bars.length;
  const candleWidth=Math.max(1,Math.min(12,usable/bars.length*.63));
  const maxVolume=Math.max(1,...bars.map(b=>b.volume));
  const volumeY=v=>volumeBottom-(v/maxVolume)*(volumeBottom-volumeTop);
  const grid=Array.from({length:5},(_,i)=>{
   const tick=hi-(hi-lo)*i/4,axisY=y(tick);
   return '<line class="candle-grid" x1="'+left+'" x2="'+(width-right)+'" y1="'+axisY.toFixed(2)+'" y2="'+axisY.toFixed(2)+'"/>'+
    '<text class="candle-label" x="'+(width-right+7)+'" y="'+(axisY+3).toFixed(2)+'">'+tick.toFixed(2)+'</text>';
  }).join('');
  const candles=bars.map((b,i)=>{
   const color=b.close>b.open?'candle-up':b.close<b.open?'candle-down':'candle-flat';
   const cx=x(i),bodyTop=Math.min(y(b.open),y(b.close));
   const bodyHeight=Math.max(1.25,Math.abs(y(b.open)-y(b.close))),title=escapeText(b.time+' · Open '+money(b.open)+
    ' · High '+money(b.high)+' · Low '+money(b.low)+' · Close '+money(b.close)+' · IEX volume '+volume(b.volume));
   return '<g class="'+color+'"><title>'+title+'</title>'+
    '<line x1="'+cx.toFixed(2)+'" x2="'+cx.toFixed(2)+'" y1="'+y(b.high).toFixed(2)+'" y2="'+y(b.low).toFixed(2)+'"/>'+
    '<rect class="candle-body" x="'+(cx-candleWidth/2).toFixed(2)+'" y="'+bodyTop.toFixed(2)+'" width="'+candleWidth.toFixed(2)+'" height="'+bodyHeight.toFixed(2)+'"/>'+
    '<rect class="candle-volume" x="'+(cx-candleWidth/2).toFixed(2)+'" y="'+volumeY(b.volume).toFixed(2)+'" width="'+candleWidth.toFixed(2)+'" height="'+(volumeBottom-volumeY(b.volume)).toFixed(2)+'"/></g>';
  }).join('');
  const avg=(period,style)=>{
   const values=movingAverage(bars,period);
   const segments=[];let seq=[];
   for(let i=0;i<values.length;i++){
    if(values[i]===null){if(seq.length>1)segments.push(seq);seq=[];continue;}
    seq.push(x(i).toFixed(2)+','+y(values[i]).toFixed(2));
   }
   if(seq.length>1)segments.push(seq);
   return segments.map(points=>'<polyline class="'+style+'" points="'+points.join(' ')+'"/>').join('');
  };
  const last=bars.at(-1),sma20=movingAverage(bars,20).at(-1),sma50=movingAverage(bars,50).at(-1);
  const last20=bars.slice(-21,-1),avg20=last20.length===20?last20.reduce((sum,b)=>sum+b.volume,0)/20:null;
  const relativeVolume=avg20>0?(last.volume/avg20):null;
  const intraday=result.interval!=='1Day';
  const ticks=[0,.25,.5,.75,1].map(f=>{
   const index=Math.min(bars.length-1,Math.floor(f*(bars.length-1)));
   const label=intraday?new Date(bars[index].time).toLocaleString('en-US',{timeZone:'America/New_York',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):bars[index].time.slice(5);
   return '<text class="candle-label" x="'+x(index).toFixed(2)+'" y="271" text-anchor="middle">'+escapeText(label)+'</text>';
  }).join('');
  box.innerHTML='<svg class="candle-svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+escapeText(result.symbol)+
   ' historical daily IEX candlestick chart with completed sessions, volume, SMA20 and SMA50">'+
   grid+'<line class="candle-divider" x1="'+left+'" y1="217" x2="'+(width-right)+'" y2="217"/>'+
   candles+avg(20,'candle-sma20')+avg(50,'candle-sma50')+ticks+
   '<text class="candle-label" x="12" y="240">VOLUME</text></svg>'+
   '<div class="candle-key">Hollow · up <span>Filled · down</span><span>Gray · unchanged</span></div>'+
   '<div class="candle-metrics">'+
   '<span>LAST COMPLETED '+(intraday?'BAR':'SESSION')+' CLOSE <strong>'+money(last.close)+'</strong></span>'+
   '<span>SMA20 <strong>'+(sma20===null?'UNAVAILABLE':money(sma20))+'</strong></span>'+
   '<span>SMA50 <strong>'+(sma50===null?'UNAVAILABLE':money(sma50))+'</strong></span>'+
   '<span>'+escapeText(intraday?'BAR VOLUME':'DAILY VOLUME')+' <strong>'+volume(last.volume)+'</strong></span>'+
   '<span>REL. BAR VOLUME / PRIOR 20 <strong>'+(relativeVolume===null?'UNAVAILABLE':relativeVolume.toFixed(2)+'×')+'</strong></span>'+
   '</div>'+predictiveResearch(result);
  sourceLabel(result);
 }
 function empty(message){
  box.innerHTML='<div class="candle-empty">'+escapeText(message)+'</div>';
  meta.textContent='Historical completed IEX bars only · no synthetic or inferred candles.';
 }
 async function load({force=false}={}){
  if(!context||context.mode==='DEMO')return;
  const symbol=context.symbol,sessions=Number(readWindow.value)||60,interval=timeframe(),key=symbol+':'+interval+':'+sessions;
  if(dayWindowWrap)dayWindowWrap.hidden=interval!=='1Day';
  if(scope)scope.textContent='IEX '+interval+' · historical / single venue';
  activeKey=key;
  if(!force&&cache.has(key)&&Date.now()-cache.get(key).savedAt<60000){
   if(shownKey!==key){draw(cache.get(key).data);shownKey=key;}
   return;
  }
  controller?.abort();controller=new AbortController();
  const ctl=controller,token=++generation;
  shownKey=null;empty('LOADING COMPLETED '+interval+' IEX BARS FOR '+symbol+'…');
  try{
   const timeout=setTimeout(()=>{ctl.deadlineExpired=true;ctl.abort();},14000);
   let response;
   const endpoint=interval==='1Day'?'/api/chart/daily?'+new URLSearchParams({symbol,sessions:String(sessions)}):'/api/chart/intraday?'+new URLSearchParams({symbol,interval});
   try{response=await fetch(endpoint,{signal:ctl.signal,cache:'no-store'});}
   finally{clearTimeout(timeout);}
   const data=await response.json().catch(()=>({}));
   if(token!==generation||key!==activeKey||ctl.signal.aborted)return;
   if(!response.ok)throw Error(data?.error||'Historical chart source unavailable');
   if(!validData(data,symbol,sessions))throw Error('Provider chart format is incomplete or inconsistent');
   cache.set(key,{data,savedAt:Date.now()});draw(data);shownKey=key;
  }catch(error){
   if(token!==generation||(ctl.signal.aborted&&!ctl.deadlineExpired)||key!==activeKey)return;
   empty('HISTORICAL CHART UNAVAILABLE. '+(error.message||'Check source configuration.')+' LIVE PRICE REMAINS AN OBSERVED TRADE, NOT A DAILY BAR.');
  }finally{if(controller===ctl)controller=null;}
 }
 function render(next){
  context=next;
  if(!next||next.mode==='DEMO'){
   controller?.abort();generation++;shownKey=null;activeKey=null;return;
  }
  const key=next.symbol+':'+timeframe()+':'+readWindow.value;
  if(key===shownKey)return;
  if(key===activeKey&&controller)return;
  void load();
 }
 readWindow.addEventListener('change',()=>{shownKey=null;void load();});
 intervalControl?.addEventListener('change',()=>{shownKey=null;void load();});
 refresh.addEventListener('click',()=>{if(context&&context.mode!=='DEMO')void load({force:true});});
 window.addEventListener('pagehide',()=>{controller?.abort();generation++;});
 window.TradeScopeCandles=Object.freeze({render});
})();
