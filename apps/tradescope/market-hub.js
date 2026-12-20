/* TradeScope Market Hub — original data-bound research UI.
 * No fabricated quote, chart, fundamental, return or coverage records.
 * Market values come only from same-origin source-labelled APIs.
 */
(()=>{
'use strict';
const el=id=>document.getElementById(id);
const enc=encodeURIComponent;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validNum=x=>typeof x==='number'&&Number.isFinite(x);
const compact=n=>!validNum(n)?'—':new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(n);
const fmt=(n,d=2)=>validNum(n)?new Intl.NumberFormat('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}).format(n):'—';
const money=n=>validNum(n)?'$'+fmt(n,2):'—';
const financialValue=(n,unit)=>!validNum(n)?'—':unit==='USD'?('$'+compact(n)):unit==='USD/share'?money(n):unit==='%'?fmt(n,2)+'%':fmt(n,2);
const pct=n=>!validNum(n)?'—':(n>0?'+':'')+fmt(n,2)+'%';
const tone=n=>!validNum(n)||n===0?'neutral':n<0?'negative':'positive';
const setStatus=s=>el('notice').textContent=s;
const stored=(key,fallback)=>{try{const v=JSON.parse(localStorage.getItem(key));return v??fallback;}catch{return fallback;}};
const persist=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
const DEFAULT_METRICS=['price','revenue','revenueGrowth','netIncome','netMargin','eps','grossProfit','assets','operatingCashFlow'];
const state={catalog:null,instruments:[],symbol:'AAPL',view:'overview',activeWatch:null,
 watchlists:[],comparison:stored('ts-compare-selection-v1',['AAPL','MSFT','NVDA','AMZN','META']),
 layout:stored('ts-market-layout-v1',DEFAULT_METRICS),savedSize:stored('ts-chart-size-v1','S'),latestChart:null};
const seriesColors=Array.from({length:5},(_,i)=>'var(--ts-series-'+(i+1)+')');
const seriesStyles=['','7 3','2 3','9 3 2 3','4 5','10 5','2 6','4 2 1 2','6 4 6 2','1 2'];
const cache=new Map();
const asset=rec=>rec&&rec.last?rec.last.close:null;
const textIf=v=>v==null?'—':String(v);
async function json(route,opts={}){
 const response=await fetch(route,{cache:'no-store',...opts});
 const parsed=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(parsed.error||'Provider unavailable');
 return parsed;
}
const hub=(route)=>json('/api/market-hub/'+route);
const series=(symbols,range)=>hub('series?symbols='+enc(symbols.join(','))+'&range='+enc(range));
const fin=async(symbol)=>{
 const key='fin:'+symbol;if(cache.has(key))return cache.get(key);
 const p=hub('financials?symbol='+enc(symbol));cache.set(key,p);
 try{return await p;}catch(e){cache.delete(key);throw e;}
};
const recent=(rows)=>Array.isArray(rows)?rows.filter(x=>validNum(x?.value)&&x.fiscalEnd).at(-1)||null:null;
const allowed=()=>new Set([...(state.catalog?.equities||[]).map(x=>x.symbol),...state.instruments.map(x=>x.symbol)]);
function plotLines(collection,{height=190,normalized=false}={}){
 const lines=collection.filter(x=>Array.isArray(x.points)&&x.points.length>=2)
  .map(x=>({...x,points:x.points.filter(p=>validNum(p.value)&&typeof p.date==='string').sort((a,b)=>a.date.localeCompare(b.date))}))
  .filter(x=>x.points.length>=2);
 if(!lines.length)return '<div class="empty">Not enough sourced observations to draw a chart.</div>';
 const all=lines.flatMap(x=>x.points.map(p=>p.value));let min=Math.min(...all),max=Math.max(...all);
 if(max===min){min-=Math.max(.5,Math.abs(min)*.02);max+=Math.max(.5,Math.abs(max)*.02);}
 const pad=(max-min)*.075;min-=pad;max+=pad;
 const W=850,H=height,L=49,R=19,T=15,B=31,x0=L,x1=W-R,y0=T,y1=H-B;
 const times=lines.flatMap(x=>x.points.map(p=>Date.parse(p.date+'T00:00:00Z'))).filter(Number.isFinite);
 let lo=Math.min(...times),hi=Math.max(...times);if(lo===hi)hi+=86400000;
 const x=t=>x0+(t-lo)/(hi-lo)*(x1-x0),y=v=>y1-(v-min)/(max-min)*(y1-y0);
 const ticks=[0,1,2,3,4].map(i=>{const yy=y0+(y1-y0)*i/4;const value=max-(max-min)*i/4;
  return '<line class="grid-line" x1="'+x0+'" x2="'+x1+'" y1="'+yy+'" y2="'+yy+'"/>'+
   '<text class="plot-label" x="'+(x0-6)+'" y="'+(yy+3)+'" text-anchor="end">'+esc(normalized?fmt(value,0)+'%':compact(value))+'</text>';
 }).join('');
 const timeLabels=[0,.25,.5,.75,1].map(frac=>{const t=lo+(hi-lo)*frac;
  return '<text class="plot-label" x="'+x(t)+'" y="'+(H-8)+'" text-anchor="middle">'+new Date(t).getUTCFullYear()+
   (hi-lo<370*86400000?' / '+String(new Date(t).getUTCMonth()+1).padStart(2,'0'):'')+'</text>';
 }).join('');
 const paths=lines.map((line,i)=>{
  const color=seriesColors[i%seriesColors.length],dash=seriesStyles[i%seriesStyles.length];
  const points=line.points.map(p=>x(Date.parse(p.date+'T00:00:00Z')).toFixed(2)+','+y(p.value).toFixed(2));
  const d='M'+points.join('L');
  return '<path fill="none" stroke="'+esc(color)+'" stroke-width="'+(lines.length>1?2:2.7)+'" stroke-dasharray="'+(lines.length>1?dash:'')+'" vector-effect="non-scaling-stroke" d="'+d+'"/>';
 }).join('');
 const last=lines[0].points.at(-1),foot=last?last.date:'';
 const legend=lines.length>1?'<div class="plot-legend">'+lines.map((line,i)=>
  '<span><svg viewBox="0 0 28 10" aria-hidden="true"><line x1="0" x2="28" y1="5" y2="5" stroke="'+seriesColors[i%seriesColors.length]+
  '" stroke-width="2" stroke-dasharray="'+seriesStyles[i%seriesStyles.length]+'"/></svg>'+esc(line.name||line.symbol||('Series '+(i+1)))+'</span>'
 ).join('')+'</div>':'';
 return legend+'<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" role="img" aria-label="'+esc(lines.map(x=>x.name||x.symbol||'Series').join(', '))+
  ' historical observed data ending '+esc(foot)+'">'+ticks+timeLabels+paths+'</svg>';
}
function updateCompanyLinks(){
 const nav=window.TradeScopeNavigationModel;
 if(!nav)return;
 const context={symbol:state.symbol};
 el('dashboardCompare').href=nav.destination('compare',context);
 el('compareBack').href=nav.destination('dashboard',context);
 el('financialMetricsLink').href=nav.destination('company',context);
 el('dashboardChain').href='/research-data.html?'+new URLSearchParams(context)+'#options';
 el('dashboardOptions').href=nav.destination('quant-options',context);
 el('compareFactorLab').href=nav.destination('quant-factors',context);
 el('compareVolatilityLab').href=nav.destination('quant-volatility',context);
 el('comparePairsLab').href=nav.destination('quant-pairs',context);
}
function selectSymbol(symbol){
 if(!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol))return;
 if(!allowed().has(symbol)){setStatus(symbol+' is not registered. Use the search dropdown to register it first.');return;}
 state.symbol=symbol;renderTickers();
 const url=new URL(window.location.href);
 url.searchParams.set('symbol',symbol);
 window.history.replaceState(null,'',url.pathname+url.search+url.hash);
 lastRoute=url.search+url.hash;
 updateCompanyLinks();
 document.dispatchEvent(new Event('tradescope:navigation-context'));
 if(['dashboard','financials'].includes(state.view))changeView(state.view);
 else if(state.view==='compare'&&!state.comparison.includes(symbol))addComparison(symbol);
 else changeView('dashboard');
}
function renderTickers(){
 const items=state.instruments.length?state.instruments:state.catalog?.equities||[];
 el('universeCount').textContent=String(items.length);
 el('tickerButtons').innerHTML=items.slice(0,85).map(x=>'<button type="button" data-ticker="'+esc(x.symbol)+'" class="'+
  (x.symbol===state.symbol?'active':'')+'"><span>'+esc(x.symbol)+'</span><small>'+esc((x.name||x.symbol).slice(0,15))+'</small></button>').join('');
}
async function findTickers(input){
 const q=input.trim();if(q.length<2){el('tickerMatches').innerHTML='';return;}
 const locally=state.instruments.filter(x=>(x.symbol+' '+x.name).toLowerCase().includes(q.toLowerCase())).slice(0,10);
 let data=locally;
 try{const results=await json('/api/discovery/search?q='+enc(q)+'&limit=12');
  if(el('tickerSearch').value.trim()!==q)return;
  const merged=new Map(locally.map(x=>[x.symbol,x]));
  for(const item of (results.results||[]))merged.set(item.symbol,item);
  data=[...merged.values()].slice(0,12);
 }catch{}
 const registered=allowed();
 el('tickerMatches').innerHTML=data.length?data.map(x=>'<button type="button" data-search-symbol="'+esc(x.symbol)+'" data-registered="'+
  String(registered.has(x.symbol))+'"><strong>'+esc(x.symbol)+'</strong><small>'+esc(x.name||'Company')+
  (registered.has(x.symbol)?' · Open':' · Register SEC issuer')+'</small></button>').join(''):
 '<div class="micro">No issuer matches found. Search needs the SEC directory connection.</div>';
}
const previewMode=document.querySelector('meta[name="tradescope-iex-transport"]')?.content==='snapshot';
let previewRequest=0;
async function showPreview(){
 const request=++previewRequest;
 const {view,symbol}=state;
 const supportsQuotes=view==='overview'||view==='dashboard';
 el('marketPreview').hidden=false;
 el('previewRefresh').hidden=!supportsQuotes;
 el('previewQuotes').replaceChildren();
 el('previewHeading').textContent=view==='overview'?'Latest IEX snapshots':view==='dashboard'?symbol+' · IEX snapshot':'TradeScope backend required';
 el('previewDescription').textContent=supportsQuotes
  ? 'Single-venue prices for the Preview symbol list. Trade timestamps show when each price was recorded.'
  : 'Open this view on your TradeScope backend for its research data and saved records.';
 if(!supportsQuotes){setStatus('Research data unavailable on this Preview.');return;}
 setStatus('Loading latest IEX snapshots…');
 try{
  const data=await json('/api/live');
  if(request!==previewRequest)return;
  if(data.source!=='ALPACA_IEX'||typeof data.snapshots!=='object'||!data.snapshots)throw Error('IEX snapshot response unavailable.');
  const rows=Object.entries(data.snapshots).filter(([ticker,{trade}])=>
   (view==='overview'||ticker===symbol)&&validNum(trade?.price)&&trade.price>0&&Number.isFinite(Date.parse(trade.time)));
  el('previewQuotes').innerHTML=rows.map(([ticker,{trade}])=>
   '<article><small>'+esc(ticker)+'</small><strong>'+money(trade.price)+'</strong>'+
   '<small><time datetime="'+esc(trade.time)+'">'+esc(new Date(trade.time).toLocaleString())+'</time></small></article>').join('');
  setStatus(rows.length?rows.length+' IEX '+(rows.length===1?'snapshot':'snapshots')+' available.':
   view==='dashboard'?'No IEX trade snapshot for '+symbol+'. See the available symbols in Market Overview.':'No IEX trades returned.');
 }catch(error){
  if(request===previewRequest)setStatus('IEX snapshots unavailable. '+error.message);
 }
}
function changeView(key){
 if(!['overview','dashboard','compare','financials','watchlists','screener','themes','macro'].includes(key))return;
 state.view=key;
 const company=['dashboard','financials','compare'].includes(key);
 el('marketTickerSidebar').hidden=previewMode||!company;
 el('marketWorkspaceTitle').textContent=company?'Company research':'Markets';
 if(window.location?.pathname==='/market-hub.html'&&window.location.hash!=='#'+key){
  const url=new URL(window.location.href);
  url.hash=key;
  if(company)url.searchParams.set('symbol',state.symbol);
  window.history.pushState(null,'',url.pathname+url.search+url.hash);
  lastRoute=url.search+url.hash;
  document.dispatchEvent(new Event('tradescope:navigation-context'));
 }
 updateCompanyLinks();
 document.querySelectorAll('#navTabs [data-view]').forEach(x=>{
  const active=x.dataset.view===key;
  x.classList.toggle('active',active);
  x.setAttribute('aria-pressed',String(active));
 });
 document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',!previewMode&&x.id==='view-'+key));
 if(previewMode){void showPreview();return;}
 el('registerSelectedTicker').hidden=!company||allowed().has(state.symbol);
 if(company&&!allowed().has(state.symbol)){
  const body={dashboard:'dashboardCharts',financials:'financialTable',compare:'compareChart'};
  el(body[key]).replaceChildren();
  el('dashboardSymbol').textContent=el('financialSymbol').textContent=state.symbol;
  el('registerSelectedTicker').textContent='Register '+state.symbol;
  setStatus(state.symbol+' is outside your registered universe. Register it to open its research.');
  return;
 }
 const load={overview, dashboard,compare,financials,watchlists, themes,macro};
 if(key==='compare'&&!state.comparison.includes(state.symbol))state.comparison=[state.symbol,...state.comparison.slice(0,9)];
 if(load[key])void load[key]();
 else if(key==='screener')setStatus('Use Universal Screener for shared saved conditions and results.');
}
function groupRows(group,symLimit=10){
 const items=state.catalog.etfs.filter(x=>x.group===group).slice(0,symLimit);
 return items;
}
function marketRow(item,bar){
 const ret=bar?.returns?.d1,price=asset(bar);
 return '<div class="market-row"><div><strong>'+esc(item.label)+'</strong><small>'+esc(item.symbol)+'</small></div>'+
  '<div class="price">'+(price!=null?money(price):'—')+'</div><div class="price '+tone(ret)+'">'+pct(ret)+'</div></div>';
}
let overviewGeneration=0;
async function overview(){
 const generation=++overviewGeneration;
 setStatus('Loading completed-session market proxies…');
 const groups=['US Equity','US Sectors','Fixed Income','Global Markets','Commodities & Currency'];
 const requests=groups.map(group=>({group,items:groupRows(group,10)}));
 const semiconductor=state.catalog.etfs.find(item=>item.symbol==='SMH');
 if(semiconductor)requests.push({group:'Semiconductors',items:[semiconductor]});
 el('overviewStats').textContent='';
 el('overviewSummary').textContent='';
 el('overviewSectors').textContent='';
 el('overviewGroups').innerHTML='<div class="surface empty">Loading ETF groups…</div>';
 const results=await Promise.allSettled(requests.map(({items})=>series(items.map(item=>item.symbol),'1Y')));
 if(generation!==overviewGeneration||state.view!=='overview')return;
 const all=new Map();
 el('overviewGroups').innerHTML=requests.map(({group,items},i)=>{
  const result=results[i];
  const values=result.status==='fulfilled'?result.value.values:{};
  for(const item of items)if(!all.get(item.symbol)?.bar)all.set(item.symbol,{item,bar:values[item.symbol]});
  const available=items.some(item=>validNum(asset(values[item.symbol])));
  const details=result.status==='rejected'?'<p class="empty">'+esc(result.reason.message)+'</p>':'';
  return '<article class="surface"><h3>'+esc(group)+'<small>'+(available?'IEX · completed sessions':'Unavailable')+
   '</small></h3><div class="market-rows">'+items.map(item=>marketRow(item,values[item.symbol])).join('')+details+'</div></article>';
 }).join('');
 const priority=['SPY','QQQ','DIA','IWM','GLD','SLV','USO','SMH'];
 el('overviewStats').innerHTML=priority.map(symbol=>{
  const {item,bar}=all.get(symbol)||{item:state.catalog.etfs.find(x=>x.symbol===symbol)};
  return '<article><small>'+esc(symbol)+' · '+esc(item?.label||'ETF proxy')+'</small><strong>'+money(asset(bar))+'</strong><em class="'+
   tone(bar?.returns?.d1)+'">'+pct(bar?.returns?.d1)+'</em><small>'+esc(bar?.asOf||'No source data')+'</small></article>';
 }).join('');
 const reported=[...all.values()].filter(({bar})=>validNum(bar?.returns?.d1)&&bar.asOf);
 const session=reported.map(({bar})=>bar.asOf).sort().at(-1);
 const ranked=reported.filter(({bar})=>bar.asOf===session).sort((a,b)=>b.bar.returns.d1-a.bar.returns.d1);
 const gainers=ranked.filter(({bar})=>bar.returns.d1>0);
 const losers=ranked.filter(({bar})=>bar.returns.d1<0).reverse();
 const sectorSymbols=new Set(requests.find(x=>x.group==='US Sectors').items.map(item=>item.symbol));
 el('overviewSectors').innerHTML=[...sectorSymbols].map(symbol=>{
  const {item,bar}=all.get(symbol);
  return '<article><strong>'+esc(symbol)+'</strong> <small>'+esc(item.label)+'</small>'+
   '<div class="'+tone(bar?.returns?.d1)+'">'+pct(bar?.returns?.d1)+'</div></article>';
 }).join('');
 const sectors=gainers.filter(({item})=>sectorSymbols.has(item.symbol));
 const summary=(title,rows,empty)=>'<article class="surface"><h3>'+title+'</h3>'+
  (rows.length?rows.slice(0,4).map(({item,bar})=>marketRow(item,bar)).join(''):'<p class="empty">'+empty+'</p>')+'</article>';
 el('overviewSummary').innerHTML='<article class="surface"><h3>Tracked ETF breadth</h3>'+
  (ranked.length?'<dl class="breadth-counts"><div><dt>Advancing</dt><dd>'+gainers.length+'</dd></div>'+
   '<div><dt>Declining</dt><dd>'+losers.length+'</dd></div><div><dt>Unchanged</dt><dd>'+
   (ranked.length-gainers.length-losers.length)+'</dd></div></dl><p class="micro">'+esc(session)+' · '+ranked.length+
   ' comparable ETF proxies</p>':'<p class="empty">No comparable completed-session returns.</p>')+'</article>'+
  summary('Tracked gainers',gainers,'No advancing proxies with comparable data.')+
  summary('Tracked losers',losers,'No declining proxies with comparable data.')+
  summary('Sector leaders',sectors,'No advancing sectors with comparable data.');
 const available=[...all.values()].filter(({bar})=>validNum(asset(bar))).length;
 const failure=results.find(result=>result.status==='rejected')?.reason?.message;
 const configured=state.catalog.credentials?.marketDataConfigured;
 setStatus(available?'Completed IEX sessions · '+available+' of '+all.size+' tracked proxies have prices.':
  configured===false?'Alpaca market-data credentials are missing from the server. Configure them and restart TradeScope.':
  failure||'No completed-session prices were returned for the tracked proxies.');
}
function card(metric,price,financial){
 const id=metric;let points=[],label=id,unit='',source='',value=null,asOf=null;
 if(id==='price'){
  label='Stock price · completed IEX';points=(price?.bars||[]).map(x=>({date:x.date,value:x.close}));
  const last=price?.last;value=last?.close;asOf=last?.date;unit='USD';source='ALPACA_IEX';
 }else{
  const def=state.catalog.financialMetrics.find(x=>x.id===id);
  label=def?.label||id;unit=def?.unit||'';
  const s=financial?.series?.[id]||[];
  points=s.filter(x=>validNum(x.value)).map(x=>({date:x.fiscalEnd,value:x.value}));const last=s.at(-1);
  value=last?.value;asOf=last?.fiscalEnd;source='SEC_EDGAR_XBRL';
 }
 const shown=id==='price'?money(value):financialValue(value,unit);
 return '<article class="chart-box"><header><h3>'+esc(label)+'</h3><button data-remove="'+esc(id)+
  '" title="Remove chart from layout" aria-label="Remove '+esc(label)+' chart">×</button></header>'+
  '<strong>'+shown+'</strong><small>'+esc(source)+' · '+esc(asOf||'not available')+'</small>'+
  '<div class="plot">'+plotLines([{name:label,points}],{height:170})+'</div></article>';
}
let dashboardGeneration=0;
async function dashboard(){
 const symbol=state.symbol,generation=++dashboardGeneration;
 el('dashboardSymbol').textContent=symbol;
 el('dashboardCharts').className='chart-grid size-'+(el('chartSize').value||'S');
 el('dashboardCharts').innerHTML='<div class="empty">Loading data without synthetic fillers…</div>';
 const range=el('dashboardRange').value;
 const [a,b]=await Promise.allSettled([series([symbol],range),fin(symbol)]);
 if(generation!==dashboardGeneration||symbol!==state.symbol||state.view!=='dashboard')return;
 const data=a.status==='fulfilled'?a.value.values[symbol]:null;
 const facts=b.status==='fulfilled'?b.value:null;
 el('dashboardCharts').innerHTML=state.layout.map(id=>card(id,data,facts)).join('');
 el('dashboardProvenance').textContent='Price: '+(a.status==='fulfilled'?'Alpaca IEX single-venue, completed split-adjusted daily bars.':a.reason.message)+
  ' · Financials: '+(b.status==='fulfilled'?'Annual SEC XBRL observations, filed no later than today.':b.reason.message)+
  ' · Missing records remain unavailable.';
 setStatus('Reusable chart layout; source dates and unavailable metrics are displayed in every card.');
}
async function financials(){
 el('financialSymbol').textContent=state.symbol;
 el('financialTable').innerHTML='<div class="empty">Loading SEC annual XBRL filings…</div>';
 const symbol=state.symbol;
 try{
  const d=await fin(symbol);if(symbol!==state.symbol||state.view!=='financials')return;
  el('financialSource').textContent=esc(d.company||symbol)+' · '+d.source+
   ' · '+d.sourceUrl+' · historical annual periods limited to what SEC reports and filing dates support.';
  const years=[...new Set(Object.values(d.series).flatMap(arr=>arr.map(x=>x.fiscalEnd)))].sort().reverse().slice(0,12);
  const header='<tr><th>Reported metric</th>'+years.map(y=>'<th>'+esc(y)+'</th>').join('')+'</tr>';
  const body=d.metrics.map(metric=>{
   const values=new Map((d.series[metric.id]||[]).map(x=>[x.fiscalEnd,x]));
   return '<tr><td><button type="button" data-finmetric="'+esc(metric.id)+'">'+esc(metric.label)+'</button></td>'+
    years.map(y=>{const val=values.get(y);return '<td title="'+esc(val?.filedAt?'Filed '+val.filedAt+' · '+val.tag:'No compatible filing')+'">'+
     financialValue(val?.value,metric.unit)+'</td>';}).join('')+'</tr>';
  }).join('');
  el('financialTable').innerHTML='<table class="data-table"><thead>'+header+'</thead><tbody>'+body+'</tbody></table>';
  state.latestFinancial=d;renderFinancialDetail('revenue');
  setStatus('Financial statements show SEC filing dates and annual fiscal periods; no analyst consensus or intraday values.');
 }catch(e){if(symbol!==state.symbol||state.view!=='financials')return;el('financialTable').innerHTML='<div class="empty">'+esc(e.message)+'</div>';el('financialSource').textContent='SEC original data unavailable.';}
}
function renderFinancialDetail(metricId){
 const d=state.latestFinancial,metric=d?.metrics?.find(x=>x.id===metricId);if(!metric)return;
 el('financialDetailTitle').textContent=metric.label+' · '+state.symbol+' · annual reported observations';
 el('financialDetailPlot').innerHTML=plotLines([{name:metric.label,points:(d.series[metricId]||[]).filter(x=>validNum(x.value)).map(x=>({date:x.fiscalEnd,value:x.value}))}],{height:205});
}
function addComparison(symbol){
 if(state.comparison.includes(symbol)){setStatus('Already included: '+symbol);return;}
 if(state.comparison.length>=10){setStatus('Compare up to 10 instruments. Remove a symbol first.');return;}
 if(!allowed().has(symbol)){setStatus('Register a supported issuer before comparing '+symbol);return;}
 state.comparison.push(symbol);void compare();
}
function renderCompareControls(){
 el('compareChips').innerHTML=state.comparison.map(s=>'<button type="button" data-compare-remove="'+esc(s)+'">'+esc(s)+' ×</button>').join('');
 const collection=state.instruments.length?state.instruments:state.catalog.equities;
 el('compareAdd').innerHTML='<option value="">Add registered ticker…</option>'+collection.filter(x=>!state.comparison.includes(x.symbol)).
  map(x=>'<option value="'+esc(x.symbol)+'">'+esc(x.symbol)+'</option>').join('');
}
async function compare(){
 renderCompareControls();el('compareChart').innerHTML='<div class="empty">Building a sourced comparison from a shared observation window…</div>';
 if(state.comparison.length<2){el('compareChart').innerHTML='<div class="empty">Select two or more instruments.</div>';return;}
 try{
  const d=await series(state.comparison,el('compareRange').value),raw=state.comparison.map(s=>({symbol:s,bars:d.values[s]?.bars||[]}));
  state.latestComparison={data:d,commonStart:null};
  const present=raw.filter(x=>x.bars.length>1);
  if(present.length<2)throw Error('At least two eligible market histories are required.');
  const commonStart=present.map(x=>x.bars[0].date).sort().at(-1);state.latestComparison.commonStart=commonStart;
  const datasets=present.map(x=>{
   const arr=x.bars.filter(b=>b.date>=commonStart);
   if(arr.length<2)return {name:x.symbol,points:[]};
   const base=arr[0].close;
   return {name:x.symbol,points:arr.map(b=>({date:b.date,value:(b.close/base-1)*100}))};
  });
  const excluded=raw.filter(x=>!present.includes(x)).map(x=>x.symbol);
  el('compareChart').innerHTML=plotLines(datasets,{height:330,normalized:true});
  el('compareSource').textContent='Observed common-start price comparison · '+commonStart+
   ' · IEX single venue · split-adjusted, not dividends/total-return. '+
   (excluded.length?'Missing data: '+excluded.join(', '):'')+(d.hasMore?' Provider pagination is incomplete.':'');
  setStatus('Comparison uses actual available completed-session bar observations, without price interpolation.');
 }catch(e){el('compareChart').innerHTML='<div class="empty">'+esc(e.message)+'</div>';el('compareSource').textContent='Comparison data unavailable.';}
}
function updateRiskWatchlist(){
 const count=state.activeWatch?.symbols.length??0;
 el('riskFromWatchlist').disabled=count<1||count>10;
 const list=state.activeWatch;
 for(const [control,mode] of [['watchStressLab','stress'],['watchFactorLab','factors'],['watchAllocationLab','allocation']]){
  const params=list?new URLSearchParams({watchlistId:list.id}):null;
  el(control).href='/quant-lab.html'+(params?'?'+params:'')+'#'+mode;
 }
}
async function watchlists(){
 updateRiskWatchlist();
 el('savedWatchlists').innerHTML='<div class="empty">Loading local watchlists…</div>';
 try{
  const d=await json('/api/discovery/watchlists');state.watchlists=d.watchlists||[];
  el('savedWatchlists').innerHTML=state.watchlists.length?state.watchlists.map(w=>'<button type="button" data-watch="'+esc(w.id)+
   '" class="'+(state.activeWatch?.id===w.id?'active':'')+'">'+esc(w.name)+
   ' · '+esc(w.symbols.length)+' symbols</button>').join(''):'<div class="empty">No saved lists. Create your first collection.</div>';
 }catch(e){el('savedWatchlists').innerHTML='<div class="empty">'+esc(e.message)+'</div>';}
}
let latestRisk=null;
function clearRisk(){
 latestRisk=null;
 el('riskStatus').textContent='';
 el('riskResult').replaceChildren();
 el('riskDownload').hidden=true;
}
function watchlistToRisk(){
 const symbols=state.activeWatch?.symbols||[];
 if(!symbols.length||symbols.length>10)return;
 const base=Math.floor(10000/symbols.length),extra=10000%symbols.length;
 el('riskHoldings').value=symbols.map((symbol,i)=>symbol+', '+((base+Number(i<extra))/100).toFixed(2)).join('\n');
 clearRisk();
}
async function runRisk(event){
 event.preventDefault();
 clearRisk();
 const status=el('riskStatus'),fields=el('riskFields'),weights={};
 const rows=el('riskHoldings').value.trim().toUpperCase().split(/\r?\n/).filter(row=>row.trim());
 for(const row of rows){
  const match=/^\s*([A-Z][A-Z0-9.-]{0,11})\s*,\s*(\d+(?:\.\d+)?)\s*%?\s*$/.exec(row);
  if(!match||Object.hasOwn(weights,match[1])||Number(match[2])<=0){
   status.textContent='Enter each symbol once, with a positive percentage (for example SPY, 60).';
   return;
  }
  weights[match[1]]=Number(match[2])/100;
 }
 if(!rows.length||rows.length>10||Math.abs(Object.values(weights).reduce((sum,weight)=>sum+weight,0)-1)>1e-9){
  status.textContent='Enter 1–10 symbols with weights totaling 100%.';
  return;
 }
 const benchmarkSymbol=el('riskBenchmark').value.trim().toUpperCase();
 if(benchmarkSymbol&&!Object.hasOwn(weights,benchmarkSymbol)){
  status.textContent='Choose a benchmark from your holdings.';
  return;
 }
 const request={weights,asOf:el('riskAsOf').value,horizon:Number(el('riskHorizon').value),confidence:Number(el('riskConfidence').value),blockLength:Number(el('riskBlockLength').value),
  ...(benchmarkSymbol?{benchmarkSymbol,rollingWindow:Number(el('riskRollingWindow').value)}:{})};
 fields.disabled=true;
 status.textContent='Loading completed sessions and calculating scenario losses…';
 try{
  const report=await json('/api/market-hub/portfolio-risk',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)
  });
  const coverage=report.coverage;
  latestRisk={request,report};
  el('riskDownload').hidden=false;
  status.textContent=report.status==='available'
   ?`${request.horizon}-session horizon · ${request.confidence*100}% confidence · ${report.sampleSessions} aligned return sessions.`
   :'Risk estimates withheld. There are too few contiguous common returns for the selected horizon and confidence.';
  const percent=value=>validNum(value)?fmt(value*100)+'%':'—';
  const metricRow=(title,result)=>'<tr><th scope="row">'+title+'</th><td>'+percent(result?.var)+'</td><td>'+
   percent(result?.expectedShortfall)+'</td><td>'+esc(result?.scenarios??'—')+'</td></tr>';
  const sample=coverage.firstCloseSession?coverage.firstCloseSession+' to '+coverage.lastCloseSession:'No shared price run';
  const missing=Object.entries(coverage.symbolCoverage).filter(([,count])=>count>0)
   .map(([symbol,count])=>symbol+' '+count).join(', ');
  el('riskResult').innerHTML='<div class="table-panel"><table class="data-table"><thead><tr>'+
   '<th scope="col">Method</th><th scope="col">VaR</th><th scope="col">Expected shortfall</th><th scope="col">Scenarios</th>'+
   '</tr></thead><tbody>'+metricRow('Historical',report.historical)+metricRow(request.blockLength>1?'Moving-block bootstrap':'Bootstrap',report.simulated)+'</tbody></table></div>'+
   '<p class="micro">Positive values are losses. '+esc(coverage.feed.toUpperCase())+
   ' · USD split-adjusted price returns · '+esc(sample)+'</p>'+
   '<details><summary>Coverage and assumptions</summary><p>'+esc(coverage.calendar)+
   ' · Latest scheduled session '+esc(coverage.latestScheduledSession??'—')+
   (missing?' · Missing closes in requested window: '+esc(missing):'')+
   '.</p><p>Uses the latest contiguous common run and rebalances to fixed weights at zero cost. '+
   'The bootstrap samples '+request.blockLength+' consecutive session(s) per block and keeps same-day co-movement. '+
   'Prices exclude dividends and may reflect later split revisions.</p></details>';
  if(benchmarkSymbol){
   const relative=report.relativeRisk, latest=relative?.points?.at(-1);
   el('riskResult').insertAdjacentHTML('beforeend',latest?
    '<div class="table-panel"><table class="data-table"><caption>Relative to '+esc(benchmarkSymbol)+
    ' over '+esc(relative.windowSessions)+' sessions ending '+esc(latest.lastSession)+'</caption><thead><tr>'+
    '<th scope="col">Beta</th><th scope="col">Correlation</th><th scope="col">Annualized tracking error</th>'+
    '<th scope="col">Annualized portfolio volatility</th></tr></thead><tbody><tr><td>'+
    (validNum(latest.beta)?fmt(latest.beta):'—')+'</td><td>'+
    (validNum(latest.correlation)?fmt(latest.correlation):'—')+'</td><td>'+
    percent(latest.annualizedTrackingError)+'</td><td>'+percent(latest.annualizedPortfolioVolatility)+
    '</td></tr></tbody></table></div><p class="micro">Engine '+esc(relative.engine.id)+
    (relative.engine.version?' '+esc(relative.engine.version):'')+
    ' · Download the report for the rolling series.</p>':
    '<p class="micro">The selected benchmark window has too few aligned returns.</p>');
  }
 }catch(error){
  status.textContent=error.message;
 }finally{
  fields.disabled=false;
 }
}
function downloadRisk(){
 if(!latestRisk)return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(latestRisk,null,2)],{type:'application/json'}));
 const link=document.createElement('a');
 link.href=url;link.download='portfolio-risk-'+latestRisk.request.asOf+'.json';
 document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function watchSave(e){
 e.preventDefault();
 const name=el('watchName').value.trim(),symbols=[...new Set(el('watchSymbols').value.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
 if(!name||symbols.length>100||symbols.some(s=>!/^[A-Z][A-Z0-9.-]{0,11}$/.test(s))){el('watchStatus').textContent='Choose a name and at most 100 valid symbols.';return;}
 const body={name,symbols};
 const existing=state.activeWatch;
 if(existing)Object.assign(body,{id:existing.id,expectedRevision:existing.revision});
 try{
  const r=await json('/api/discovery/watchlist',{method:existing?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  state.activeWatch=r.watchlist;el('watchStatus').textContent='Saved to the existing local universe store · revision '+r.watchlist.revision;
  el('watchDelete').disabled=false;await watchlists();
 }catch(err){el('watchStatus').textContent=err.message;}
}
function newWatch(){state.activeWatch=null;updateRiskWatchlist();el('watchName').value='';el('watchSymbols').value='';el('watchDelete').disabled=true;el('watchStatus').textContent='Create a new collection of registered symbols.';}
async function deleteWatch(){
 const w=state.activeWatch;if(!w)return;
 try{
  await json('/api/discovery/watchlist?id='+enc(w.id)+'&expectedRevision='+w.revision,{method:'DELETE'});
  newWatch();await watchlists();el('watchStatus').textContent='Watchlist deleted from local universe store.';
 }catch(e){el('watchStatus').textContent=e.message;}
}
const tablePerf=(item,data)=>{
 const bar=data?.values?.[item.symbol],r=bar?.returns||{},last=bar?.last;
 const stats=['d1','d5','m1','ytd','y1','y3'].map(k=>'<td class="'+tone(r[k])+'">'+pct(r[k])+'</td>').join('');
 const price=asset(bar),week=bar?.range52w;
 const low=week?.low,high=week?.high;
 const pos=validNum(low)&&validNum(high)&&high>low&&validNum(price)?Math.min(100,Math.max(0,100*(price-low)/(high-low))):0;
 return '<tr><td><strong>'+esc(item.label)+'</strong><div class="micro">'+esc(item.symbol)+'</div></td><td>'+
  (validNum(price)?money(price):'—')+'</td>'+stats+
  '<td>'+ (bar?.dayRange?money(bar.dayRange.low)+' – '+money(bar.dayRange.high):'—')+'</td>'+
  '<td>'+(week?money(week.low)+' – '+money(week.high):'—')+
  '<div class="cell-bar" style="--bar:'+pos.toFixed(0)+'%"></div></td></tr>';
};
async function themes(){
 const group=el('themeGroup').value||state.catalog.groups[0],items=state.catalog.etfs.filter(x=>x.group===group);
 el('themeTable').innerHTML='<div class="empty">Loading historical ETF price returns…</div>';
 if(!items.length)return;
 try{
  const d=await series(items.map(x=>x.symbol),'3Y');state.latestThemes={group,items,data:d};
  el('themeSource').textContent='Source: Alpaca '+d.feed+' single-venue historical bars · split-adjusted close returns, not dividend total returns. Last completed session only · '+
   (d.hasMore?'Provider data truncated; some long lookbacks unavailable.':'No intraday quote claimed.')+
   ' · ETF categories are editorial proxies.';
  const header='<tr><th>Theme / ETF</th><th>Close</th><th>1 day</th><th>5 days</th><th>1 month</th><th>YTD</th><th>1 year</th><th>3 years</th><th>Day range</th><th>52-week range</th></tr>';
  el('themeTable').innerHTML='<table class="data-table"><thead>'+header+'</thead><tbody>'+
   items.map(x=>tablePerf(x,d)).join('')+'</tbody></table>';
  setStatus(group+' ETFs show actual completed-session observations. Missing provider history remains blank.');
 }catch(e){
  el('themeTable').innerHTML='<div class="empty">'+esc(e.message)+'</div>';
  el('themeSource').textContent='ETF returns unavailable. Source licensing and API entitlements are required.';
 }
}
async function macro(){
 const group=el('macroGroup').value,years=Number(el('macroYears').value);
 const metrics=group==='All'?state.catalog.macroSeries:state.catalog.macroSeries.filter(x=>x.group===group);
 el('macroCards').innerHTML=metrics.map(m=>'<article class="chart-box"><header><h3>'+esc(m.label)+
  '</h3></header><strong id="macroValue-'+m.id+'">—</strong><small id="macroDate-'+m.id+'">Loading official observations…</small>'+
  '<div class="plot" id="macroPlot-'+m.id+'"></div></article>').join('');
 await Promise.all(metrics.map(async m=>{
  try{
   const d=await hub('macro?id='+enc(m.id)+'&years='+years),value=d.latest?.value;
   el('macroValue-'+m.id).textContent=validNum(value)?fmt(value,2)+(m.unit==='%'?'%':''):'—';
   el('macroDate-'+m.id).textContent='FRED current revision · '+(d.latest?.date||'No observations')+' · '+m.unit;
   el('macroPlot-'+m.id).innerHTML=plotLines([{name:m.label,points:d.history.map(x=>({date:x.date,value:x.value}))}],{height:175});
  }catch(e){
   el('macroDate-'+m.id).textContent=e.message;el('macroPlot-'+m.id).innerHTML='<div class="empty">No sourced history available.</div>';
  }
 }));
 setStatus('FRED macro history is current-revision data, not historical ALFRED published-vintage replay.');
}
async function init(){
 try{
  state.catalog=await hub('catalog');
  const instrument=await json('/api/discovery/instruments').catch(()=>({instruments:state.catalog.equities}));
  state.instruments=instrument.instruments||state.catalog.equities;
  state.layout=(Array.isArray(state.layout)?state.layout:DEFAULT_METRICS).filter(x=>x==='price'||state.catalog.financialMetrics.some(y=>y.id===x));
  state.comparison=(Array.isArray(state.comparison)?state.comparison:[]).filter((x,i,arr)=>/^[A-Z][A-Z0-9.-]{0,11}$/.test(x)&&arr.indexOf(x)===i).slice(0,10);
  if(!state.comparison.length)state.comparison=['AAPL','MSFT'];
  if(!state.layout.length)state.layout=[...DEFAULT_METRICS];
  if(!['S','M','L'].includes(state.savedSize))state.savedSize='S';
  el('chartSize').value=state.savedSize;
  el('dashboardAdd').innerHTML='<option value="">Choose metric…</option><option value="price">Stock price</option>'+
   state.catalog.financialMetrics.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.label)+'</option>').join('');
  el('themeGroup').innerHTML=state.catalog.groups.map(g=>'<option value="'+esc(g)+'">'+esc(g)+'</option>').join('');
  el('themeGroup').value='Technology Themes';
  el('compareAdd').innerHTML='<option value="">Add ticker…</option>';
  el('providerStatus').textContent='IEX '+(state.catalog.credentials.marketDataConfigured?'configured':'not configured')+
   ' · FRED '+(state.catalog.credentials.fredConfigured?'configured':'not configured');
  el('sourceMode').textContent='SEC · IEX · FRED';
  onRouteChange();
 }catch(e){setStatus('Market hub initialization failed: '+e.message);}
}

function applyRoute(){
 const requested=window.location.hash.slice(1);
 if(requested==='portfolio'){changeView('watchlists');el('portfolioRisk').open=true;return;}
 const symbol=window.TradeScopeNavigationModel?.readContext(window.location.search).symbol;
 if(symbol)state.symbol=symbol;
 renderTickers();
 changeView(['overview','dashboard','compare','financials','watchlists','screener','themes','macro'].includes(requested)?requested:'overview');
}
async function registerSymbol(symbol){
 setStatus('Registering '+symbol+' from SEC directory…');
 try{
  const data=await json('/api/discovery/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({symbol})});
  state.instruments=[...state.instruments.filter(x=>x.symbol!==data.instrument.symbol),data.instrument];
  return true;
 }catch(error){setStatus(error.message);return false;}
}
function downloadCsv(filename,headers,rows){
 const csv=[headers,...rows].map(row=>row.map(v=>{
  const raw=v==null?'':String(v);return '"'+raw.replace(/"/g,'""')+'"';
 }).join(',')).join('\r\n');
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportCompare(){
 const entry=state.latestComparison;if(!entry?.data){setStatus('Load a comparison before exporting.');return;}
 const {data,commonStart}=entry;
 const symbols=data.requested||state.comparison,days=[...new Set(symbols.flatMap(s=>(data.values[s]?.bars||[]).filter(b=>!commonStart||b.date>=commonStart).map(b=>b.date)))].sort();
 const index=new Map(symbols.map(s=>[s,new Map((data.values[s]?.bars||[]).map(b=>[b.date,b.close]))]));
 downloadCsv('tradescope-compare-'+data.range+'.csv',['Date',...symbols.map(x=>x+' split-adjusted IEX close')],
  days.map(day=>[day,...symbols.map(s=>index.get(s)?.get(day)??null)]));
 setStatus('Exported sourced daily prices (not normalized returns). Market-data redistribution rights remain provider-dependent.');
}
function exportFinancial(){
 const d=state.latestFinancial;if(!d){setStatus('Load an SEC financial statement before exporting.');return;}
 const days=[...new Set(Object.values(d.series).flatMap(arr=>arr.map(x=>x.fiscalEnd)))].sort();
 const indexed=new Map(d.metrics.map(m=>[m.id,new Map((d.series[m.id]||[]).map(x=>[x.fiscalEnd,x]))]));
 downloadCsv('tradescope-sec-'+d.symbol+'.csv',['Fiscal end',...d.metrics.map(m=>m.label+' ['+m.unit+']'), 'SEC source'],
  days.map(day=>[day,...d.metrics.map(m=>indexed.get(m.id)?.get(day)?.value??null),d.sourceUrl]));
 setStatus('Exported filed SEC annual records, with dates and source URL; missing metrics remain empty.');
}
function exportThemes(){
 const entry=state.latestThemes;if(!entry){setStatus('Load a theme group before exporting.');return;}
 const {group,items,data}=entry;const columns=['d1','d5','m1','ytd','y1','y3'];
 downloadCsv('tradescope-etfs-'+group.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.csv',
  ['ETF theme','Symbol','IEX last completed date','IEX close USD',...columns.map(x=>x+' price change %'),'Day low','Day high','52-week low','52-week high','Source'],
  items.map(x=>{const v=data.values[x.symbol];return [x.label,x.symbol,v?.asOf||null,v?.last?.close??null,
   ...columns.map(k=>v?.returns?.[k]??null),v?.dayRange?.low??null,v?.dayRange?.high??null,
   v?.range52w?.low??null,v?.range52w?.high??null,data.source]}));
 setStatus('Exported sourced ETF price research, with missing values blank. Do not redistribute without provider authorization.');
}
el('compareSave').addEventListener('click',()=>{
 persist('ts-compare-selection-v1',state.comparison);
 setStatus('Comparison symbols saved in this browser for future research sessions.');
});
el('compareExport').addEventListener('click',exportCompare);
el('financialExport').addEventListener('click',exportFinancial);
el('themeExport').addEventListener('click',exportThemes);
el('navTabs').addEventListener('click',e=>{const target=e.target.closest('[data-view]');if(target)changeView(target.dataset.view);});
el('tickerButtons').addEventListener('click',e=>{const x=e.target.closest('[data-ticker]');if(x)selectSymbol(x.dataset.ticker);});
let searchTimeout=null;
el('tickerSearch').addEventListener('input',e=>{clearTimeout(searchTimeout);searchTimeout=setTimeout(()=>{void findTickers(e.target.value);},330);});
el('tickerMatches').addEventListener('click',async e=>{
 const b=e.target.closest('[data-search-symbol]');if(!b)return;
 const symbol=b.dataset.searchSymbol;
 if(b.dataset.registered!=='true'&&!await registerSymbol(symbol))return;
 el('tickerSearch').value='';el('tickerMatches').innerHTML='';selectSymbol(symbol);
});
el('registerSelectedTicker').addEventListener('click',async ()=>{
 const button=el('registerSelectedTicker'),symbol=state.symbol;
 button.disabled=true;
 try{
  if(await registerSymbol(symbol)&&symbol===state.symbol){renderTickers();changeView(state.view);}
 }finally{button.disabled=false;}
});
el('refreshOverview').addEventListener('click',()=>void overview());
el('dashboardRange').addEventListener('change',()=>void dashboard());
el('chartSize').addEventListener('change',()=>{state.savedSize=el('chartSize').value;persist('ts-chart-size-v1',state.savedSize);void dashboard();});
el('dashboardAdd').addEventListener('change',e=>{const id=e.target.value;if(!id||state.layout.includes(id))return;
 state.layout.push(id);e.target.value='';void dashboard();});
el('dashboardCharts').addEventListener('click',e=>{const id=e.target.closest('[data-remove]')?.dataset.remove;
 if(!id)return;state.layout=state.layout.filter(x=>x!==id);void dashboard();});
el('dashboardSave').addEventListener('click',()=>{persist('ts-market-layout-v1',state.layout);setStatus('Dashboard metric layout saved in this browser and reused across supported tickers.');});
el('financialRefresh').addEventListener('click',()=>{cache.delete('fin:'+state.symbol);void financials();});
el('financialTable').addEventListener('click',e=>{const id=e.target.closest('[data-finmetric]')?.dataset.finmetric;if(id)renderFinancialDetail(id);});
el('compareAdd').addEventListener('change',e=>{if(e.target.value)addComparison(e.target.value);e.target.value='';});
el('compareChips').addEventListener('click',e=>{const id=e.target.closest('[data-compare-remove]')?.dataset.compareRemove;
 if(id){state.comparison=state.comparison.filter(s=>s!==id);void compare();}});
el('compareRange').addEventListener('change',()=>void compare());el('compareRefresh').addEventListener('click',()=>void compare());
el('watchEditForm').addEventListener('submit',watchSave);el('watchNew').addEventListener('click',newWatch);
const easternDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const riskDefaultDate=new Date(easternDay.format(new Date())+'T00:00:00Z');
riskDefaultDate.setUTCDate(riskDefaultDate.getUTCDate()-1);
el('riskAsOf').value=el('riskAsOf').max=riskDefaultDate.toISOString().slice(0,10);
let journal=null,journalPending=false;
const journalURL='/api/v1/local/portfolio/';
const centsMoney=x=>validNum(x)?money(x/100):'—';
let pendingTransaction=null;
async function reloadJournal(){
 try{
  journal=await json(journalURL+'journal');el('journalFields').disabled=false;
  el('journalSummary').textContent='Revision '+journal.revision+' · Cash '+centsMoney(journal.cashCents)+' · Net contributions '+centsMoney(journal.netContributionsCents)+' · FIFO realized P/L '+centsMoney(journal.realizedPLCents);
  el('journalPositions').innerHTML='<h4>Open positions</h4>'+journal.positions.map(p=>'<p>'+esc(p.symbol)+' · '+esc(p.shares)+' shares · basis '+centsMoney(p.costBasisCents)+'</p>').join('');
  el('journalToHoldings').disabled=!journal.positions.length;
  el('journalTransactions').innerHTML='<h4>Recent transactions</h4>'+journal.entries.slice(-20).reverse().map(e=>'<p>'+esc(e.transaction.date)+' · '+esc(e.transaction.type)+' · '+esc(e.transaction.symbol||'USD')+' · '+(e.transaction.amountCents?centsMoney(e.transaction.amountCents):esc(e.transaction.shares)+' shares @ '+centsMoney(e.transaction.priceCents))+'</p>').join('');
 }catch(e){el('journalSummary').textContent=e.message;}
}
el('journalReload')?.addEventListener('click',reloadJournal);
el('journalForm')?.addEventListener('submit',async event=>{
 event.preventDefault();if(!journal||journalPending)return;
 const type=el('journalType').value,amount=Math.round(Number(el('journalAmount').value)*100);
 const transaction={type,date:el('journalDate').value,...(['DEPOSIT','WITHDRAW'].includes(type)?{amountCents:amount}:{symbol:el('journalSymbol').value.trim().toUpperCase(),shares:Number(el('journalShares').value),priceCents:amount,feeCents:Math.round(Number(el('journalFee').value||0)*100)})};
 const fingerprint=JSON.stringify(transaction);
 if(!pendingTransaction||pendingTransaction.fingerprint!==fingerprint)pendingTransaction={fingerprint,id:crypto.randomUUID()};
 journalPending=true;el('journalFields').disabled=true;
 try{await json(journalURL+'journal',{method:'POST',headers:{'Content-Type':'application/json','X-TradeScope-Local-Workflow':'1'},body:JSON.stringify({id:pendingTransaction.id,expectedRevision:journal.revision,transaction})});pendingTransaction=null;await reloadJournal();}
 catch(e){el('journalSummary').textContent=e.message+' · reload journal before retrying.';}finally{journalPending=false;el('journalFields').disabled=false;}
});
el('journalToHoldings')?.addEventListener('click',()=>{if(journal){el('portfolioShares').value=journal.positions.map(p=>p.symbol+', '+p.shares+', '+(p.costBasisCents/p.shares/100).toFixed(4)).join('\n');clearValuation();}});
el('journalHistoryForm')?.addEventListener('submit',async event=>{
 event.preventDefault();const status=el('journalHistoryStatus'),result=el('journalHistoryResult');result.replaceChildren();status.textContent='Requesting raw completed price history…';
 try{const report=await json(journalURL+'history?'+new URLSearchParams({start:el('journalStart').value,end:el('journalEnd').value}));
 status.textContent=report.note;result.innerHTML='<div class="table-panel"><table class="data-table"><thead><tr><th>Date</th><th>NAV</th><th>Net contributions</th><th>Economic P/L</th><th>Missing marks</th></tr></thead><tbody>'+report.points.map(p=>'<tr>'+[p.date,centsMoney(p.navCents),centsMoney(p.netContributionsCents),centsMoney(p.economicPLCents),p.missingSymbols.join(', ')||'—'].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 }catch(e){status.textContent=e.message;}
});
let currentAllocation=null;
function clearValuation(){currentAllocation=null;el('valueToRisk').disabled=true;el('portfolioValueResult').replaceChildren();el('portfolioValueStatus').textContent='';}
el('portfolioValueForm').addEventListener('input',clearValuation);
el('portfolioValueForm').addEventListener('submit',async event=>{
 event.preventDefault();clearValuation();
 const status=el('portfolioValueStatus'),input=el('portfolioShares'),original=input.value;
 const holdings=original.trim().toUpperCase().split(/\r?\n/).map(row=>{const p=row.split(',').map(s=>s.trim());return {symbol:p[0],shares:Number(p[1]),costPerShare:Number(p[2])};});
 status.textContent='Reading latest completed prices…';
 try{
  const report=await json('/api/v1/portfolio/holdings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({holdings})});
  if(input.value!==original)return;
  status.textContent=report.status+' · '+(report.asOf||'No shared completed session')+' · '+report.note;
  el('portfolioValueResult').innerHTML='<p>Total value '+money(report.marketValue)+' · Unrealized P/L '+money(report.unrealizedPL)+'</p><div class="table-panel"><table class="data-table"><thead><tr><th>Symbol</th><th>Close</th><th>Value</th><th>Unrealized P/L</th><th>Allocation</th></tr></thead><tbody>'+report.rows.map(r=>'<tr>'+[r.symbol,money(r.close),money(r.marketValue),money(r.unrealizedPL),r.allocation===null?'—':fmt(r.allocation*100)+'%'].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  if(report.status==='AVAILABLE'){currentAllocation=report.rows;el('valueToRisk').disabled=false;}
 }catch(e){if(input.value===original)status.textContent=e.message;}
});
el('valueToRisk').addEventListener('click',()=>{
 if(!currentAllocation)return;
 const units=currentAllocation.map(r=>Math.floor(r.allocation*10000));
 let remainder=10000-units.reduce((a,b)=>a+b,0);
 const ranked=currentAllocation.map((r,i)=>({i,frac:r.allocation*10000-units[i]})).sort((a,b)=>b.frac-a.frac);
 for(let n=0;n<remainder;n++)units[ranked[n%ranked.length].i]++;
 if(units.some(v=>v<=0)){el('portfolioValueStatus').textContent='A holding is below 0.01%; enter more precise weights manually.';return;}
 el('riskHoldings').value=currentAllocation.map((r,i)=>r.symbol+', '+(units[i]/100).toFixed(2)).join('\n');clearRisk();
});
el('portfolioRiskForm').addEventListener('submit',runRisk);
el('riskHorizon').addEventListener('input',()=>{
 const block=el('riskBlockLength'),horizon=Number(el('riskHorizon').value);
 if(horizon>=1){block.max=String(horizon);if(Number(block.value)>horizon)block.value=String(horizon);}
});
el('portfolioRiskForm').addEventListener('input',clearRisk);
el('riskFromWatchlist').addEventListener('click',watchlistToRisk);
el('riskDownload').addEventListener('click',downloadRisk);
el('watchReload').addEventListener('click',()=>void watchlists());el('watchDelete').addEventListener('click',()=>void deleteWatch());
el('savedWatchlists').addEventListener('click',e=>{const id=e.target.closest('[data-watch]')?.dataset.watch;
 const w=state.watchlists.find(x=>x.id===id);if(!w)return;state.activeWatch=w;
 el('watchName').value=w.name;el('watchSymbols').value=w.symbols.join(', ');el('watchDelete').disabled=false;void watchlists();});

el('themeGroup').addEventListener('change',()=>void themes());el('themeRefresh').addEventListener('click',()=>void themes());
el('macroGroup').addEventListener('change',()=>void macro());el('macroYears').addEventListener('change',()=>void macro());
el('macroRefresh').addEventListener('click',()=>void macro());
let lastRoute;
function onRouteChange(){
 const route=window.location.search+window.location.hash;
 if((previewMode||state.catalog)&&route!==lastRoute){lastRoute=route;applyRoute();}
}
window.addEventListener('hashchange',onRouteChange);
window.addEventListener('popstate',onRouteChange);
el('previewRefresh').addEventListener('click',()=>void showPreview());
if(previewMode){
 el('providerStatus').textContent='IEX snapshot feed';
 el('sourceMode').textContent='VERCEL PREVIEW';
 onRouteChange();
}else void init();
})();
