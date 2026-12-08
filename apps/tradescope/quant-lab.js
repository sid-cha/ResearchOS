(()=>{
'use strict';
const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
const context=window.TradeScopeNavigationModel.readContext(location.search);
const symbol=context.symbol||'SPY';
const mode=location.hash.slice(1);
if(mode==='mbo-replay')return;
const prior=new Date();
const eastern=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/New_York'});
const yesterday=new Date(Date.parse(eastern.format(prior))-86400000).toISOString().slice(0,10);
const optionsFor={
 'event-study':{title:'Event study',purpose:'Compare price reactions around a sourced event or release.',back:'/#research/crisis',area:'Case Library'},
 stress:{title:'Watchlist stress test',purpose:'Replay a historical shock or enter a shock for each holding.',back:'/market-hub.html#watchlists',area:'Watchlists'},
 factors:{title:'Factor exposure',purpose:'Measure rolling market and sector beta and each holding’s contribution to variance.',back:'/market-hub.html#watchlists',area:'Watchlists'},
 allocation:{title:'Allocation comparison',purpose:'Compare current weights with equal weight, minimum variance, and risk parity.',back:'/market-hub.html#watchlists',area:'Watchlists'},
 strategy:{title:'Walk-forward strategy replay',purpose:'Compare a training-selected moving average rule against buy and hold after trading costs.',back:'/#replay',area:'Replay Lab'},
 volatility:{title:'Volatility study',purpose:'Compare one-session EWMA and Student-t GARCH forecasts on a holdout.',back:'/market-hub.html#compare',area:'Compare'},
 pairs:{title:'Pairs research',purpose:'Test a training spread and replay a two-leg rule with assumed trading and borrow costs.',back:'/market-hub.html#compare',area:'Compare'},
 options:{title:'Options calculator',purpose:'Price a European or American contract and calculate Greeks and bid/ask implied volatility.',back:'/market-hub.html#dashboard',area:'Price'},
 rates:{title:'Rates and duration',purpose:'View the Treasury curve slope and reprice a hypothetical fixed-coupon bond.',back:'/market-hub.html#macro',area:'Macro'}
};
const tool=Object.hasOwn(optionsFor,mode)?mode:'event-study';
const active=optionsFor[tool];
const fields=$('labFields'), controls={};
let catalog=[],latest=null;
const node=(tag,text,classes)=>{
 const entry=document.createElement(tag);
 if(text!=null)entry.textContent=text;
 if(classes)entry.className=classes;
 return entry;
};
const num=(value,digits=3)=>Number.isFinite(value)?value.toLocaleString('en-US',{maximumFractionDigits:digits}):'—';
const pct=value=>Number.isFinite(value)?num(100*value,2)+'%':'—';
async function api(path,body){
 const request=body?{method:'POST',headers:{'Content-Type':'application/json',...(body.saveLabel?{'X-TradeScope-Research':'save-study'}:{})},body:JSON.stringify(body)}:{cache:'no-store'};
 const response=await fetch(path,{...request,signal:AbortSignal.timeout(45000)});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(payload.error||'Research service unavailable. Start the local TradeScope server.');
 return payload;
}
function control(id,label,type,value,{parent=fields,choices,placeholder,min,max,step,required=true}={}){
 const labelNode=node('label',label);
 const input=node(type==='textarea'?'textarea':type==='select'?'select':'input');
 input.name=id;input.required=required;
 if(type==='textarea')input.rows=3;
 else if(type!=='select')input.type=type;
 if(placeholder)input.placeholder=placeholder;
 if(min!=null)input.min=min;
 if(max!=null)input.max=max;
 if(step!=null)input.step=step;
 if(choices)for(const [key,title] of choices){const option=node('option',title);option.value=key;input.append(option);}
 input.value=value;
 labelNode.append(input);parent.append(labelNode);controls[id]=input;
 return input;
}
const text=(id,label,value,options)=>control(id,label,'text',value,options);
const number=(id,label,value,min,max,step=.01,parent=fields,required=true)=>control(id,label,'number',value,{min,max,step,parent,required});
const choice=(id,label,choices,value,parent)=>control(id,label,'select',value,{choices,parent});
const cutoff=()=>control('asOf','Through date (U.S. Eastern)','date',yesterday,{min:'2016-01-01',max:yesterday});
const primary=(initial=symbol)=>text('symbol','Subject symbol',initial);
const benchmark=(initial='SPY')=>text('benchmark','Benchmark symbol',initial);
const cost=()=>number('costBps','One-way cost (basis points)',5,0,1000);
const val=id=>controls[id]?.value?.trim();
const value=id=>Number(val(id));
const sym=id=>val(id).toUpperCase();
function holdings(){
 control('weights','Holdings and weights (%)','textarea',context.symbol?context.symbol+', 100':'SPY, 60\nTLT, 40',{placeholder:'SPY, 60\nTLT, 40'});
 const saved=choice('watchlist','Use saved watchlist',[['','Choose a list']],'');
 saved.required=false;
 void api('/api/discovery/watchlists').then(result=>{
  for(const list of result.watchlists){
   const option=node('option',list.name+(list.symbols.length>8?' · exceeds eight positions':''));
   option.value=list.id;option.disabled=!list.symbols.length||list.symbols.length>8;saved.append(option);
  }
  function load(id){
   const list=result.watchlists.find(item=>item.id===id),symbols=list?.symbols;
   if(!symbols?.length||symbols.length>8)return;
   const units=Math.floor(10000/symbols.length);
   controls.weights.value=symbols.map((ticker,i)=>ticker+', '+((units+(i<10000%symbols.length?1:0))/100).toFixed(2)).join('\n');
  }
  saved.addEventListener('change',()=>load(saved.value));
  if(query.has('watchlistId')){
   saved.value=query.get('watchlistId');load(saved.value);
  }
 }).catch(()=>{
  saved.disabled=true;
  saved.options[0].textContent='Saved watchlists unavailable';
 });
}
function weightsFrom(id){
 const rows=val(id).split(/\r?\n/).filter(line=>line.trim());
 const values={};
 for(const row of rows){
  const match=/^\s*([A-Z][A-Z0-9.-]{0,11})\s*,\s*([+-]?\d+(?:\.\d+)?)\s*%?\s*$/i.exec(row);
  if(!match||Object.hasOwn(values,match[1].toUpperCase()))throw Error('Enter one symbol and percentage per line.');
  values[match[1].toUpperCase()]=Number(match[2])/100;
 }
 return values;
}
function addEventControls(parent){
 const select=choice('caseId','Sourced event',[['','Loading event catalog…']],'',parent);
 if(context.eventId){
  const option=node('option','Selected capture · '+context.eventId);option.value='capture';select.append(option);select.value='capture';
 }
 void api('/api/quant-lab/catalog').then(data=>{
  catalog=data.cases;
  select.options[0].textContent='Choose an event';
  for(const event of catalog){
   const option=node('option',event.anchor.slice(0,10)+' · '+event.name);option.value=event.id;select.append(option);
  }
  const selected=query.get('caseId');
  if(/^cpi-\d{4}-\d{2}-\d{2}$/.test(selected??'')){
   const entry={id:selected,name:'U.S. headline CPI · '+selected.slice(4),symbol:'SPY',benchmark:'TLT'};
   catalog.push(entry);const option=node('option',entry.name);option.value=entry.id;select.append(option);
  }
  select.value=context.eventId?'capture':catalog.some(entry=>entry.id===selected)?selected:catalog[0].id;
  if(tool==='event-study'&&!context.symbol)defaultEventSymbols();
 }).catch(error=>{
  select.options[0].textContent='Event catalog unavailable';
  if(tool==='event-study')$('labStatus').textContent=error.message;
 });
 if(tool==='event-study')select.addEventListener('change',defaultEventSymbols);
}
function defaultEventSymbols(){
 const entry=catalog.find(item=>item.id===val('caseId'));
 if(entry){controls.symbol.value=entry.symbol;controls.benchmark.value=entry.benchmark;}
}
function eventInputs(){
 return val('caseId')==='capture'?{eventId:context.eventId,cutoff:context.asOf||null}:{caseId:val('caseId')};
}
function buildForm(){
 if(tool==='event-study'){
  addEventControls();primary();benchmark();
  const more=node('details');more.append(node('summary','Add a pre-release expectation'));fields.append(more);
  const group=node('div');more.append(group);
  number('actual','Reported value','',-1e9,1e9,'any',group,false);
  number('expectation','Pre-release expectation','',-1e9,1e9,'any',group,false);
  text('expectedAt','Expectation timestamp (UTC)','',{parent:group,placeholder:'2023-03-22T17:30:00Z',required:false});
  text('consensusSource','Source and units','',{parent:group,required:false});
  return;
 }
 if(tool==='stress'){
  holdings();
  const select=choice('scenario','Scenario type',[['history','Historical event'],['manual','Custom price shocks']],'history');
  const eventBox=node('div'),custom=node('div');
  fields.append(eventBox,custom);addEventControls(eventBox);
  choice('returnBasis','Historical return basis',[['price','Split-adjusted price'],['total','Dividend and split adjusted']],'price',eventBox);
  choice('baseCurrency','Reporting currency',[['USD','USD'],['EUR','EUR'],['GBP','GBP']],'USD',eventBox);
  control('shocks','Shock returns (%)','textarea','SPY, -12\nTLT, 4',{parent:custom});
  choice('horizon','Horizon (sessions)',[[1,'1'],[5,'5'],[20,'20']],5);
  number('lossLimit','Portfolio loss limit (%)',10,.1,100);
  const update=()=>{
   const manual=select.value==='manual';eventBox.hidden=manual;custom.hidden=!manual;
   controls.caseId.disabled=manual;controls.shocks.disabled=!manual;
  };
  select.addEventListener('change',update);update();
  return;
 }
 if(tool==='options'){
  choice('style','Exercise style',[['european','European'],['american','American']],'european');
  choice('right','Contract right',[['call','Call'],['put','Put']],'call');
  number('spot','Spot price',100,.01,1e7);
  number('strike','Strike price',100,.01,1e7);
  number('days','Calendar days to expiry',365,1,3650,1);
  number('volatility','Annual volatility (%)',20,1,500);
  number('rate','Continuous risk-free rate (%)',5,-10,50);
  number('dividend','Continuous dividend yield (%)',0,0,50);
  number('bid','Option bid per share','',0,1e8,'any',fields,false);
  number('ask','Option ask per share','',0,1e8,'any',fields,false);
  return;
 }
 cutoff();
 switch(tool){
  case 'factors':{
   holdings();benchmark();
   text('sector','Optional sector ETF','XLK',{required:false});
   const extra=node('details');extra.append(node('summary','Use published factor data'));fields.append(extra);
   const note=node('p','Use the unzipped daily CSV files for five factors and optional momentum. ');
   const library=link(note,'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html','French Data Library');
   library.target='_blank';library.rel='noopener noreferrer';extra.append(note);
   for(const [id,label] of [['factorFile','Daily five-factor CSV'],['momentumFile','Daily momentum CSV (optional)']]){
    const file=control(id,label,'file','',{required:false,parent:extra});file.accept='.csv,text/csv';
   }
   break;
  }
  case 'allocation':
   holdings();number('maxWeight','Maximum position weight (%)',80,5,100);
   number('turnoverLimit','Maximum one-way turnover (%)',25,0,100);cost();
   number('holdoutSessions','Held-out sessions (0 to disable)',30,0,120);
   break;
  case 'strategy':{
   primary();cost();number('momentumSessions','Momentum window (sessions)',20,2,100,1);
   number('reversionZ','Reversion threshold (standard deviations)',1,0.25,4);
   const analysis=choice('strategyAnalysis','Analysis',[['standard','Strategy replay'],
    ['robustness','Replay with cost and bootstrap checks']],'standard');
   analysis.setAttribute('aria-label','Analysis');
   const settings=node('fieldset');settings.hidden=true;settings.disabled=true;fields.append(settings);
   number('bootstrapBlockSessions','Bootstrap block (sessions)',5,1,20,1,settings);
   number('bootstrapSeed','Bootstrap seed',42,0,4294967295,1,settings);
   analysis.addEventListener('change',()=>{settings.hidden=settings.disabled=analysis.value!=='robustness';});
   break;
  }
  case 'volatility':primary();break;
  case 'pairs':
   primary(context.symbol||'QQQ');benchmark();cost();
   number('borrowBps','Assumed annual borrow cost (bps)',100,0,10000);
   break;
  case 'rates':
   number('face','Face value',1000,1,1e9);
   number('coupon','Annual coupon (%)',4,0,50);
   number('years','Years to maturity',10,1,50,1);
   number('yield','Yield to maturity (%)',4, -10,50);
   number('shockBps','Parallel yield shock (bps)',100,-1000,1000);
   break;
 }
}
async function readFactorFile(file,asOf,endColumns){
 if(file.size>3*1024*1024)throw Error('The unzipped factor CSV must be under 3 MiB.');
 const start=new Date(Date.parse(asOf)-1100*86400000).toISOString().slice(0,10).replaceAll('-','');
 const end=asOf.replaceAll('-',''),lines=(await file.text()).split(/\r?\n/);
 const header=lines.find(line=>{
  const cells=line.split(',').slice(1).map(cell=>cell.trim().toLowerCase());
  return endColumns.every(name=>cells.includes(name));
 });
 if(!header)throw Error('Choose the unzipped daily file with the expected factor columns.');
 const rows=lines.filter(line=>{
  const day=/^\s*(\d{8}),/.exec(line)?.[1];
  return day&&day>=start&&day<=end;
 });
 if(rows.length<80)throw Error('The uploaded file needs at least 80 daily rows near the selected cutoff.');
 return [header,...rows].join('\n');
}
async function requestInputs(){
 const mode=tool, asOf=val('asOf');
 switch(tool){
  case 'event-study':{
   const entries=[val('actual'),val('expectation'),val('expectedAt'),val('consensusSource')];
   if(entries.some(Boolean)&&entries.some(item=>!item))throw Error('Complete all fields for a release surprise.');
   return {mode,...eventInputs(),symbol:sym('symbol'),benchmark:sym('benchmark'),
    ...(entries.every(Boolean)?{actual:value('actual'),expectation:value('expectation'),expectedAt:entries[2],consensusSource:entries[3]}:{})};
  }
  case 'stress':return {mode,weights:weightsFrom('weights'),horizon:value('horizon'),lossLimit:value('lossLimit')/100,
   ...(val('scenario')==='manual'?{shocks:weightsFrom('shocks')}:{...eventInputs(),returnBasis:val('returnBasis'),baseCurrency:val('baseCurrency')})};
  case 'factors':{
   const factor=controls.factorFile.files[0],momentum=controls.momentumFile.files[0];
   const weights=weightsFrom('weights');
   if(momentum&&!factor)throw Error('Select the daily five-factor file before adding momentum.');
   if(!factor)return {mode,asOf,weights,benchmark:sym('benchmark'),sector:sym('sector')||null};
   const [factorCsv,momentumCsv]=await Promise.all([
    readFactorFile(factor,asOf,['mkt-rf','smb','hml','rmw','cma','rf']),
    momentum?readFactorFile(momentum,asOf,['mom']):null
   ]);
   return {mode,asOf,weights,factorCsv,momentumCsv};
  }
  case 'allocation':return {mode,asOf,weights:weightsFrom('weights'),maxWeight:value('maxWeight')/100,
   turnoverLimit:value('turnoverLimit')/100,costBps:value('costBps'),holdoutSessions:value('holdoutSessions')};
  case 'strategy':return {mode,asOf,symbol:sym('symbol'),costBps:value('costBps'),
   momentumSessions:value('momentumSessions'),reversionZ:value('reversionZ'),
   ...(val('strategyAnalysis')==='robustness'?{includeRobustness:true,
    bootstrapBlockSessions:value('bootstrapBlockSessions'),bootstrapSeed:value('bootstrapSeed')}:{})};
  case 'volatility':return {mode,asOf,symbol:sym('symbol')};
  case 'pairs':return {mode,asOf,symbol:sym('symbol'),benchmark:sym('benchmark'),costBps:value('costBps'),borrowBps:value('borrowBps')};
  case 'options':return {mode,style:val('style'),right:val('right'),spot:value('spot'),strike:value('strike'),days:value('days'),
   volatility:value('volatility')/100,rate:value('rate')/100,dividend:value('dividend')/100,
   bid:val('bid')?value('bid'):null,ask:val('ask')?value('ask'):null};
  case 'rates':return {mode,asOf,face:value('face'),coupon:value('coupon')/100,years:value('years'),yield:value('yield')/100,shockBps:value('shockBps')};
 }
}
function link(root,href,label){
 const entry=node('a',label);entry.href=href;root.append(entry);return entry;
}
function source(root,event){
 if(!event)return;
 const kind={release:'Release time',date:'Source date',occurrence:'Documented occurrence',filing:'EDGAR acceptance',local_capture:'First local capture'};
 const line=node('p',event.name+' · '+kind[event.precision]+' '+event.anchor+' · ','lab-source');
 if(/^https:\/\//i.test(event.url||'')){
  const anchor=link(line,event.url,event.source);anchor.target='_blank';anchor.rel='noopener noreferrer';
 }else line.append(document.createTextNode(event.source));
 root.append(line);
}
function summary(root,entries){
 const grid=node('div',null,'lab-metrics');
 for(const [label,value] of entries){
  const item=node('dl',null,'lab-metric');item.append(node('dt',label),node('dd',value??'—'));grid.append(item);
 }
 root.append(grid);
}
function table(root,headers,rows){
 if(!rows.length)return;
 const wrapper=node('div',null,'lab-table'),tableNode=node('table');
 const header=node('thead'),top=node('tr');
 top.append(...headers.map(label=>{const cell=node('th',label);cell.scope='col';return cell;}));
 header.append(top);tableNode.append(header);
 const body=node('tbody');
 for(const row of rows){
  const tr=node('tr');
  row.forEach((value,i)=>{
   const cell=node(i?'td':'th',value??'—');
   if(!i)cell.scope='row';
   tr.append(cell);
  });
  body.append(tr);
 }
 tableNode.append(body);wrapper.append(tableNode);root.append(wrapper);
}
function performance(root,entries){
 table(root,['Result','Total return','Max drawdown','Volatility','Sharpe'],entries.map(([name,r])=>
  [name,pct(r.totalReturn),pct(r.maxDrawdown),pct(r.annualVolatility),num(r.annualSharpe)]));
}
function setCaseReturn(anchor){
 const fertilizer=['potash-ofac','potash-ipi'].includes(anchor);
 if(!fertilizer&&!['ian-advisory','ian-landfall','ian-pgr','ian-all'].includes(anchor))return;
 const params=new URLSearchParams({crisisCase:fertilizer?'belarus-potash':'hurricane-ian'});
 if(query.has('evidenceAsOf'))params.set('evidenceAsOf',query.get('evidenceAsOf'));
 $('labBack').href='/?'+params+'#research/crisis';
 $('labBack').textContent=fertilizer?'Potash disruption case':'Hurricane Ian case';
}
function eventRows(root,data){
 summary(root,[['First eligible session',data.firstSession],['Reference close',data.referenceClose],
  ['Pre-event sample',data.estimationReturns+' sessions'],['Benchmark beta',num(data.beta)]]);
 table(root,['Sessions',data.subject,data.benchmark,'Relative return','Abnormal return','Placebo range','Holdout rank'],
  data.horizons.map(row=>[row.sessions,pct(row.subjectReturn),pct(row.benchmarkReturn),pct(row.relativeReturn),
   pct(row.abnormalReturn),row.placeboRange?row.placeboRange.map(pct).join(' to '):row.reason??'—',
   row.heldOutControls?pct(row.heldOutControls.twoSidedEmpiricalRank)+' · '+row.heldOutControls.windows+' windows':null]));
 if(data.event?.actual!=null)root.append(node('p','As released · '+num(data.event.actual)+' '+data.event.units));
 if(data.surprise)summary(root,[['Reported',num(data.surprise.actual)],['Expected',num(data.surprise.expectation)],
  ['Surprise',num(data.surprise.difference)]]);
 if(data.surprise)root.append(node('p',(data.surprise.verification||'Expectation')+' · '+data.surprise.expectedAt+' · '+data.surprise.source,'lab-muted'));
 root.append(node('h3','Matched earlier events'));
 if(data.analogues.length){
  table(root,['Event','First session','1-session relative','5-session relative','20-session relative'],data.analogues.map(item=>
   [item.event.name,item.firstSession,...item.horizons.map(row=>pct(row.relativeReturn))]));
  data.analogues.forEach(item=>source(root,item.event));
 }else root.append(node('p','No earlier registered cases met the grouping and coverage rules.','lab-muted'));
 if(data.otherAnnouncements.length){
  root.append(node('h3','Other registered announcements'));
  data.otherAnnouncements.forEach(item=>source(root,item));
 }
 const actions=node('div',null,'ts-context-links');
 const next=new URLSearchParams(location.search);
 if(data.inputs.event?.precision!=='local_capture'){
  next.delete('eventId');next.delete('asOf');next.set('caseId',data.event.id);
 }
 link(actions,'/quant-lab.html?'+next+'#stress','Stress-test this event on a watchlist');
 root.append(actions);
}
function render(data){
 const root=$('labOutput');root.replaceChildren();
 source(root,data.event);
 setCaseReturn(data.event?.id);
 const isAvailable=data.status==='available';
 if(data.reason)root.append(node('p',data.reason));
 if(isAvailable||data.status==='pending'||data.allocations){
  switch(tool){
   case 'event-study':eventRows(root,data);break;
   case 'stress':
    if(data.baseCurrency)root.append(node('p',data.baseCurrency+(data.fxSource?' · '+data.fxSource:'')+
     ' · '+(data.coverage?.returnBasis||'Price return'),'lab-source'));
    summary(root,[['Portfolio change',pct(data.portfolioReturn)],['Loss limit',pct(data.lossLimit)],
     ['Reverse shock multiple',Number.isFinite(data.reverseShockMultiple)?num(data.reverseShockMultiple)+'×':'—'],
     ['Replay through',data.through??data.scenario]]);
    table(root,['Symbol','Weight','Shock return','Contribution'],data.positions.map(r=>[r.symbol,pct(r.weight),pct(r.shockReturn),pct(r.contribution)]));
    break;
   case 'factors':
    root.append(node('p',data.factorModel+' · through '+data.factorThrough,'lab-source'));
    summary(root,[['Returns used',data.sampleReturns],['R²',num(data.rSquared)],['Unexplained volatility',pct(data.unexplainedVolatility)]]);
    table(root,['Factor','Beta','95% interval','Arithmetic contribution'],data.factors.map(r=>[r.factor,num(r.beta),r.interval.map(n=>num(n)).join(' to '),pct(r.contribution)]));
    table(root,['Holding','Share of portfolio variance'],data.riskContributions.map(r=>[r.symbol,pct(r.varianceShare)]));
    root.append(node('h3','Rolling 63-session beta'));
    table(root,['Session',...data.factors.map(r=>r.factor)],data.rollingBetas.slice(-6).reverse().map(r=>[r.date,...data.factors.map(f=>num(r[f.factor]))]));
    break;
   case 'allocation':
    if(data.holdoutSessions)summary(root,[['Training returns',data.sampleReturns],['Held-out sessions',data.holdoutSessions]]);
    if(data.allocations.some(row=>row.holdout)){
     table(root,['Allocation','Held-out gross','Held-out net','Held-out annual volatility'],data.allocations
      .filter(row=>row.holdout).map(row=>[row.name,pct(row.holdout.grossReturn),pct(row.holdout.netReturn),pct(row.holdout.annualVolatility)]));
    }
    table(root,['Allocation','Annual volatility','Turnover','Cost estimate','Limits'],data.allocations.map(r=>
     [r.name,pct(r.annualVolatility),pct(r.turnover),pct(r.estimatedTradingCost),r.reason??(r.withinLimits?'Within limits':'Outside limits')]));
    table(root,['Allocation',...Object.keys(data.inputs.weights)],data.allocations.filter(r=>r.weights).map(r=>
     [r.name,...Object.keys(data.inputs.weights).map(ticker=>pct(r.weights[ticker]))]));
    break;
   case 'strategy':
    performance(root,[['Strategy, net',data.net],['Strategy, gross',data.gross],['Buy and hold, net',data.buyAndHold],
     ...(data.fixedComparators??[]).map(row=>[row.label+', net',row.net])]);
    summary(root,[['Holdout sessions',data.evaluationSessions],['Traded sides',num(data.tradedSides)],['One-way cost',num(data.oneWayCostBps)+' bps']]);
    table(root,['Decision close','Through','Selected SMA'],data.folds.map(r=>[r.decision,r.through,r.period]));
    if(data.robustness){
     const study=data.robustness;
     root.append(node('h3','Historical robustness'));
     summary(root,[['Net annualized mean excess vs buy and hold',pct(study.annualizedMeanExcess)],
      ['95% paired bootstrap interval',study.interval?.map(value=>pct(value)).join(' to ')??'Insufficient aligned sessions'],
      ['Bootstrap settings',study.blockSessions+' sessions per block · seed '+study.seed]]);
     table(root,['One-way cost (bps)','After-cost total return','Max drawdown'],
      study.costSensitivity.map(row=>[num(row.oneWayCostBps),pct(row.net.totalReturn),pct(row.net.maxDrawdown)]));
     root.append(node('p',study.scope));
    }
    break;
   case 'volatility':
    table(root,['Model','Holdout mean QLIKE','Next-session volatility'],data.models.map(r=>[r.model,num(r.meanQLIKE),pct(r.nextSessionVolatility)]));
    summary(root,[['Training through',data.trainingThrough],['Holdout sessions',data.evaluationSessions],['GARCH persistence',num(data.garchPersistence)]]);
    break;
   case 'pairs':
    summary(root,[['Training hedge ratio',num(data.hedgeRatio)],['Holdout hedge ratio',num(data.holdoutHedgeRatio)],
     ['Cointegration p-value',num(data.cointegrationP,5)],['Half-life, sessions',num(data.trainingHalfLifeSessions)],
     ['Latest spread z-score',num(data.latestZScore)]]);
    performance(root,[['Net',data.net],['Gross',data.gross]]);
    break;
   case 'options':
    root.append(node('p',data.model,'lab-muted'));
    summary(root,[['Value per share','$'+num(data.valuePerShare,4)],['Delta',num(data.delta,4)],['Gamma',num(data.gamma,5)],
     ['Vega per vol point',num(data.vegaPerVolPoint,4)],['Theta per day',num(data.thetaPerDay,4)],
     ['Bid IV',pct(data.impliedVolatility?.bid)],['Ask IV',pct(data.impliedVolatility?.ask)]]);
    break;
   case 'rates':
    if(data.curve){
     root.append(node('p',data.curve.source+' · '+data.curve.date,'lab-source'));
     summary(root,[['2-year yield',num(data.curve.twoYear)+'%'],['10-year yield',num(data.curve.tenYear)+'%'],['10Y–2Y spread',num(data.curve.slopeBps)+' bps']]);
    }else root.append(node('p','Treasury observations are unavailable for this cutoff.','lab-muted'));
    summary(root,[['Bond value','$'+num(data.value,2)],['Modified duration',num(data.modifiedDuration)],
     ['DV01','$'+num(data.dv01,3)],['Convexity',num(data.convexity)],['Value after shock','$'+num(data.shockedValue,2)],['Shock P&L',num(data.change,2)]]);
    break;
  }
 }else if(tool==='pairs'&&data.hedgeRatio!=null){
  summary(root,[['Training hedge ratio',num(data.hedgeRatio)],['Cointegration p-value',num(data.cointegrationP,5)]]);
 }
 const details=node('details');details.append(node('summary','Method and data coverage'));
 const coverage=data.coverage;
 if(coverage){
  details.append(node('p',[coverage.provider,coverage.returnBasis,coverage.calendar,coverage.fetchedAt].filter(Boolean).join(' · ')));
  if(coverage.lastCommon)details.append(node('p',coverage.firstCommon+' to '+coverage.lastCommon+' · '+coverage.commonSessions+' common closes'));
  const missing=Object.entries(coverage.missingSessions).filter(([,count])=>count).map(([s,n])=>s+' '+n);
  if(missing.length)details.append(node('p','Missing scheduled closes · '+missing.join(', ')));
 }
 if(data.limitations?.length){
  const list=node('ul');list.append(...data.limitations.map(line=>node('li',line)));details.append(list);
 }
 if(data.timing)details.append(node('p','Data preparation '+num(data.timing.dataMs)+' ms · calculation '+num(data.timing.calculationMs)+' ms'));
 details.append(node('p',data.methodVersion+' · Input SHA-256 '+data.inputSha256));
 root.append(details);
}
function savedStudies(){
 if(!['strategy','stress'].includes(tool))return;
 const panel=node('details');panel.append(node('summary','Saved studies'));
 const list=node('div');panel.append(list);
 const show=node('button','Refresh saved studies');show.className='lab-button';show.type='button';panel.append(show);
 $('labOutput').parentElement.append(panel);
 text('saveLabel','Save this run as (optional)','',{required:false}).maxLength=100;
 async function load(){
  list.textContent='Loading saved studies…';
  try{
   const saved=await api('/api/quant-lab/saved?mode='+tool);
   list.replaceChildren();
   if(!saved.runs.length){list.textContent='No saved studies.';return;}
   const select=node('select'),prompt=node('option','Open a saved study');prompt.value='';select.append(prompt);
   for(const run of saved.runs){
    const option=node('option',run.name+' · '+run.savedAt);option.value=run.id;select.append(option);
   }
   select.setAttribute('aria-label','Saved study');
   select.addEventListener('change',async()=>{
    if(!select.value)return;
    try{const run=await api('/api/quant-lab/saved?id='+encodeURIComponent(select.value));
     latest=run.report;render(latest);$('labDownload').hidden=false;$('labStatus').textContent='Opened '+run.name+'.';
    }catch(error){$('labStatus').textContent=error.message;}
   });
   list.append(select);
   table(list,['Run','Total return','Method','Source','Input fingerprint'],saved.runs.map(r=>
    [r.name,pct(r.result),r.version,r.source,r.hash?.slice(0,16)]));
  }catch(error){list.textContent=error.message;}
 }
 show.addEventListener('click',load);panel.addEventListener('toggle',()=>{if(panel.open)void load();});
 return {panel,load};
}
$('labTitle').textContent=active.title;
$('labPurpose').textContent=active.purpose;
$('labBack').href=tool==='event-study'&&context.eventId?
 window.TradeScopeNavigationModel.destination('global-feed',context):active.back;
$('labBack').textContent=tool==='event-study'&&context.eventId?'Active Events':active.area;
setCaseReturn(query.get('caseId'));
buildForm();
const saved=savedStudies();
window.addEventListener('hashchange',()=>{if(location.hash.slice(1)!==mode)location.reload();});
$('labForm').addEventListener('submit',async event=>{
 event.preventDefault();latest=null;$('labDownload').hidden=true;$('labOutput').replaceChildren();
 const status=$('labStatus');
 try{
  fields.disabled=true;$('labRun').disabled=true;status.textContent='Running research…';
  const request=await requestInputs();
  if(val('saveLabel'))request.saveLabel=val('saveLabel');
  latest=await api('/api/quant-lab/run',request);render(latest);$('labDownload').hidden=false;
  if(latest.savedRun&&saved?.panel.open)void saved.load();
  status.textContent=latest.status==='available'?(latest.savedRun?'Study complete and saved.':'Study complete.'):latest.status==='pending'?'Event outcomes are pending or unavailable.':'Study reported limited coverage or infeasible inputs.';
 }catch(error){status.textContent=error.name==='TimeoutError'?'The research request timed out. Check data provider status and try again.':error.message;}
 finally{fields.disabled=false;$('labRun').disabled=false;}
});
$('labDownload').addEventListener('click',()=>{
 if(!latest)return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'}));
 const a=node('a');a.href=url;a.download='tradescope-'+tool+'.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
});
})();
