/* Shared workspace navigation and bookmarkable tool routes. */
(()=>{
'use strict';
const TREE=[
 {id:'markets',label:'Markets',sections:[
  {id:'surveillance',label:'Surveillance',tools:[
   {id:'monitor',label:'Market Monitor',href:'/#monitor'},
   {id:'blotter',label:'Trade Blotter',href:'/#blotter'},
   {id:'feed-health',label:'Feed Integrity',href:'/#feed-health'},
   {id:'recordings',label:'Capture & Replay',href:'/market-capture.html'},
   {id:'replay',label:'Replay Lab',href:'/#replay'},
   {id:'mbo-replay',label:'Order Book Replay',href:'/quant-lab.html#mbo-replay'},
   {id:'quant-strategy',label:'Strategy Replay',href:'/quant-lab.html#strategy'}]},
  {id:'market-data',label:'Market Data',tools:[
   {id:'overview',label:'Market Dashboard',href:'/market-hub.html#overview'},
   {id:'dashboard',label:'Stock Dashboard',href:'/market-hub.html#dashboard'},
   {id:'compare',label:'Compare',href:'/market-hub.html#compare'},
   {id:'financials',label:'Financials',href:'/market-hub.html#financials'},
   {id:'watchlists',label:'Watchlists',href:'/market-hub.html#watchlists'},
   {id:'etfs',label:'ETF Themes',href:'/market-hub.html#themes'},
   {id:'macro',label:'Macro',href:'/market-hub.html#macro'},
   {id:'data-coverage',label:'Historical Coverage',href:'/research-data.html#coverage'},
   {id:'cpi-releases',label:'CPI Releases',href:'/research-data.html#releases'},
   {id:'futures-statistics',label:'Futures Statistics',href:'/research-data.html#futures'},
   {id:'option-chain',label:'Options Chain',href:'/research-data.html#options'},
   {id:'quant-stress',label:'Watchlist Stress Test',href:'/quant-lab.html#stress'},
   {id:'quant-factors',label:'Factor Exposure',href:'/quant-lab.html#factors'},
   {id:'quant-allocation',label:'Allocation Comparison',href:'/quant-lab.html#allocation'},
   {id:'quant-rates',label:'Rates and Duration',href:'/quant-lab.html#rates'},
   {id:'quant-options',label:'Options Calculator',href:'/quant-lab.html#options'},
   {id:'quant-volatility',label:'Volatility Study',href:'/quant-lab.html#volatility'},
   {id:'quant-pairs',label:'Pairs Research',href:'/quant-lab.html#pairs'}]},
  {id:'signals',label:'Signals & Screens',tools:[
   {id:'signals',label:'Signal Research',href:'/#research/signals'},
   {id:'screener',label:'Screener',href:'/#research/screener'},
   {id:'atlas',label:'Market Atlas',href:'/#research/atlas'},
   {id:'monitoring',label:'Local Monitoring',href:'/#research/monitoring'},
   {id:'market-screener',label:'Market Screener',href:'/market-hub.html#screener'}]}]},
 {id:'companies',label:'Company Research',sections:[
  {id:'issuer',label:'Issuer Research',tools:[
   {id:'company',label:'Company Metrics',href:'/#research/company'},
   {id:'filings',label:'SEC Filing Reader',href:'/#research/filings'},
   {id:'discovery',label:'Issuer Discovery',href:'/#research/discovery'},
   {id:'corporate-precursors',label:'Corporate Precursor Monitor',href:'/corporate-precursor.html'},
   {id:'news-first-seen',label:'News First-Seen Replay',href:'/corporate-precursor.html#precursor-chronology'}]},
  {id:'investigations',label:'Investigations',tools:[
   {id:'cases',label:'Case Queue',href:'/#cases'},
   {id:'assistant',label:'Evidence Assistant',href:'/#assist'},
   {id:'proof',label:'Exposure Proof',href:'/exposure-review.html'}]},
  {id:'facilities',label:'Facility Intelligence',tools:[
   {id:'facility-crosswalk',label:'Company–Facility Crosswalk',href:'/facility-exposure.html'},
   {id:'facility-candidates',label:'Event Proximity Candidates',href:'/facility-exposure.html#event-matches'},
   {id:'relationship-verification',label:'Relationship Evidence Review',href:'/relationship-verification.html'},
   {id:'effective-timeline',label:'Effective-Date Timeline',href:'/relationship-verification.html#relationship-timeline'},
   {id:'entity-graph',label:'Official Entity Graph',href:'/entity-graph.html'},
   {id:'source-contracts',label:'Source Contract Diagnostics',href:'/entity-graph.html#provider-contracts'},
   {id:'source-corroboration',label:'Source Corroboration Dossier',href:'/corroboration-case.html'},
   {id:'source-challenges',label:'Anti-Agent Evidence Challenges',href:'/corroboration-case.html#case-challenges'}]}]},
 {id:'events',label:'Global Events',sections:[
  {id:'event-radar',label:'Event Radar',tools:[
   {id:'terminal-events',label:'Event Stream',href:'/#intel'},
   {id:'global-event-universe',label:'Event Universe',href:'/event-portal.html'},
   {id:'global-feed',label:'Captured Global Feed',href:'/event-portal.html#global-feed'},
   {id:'precursor-radar',label:'Precursor Radar',href:'/event-portal.html#precursor-radar'},
   {id:'mechanism-radar',label:'Mechanism-First Radar',href:'/mechanism-radar.html'},
   {id:'mechanism-ensopath',label:'ENSO Economic Mechanisms',href:'/mechanism-radar.html#mechanism-replay'},
   {id:'noaa-numerical-precursors',label:'NOAA Numerical ENSO Signals',href:'/climate-numeric.html'},
   {id:'noaa-precursor-vintages',label:'Numeric Source Revision Audit',href:'/climate-numeric.html#numeric-asof'},
   {id:'aviation',label:'FAA Case & Precursors',href:'/event-portal.html#case-study'}]},
  {id:'transmission',label:'Economic Transmission',tools:[
   {id:'transmission-lab',label:'Transmission Lab',href:'/transmission-lab.html'},
   {id:'dynamic-exposure-graph',label:'Dynamic Causal Exposure Graph',href:'/dynamic-exposure.html'},
   {id:'exposure-review-paths',label:'Exposure & Anti-Agent Paths',href:'/dynamic-exposure.html#exposure-network'},
   {id:'exposure-proof-gates',label:'Dynamic Anti-Agent Proof Gaps',href:'/dynamic-exposure.html#exposure-adversarial'},
   {id:'commodity',label:'Commodity Disruptions',href:'/commodity.html'},
   {id:'geo-exposure',label:'Geographic Exposure',href:'/geo-exposure.html'},
   {id:'hazard-footprints',label:'Official Hazard Polygons',href:'/hazard-footprints.html'},
   {id:'hazard-revisions',label:'Hazard Source Revisions',href:'/hazard-footprints.html#hazard-history'},
   {id:'usgs-shakemap-mmi',label:'USGS ShakeMap Site Intensity',href:'/usgs-shakemap.html'},
   {id:'usgs-mmi-history',label:'Shaking Source Revisions',href:'/usgs-shakemap.html#shakemap-history'}]},
  {id:'historical',label:'Historical Research',tools:[
   {id:'analogues',label:'Event Analogues',href:'/#research/analogues'},
   {id:'crisis',label:'Crisis & Climate',href:'/#research/crisis'},
   {id:'quant-event-study',label:'Event Study',href:'/quant-lab.html#event-study'},
   {id:'vintage',label:'FRED / ALFRED',href:'/fred-research.html'}]}]},
 {id:'agents',label:'Research Agents',sections:[
  {id:'agent-workbench',label:'Agent Workbench',tools:[
   {id:'agent-desk',label:'Research Agent Desk',href:'/agent-desk.html'},
   {id:'anti-agent',label:'Independent Anti-Agent',href:'/agent-desk.html#anti-agent'}]},
  {id:'agent-review',label:'Research Review',tools:[
   {id:'agent-runs',label:'Saved Research Runs',href:'/agent-desk.html#saved-runs'},
   {id:'agent-validation',label:'Evidence Validation',href:'/agent-validation.html'},
   {id:'prospective-review',label:'Prospective Review',href:'/agent-validation.html#prospective-protocol'},
   {id:'outcome-evidence',label:'Official Evidence Archive',href:'/agent-validation.html#official-source-evidence'},
   {id:'dataset-export',label:'Dataset Export',href:'/agent-validation.html#dataset-export'}]}]},
 {id:'operations',label:'Research Operations',sections:[
  {id:'sources',label:'Sources & Provenance',tools:[
   {id:'source-control',label:'Source Control',href:'/source-control.html'},
   {id:'autonomous-source-monitor',label:'Autonomous Source Monitoring',href:'/source-monitor.html'},
   {id:'source-monitor-inbox',label:'Source Alert Review Inbox',href:'/source-monitor.html#monitor-alerts'},
   {id:'source-monitor-audit',label:'Source Check Audit',href:'/source-monitor.html#monitor-audit'},
   {id:'evidence-ledger',label:'Evidence Ledger',href:'/evidence-ledger.html'}]}
 ]}
];
const tools=[];
for(const group of TREE)for(const section of group.sections)for(const tool of section.tools){
 tools.push({group:group.id,section:section.id,groupLabel:group.label,sectionLabel:section.label,...tool});
}
const rootPath=p=>p==='/index.html'?'/':p||'/';
function resolve(pathname='/',hash=''){
 const route=rootPath(pathname)+(hash||'');
 return tools.find(x=>x.href===route)
   ||tools.find(x=>rootPath(x.href.split('#')[0])===rootPath(pathname))
   ||tools[0];
}
const byId=new Map(tools.map(tool=>[tool.id,tool]));
const workspaces=[
 {id:'markets',label:'Markets',default:'overview',tabs:[
  {id:'overview',label:'Overview',related:['etfs']},
  {id:'market-screener',label:'Screener',related:['screener','atlas']},
  {id:'watchlists',label:'Watchlists',related:['signals','monitoring','quant-stress','quant-factors','quant-allocation']},
  {id:'macro',label:'Macro',related:['vintage','cpi-releases','data-coverage','futures-statistics','quant-rates']},
  {id:'monitor',label:'Intraday',related:['blotter','feed-health','replay','recordings','quant-strategy','mbo-replay']}
 ]},
 {id:'companies',label:'Companies',default:'dashboard',tabs:[
  {id:'dashboard',label:'Price',related:['compare','option-chain','quant-options','quant-volatility','quant-pairs']},
  {id:'financials',label:'Financials',related:['company']},
  {id:'filings',label:'Filings & News',related:['discovery','corporate-precursors','news-first-seen']},
  {id:'facility-crosswalk',label:'Facilities',related:['facility-candidates','relationship-verification','effective-timeline','entity-graph','source-contracts','proof','source-corroboration','source-challenges']}
 ]},
 {id:'events',label:'Events & Climate',default:'global-feed',tabs:[
  {id:'global-feed',label:'Active Events',related:['global-event-universe','terminal-events','precursor-radar','dynamic-exposure-graph','exposure-review-paths','exposure-proof-gates','geo-exposure','hazard-footprints','hazard-revisions','usgs-shakemap-mmi','usgs-mmi-history']},
  {id:'crisis',label:'Case Library',related:['analogues','aviation','quant-event-study']},
  {id:'noaa-numerical-precursors',label:'Climate Signals',related:['noaa-precursor-vintages','mechanism-radar','mechanism-ensopath','transmission-lab','commodity']}
 ]}
];
const symbolPattern=/^[A-Z][A-Z0-9.-]{0,11}$/;
const eventPattern=/^(?:USGS|NASA_EONET|FAA_NAS_STATUS):[A-Za-z0-9_.:-]{1,150}$/;
const utcPattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const symbolRoutes=new Set(['dashboard','compare','financials','company','filings','corporate-precursors','news-first-seen','option-chain','quant-factors','quant-options','quant-volatility','quant-pairs','quant-strategy']);
const eventRoutes=new Set(['global-feed','dynamic-exposure-graph','exposure-review-paths','exposure-proof-gates','agent-desk','anti-agent','analogues','quant-event-study','quant-stress']);
function readContext(search=''){
 const query=new URLSearchParams(search),symbol=query.get('symbol'),eventId=query.get('eventId'),asOf=query.get('asOf');
 return {
  symbol:symbolPattern.test(symbol||'')?symbol:'',
  eventId:eventPattern.test(eventId||'')?eventId:'',
  asOf:asOf&&utcPattern.test(asOf)&&Number.isFinite(Date.parse(asOf))?asOf:''
 };
}
function destination(id,context={}){
 const tool=byId.get(id);
 const url=new URL(tool.href,'https://tradescope.local');
 if(symbolRoutes.has(id)&&symbolPattern.test(context.symbol||''))url.searchParams.set('symbol',context.symbol);
 if(eventRoutes.has(id)&&eventPattern.test(context.eventId||'')){
  url.searchParams.set('eventId',context.eventId);
  if(utcPattern.test(context.asOf||'')&&Number.isFinite(Date.parse(context.asOf)))url.searchParams.set('asOf',context.asOf);
 }
 return url.pathname+url.search+url.hash;
}
function workspaceSelection(id){
 for(const workspace of workspaces){
  const tab=workspace.tabs.find(x=>x.id===id||x.related.includes(id));
  if(tab)return {workspace,tab};
 }
 return {workspace:null,tab:null};
}
const model={tree:TREE,tools,workspaces,resolve,readContext,destination,workspaceSelection};
if(typeof window!=='undefined')window.TradeScopeNavigationModel=model;
if(typeof document==='undefined'||!document.body)return;
const header=document.querySelector('header');
if(!header)return;
const nativeNav=header.querySelector('nav:not(.ts-hierarchy-nav)');
if(nativeNav){nativeNav.hidden=true;nativeNav.setAttribute('aria-hidden','true');}
const shell=document.createElement('section');shell.className='ts-hierarchy';shell.setAttribute('aria-label','TradeScope navigation');
shell.id='researchosNavigation';
document.body.classList?.add('ts-shell-active');
header.classList.add('ts-workspace-header');
header.insertAdjacentElement('afterend',shell);
const isRoot=()=>rootPath(window.location.pathname)==='/';
const $=selector=>document.querySelector(selector);
const context=()=>readContext(window.location.search);
const isPreview=$('meta[name="tradescope-iex-transport"]')?.content==='snapshot';
const create=(tag,label)=>{
 const node=document.createElement(tag);
 if(label)node.textContent=label;
 return node;
};
let searchSequence=0;
function navigate(event,anchor){
 const target=new URL(anchor.href,window.location.origin);
 if(!isRoot()||target.pathname!==window.location.pathname||target.search!==window.location.search||
    event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 if(window.location.hash!==target.hash)window.history.pushState(null,'',target.pathname+target.search+target.hash);
 onLocationChange();
 const toggle=shell.querySelector?.('.ts-view-toggle');
 const focusTarget=toggle?.getClientRects().length?toggle:shell.querySelector?.('.ts-section-nav .is-selected');
 focusTarget?.focus({preventScroll:true});
}
function navLink(id,label,current=false,selection=context()){
 const a=create('a',label??byId.get(id).label);
 a.className='ts-hierarchy-tab';
 a.dataset.navItem=id;
 a.href=destination(id,selection);
 if(current){a.classList.add('is-selected');a.setAttribute('aria-current',current===true?'page':current);}
 a.addEventListener('click',event=>navigate(event,a));
 return a;
}
function navigation(label,className){
 const nav=create('nav');
 nav.className=className;
 nav.setAttribute('aria-label',label);
 return nav;
}
function tickerSearch(){
 const form=create('form');form.className='ts-ticker-search';form.setAttribute('role','search');
 const input=create('input');input.type='search';input.placeholder='Ticker or company';input.maxLength=100;
 input.setAttribute('aria-label','Find a ticker or company');input.autocomplete='off';
 if(isPreview)input.placeholder='Ticker symbol';
 const button=create('button','Search');button.type='submit';button.className='ts-hierarchy-tab';
 const results=create('div');results.className='ts-ticker-results';results.hidden=true;results.setAttribute('aria-live','polite');
 form.append(input,button,results);
 input.addEventListener('input',()=>{searchSequence++;results.hidden=true;});
 form.addEventListener('keydown',event=>{
  if(event.key==='Escape'){searchSequence++;results.hidden=true;input.focus();}
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();const query=input.value.trim();
  if(!query)return;
  const sequence=++searchSequence;
  results.hidden=false;results.textContent='Searching…';
  if(isPreview){
   const symbol=query.toUpperCase();
   results.replaceChildren(symbolPattern.test(symbol)?navLink('dashboard','Check '+symbol+' snapshot',false,{symbol}):
    create('span','Enter a ticker symbol. Company name search needs the TradeScope backend.'));
   return;
  }
  try{
   const response=await fetch('/api/discovery/search?'+new URLSearchParams({q:query,limit:8}),{cache:'no-store'});
   if(!response.ok)throw Error('Search unavailable');
   const payload=await response.json();
   if(sequence!==searchSequence)return;
   const entries=(payload.results||[]).filter(item=>symbolPattern.test(item.symbol));
   results.replaceChildren(...entries.map(item=>navLink('dashboard',item.symbol+' · '+(item.name||item.symbol),false,{symbol:item.symbol})));
   if(!entries.length)results.textContent='No matching companies.';
  }catch{
   if(sequence!==searchSequence)return;
   const symbol=query.toUpperCase();
   results.replaceChildren(symbolPattern.test(symbol)?navLink('dashboard','Open '+symbol,false,{symbol}):create('span','Company search is unavailable.'));
  }
 });
 return form;
}
function toolDirectory(){
 const details=create('details');details.className='ts-tool-directory';
 details.append(create('summary','Settings & tools'));
 const panel=create('div');panel.className='ts-tool-directory-panel';
 const filter=create('input');filter.type='search';filter.placeholder='Filter tools';filter.setAttribute('aria-label','Filter tools');
 const list=navigation('Tool directory','ts-tool-directory-list');
 const shortcuts=[
  ['source-control','Data sources'],['cases','Investigations'],['agent-desk','Research agents']
 ];
 function update(){
  const query=filter.value.trim().toLowerCase();
  const sections=[];
  if(!query){
   const quick=create('div');quick.className='ts-tool-shortcuts';
   for(const [id,label] of shortcuts)quick.append(navLink(id,label));
   sections.push(quick);
  }
  for(const group of TREE){
   const matches=group.sections.flatMap(section=>section.tools.filter(tool=>
    !query||(tool.label+' '+section.label+' '+group.label).toLowerCase().includes(query)));
   if(!matches.length)continue;
   const section=create('details');section.className='ts-tool-group';section.open=Boolean(query);
   section.append(create('summary',group.label));
   for(const tool of matches)section.append(navLink(tool.id));
   sections.push(section);
  }
  list.replaceChildren(...(sections.length?sections:[create('span','No matching tools.')]));
 }
 filter.addEventListener('input',update);
 panel.append(filter,list);details.append(panel);update();
 return details;
}
const relatedLabels={
 screener:'Advanced Rules',vintage:'FRED / ALFRED Vintages',
 'corporate-precursors':'Company News'
};
function workspaceViews(active,workspace,tab){
 const group=TREE.find(item=>item.id===active.group);
 const section=group.sections.find(item=>item.id===active.section);
 const options=workspace?.tabs??section.tools;
 const selected=tab??active;
 const area=create('div');area.className='ts-local-navigation';
 const sections=navigation((workspace?.label??section.label)+' views','ts-section-nav');
 sections.id='ts-workspace-views';
 for(const item of options){
  const current=item.id===active.id?'page':item.id===selected.id?'location':false;
  sections.append(navLink(item.id,item.label,current));
 }
 const title=active.id===selected.id?selected.label:active.label;
 const toggle=create('button',title);toggle.type='button';toggle.className='ts-hierarchy-tab ts-view-toggle';
 toggle.setAttribute('aria-label','Choose view, current '+title);
 toggle.setAttribute('aria-controls',sections.id);toggle.setAttribute('aria-expanded','false');
 toggle.addEventListener('click',()=>toggle.setAttribute('aria-expanded',toggle.getAttribute('aria-expanded')==='true'?'false':'true'));
 area.append(toggle,sections);
 const ids=tab?.related??group.sections.filter(item=>item!==section).flatMap(item=>item.tools.map(tool=>tool.id));
 if(ids.length){
  const related=create('details');related.className='ts-related-tools';
  const summary=create('summary');
  const label=create('span','Related tools');label.className='ts-related-label';summary.append(label);
  if(active.id!==selected.id){
   const current=create('span',active.label);current.className='ts-related-current';summary.append(current);
   related.classList.add('has-current');
   summary.setAttribute('aria-label','Related tools, current '+active.label);
  }
  const list=navigation(selected.label+' related tools','ts-related-list');
  const featured=ids.filter((id,index)=>index<3||id===active.id);
  for(const id of featured)list.append(navLink(id,relatedLabels[id],active.id===id));
  const remaining=ids.filter(id=>!featured.includes(id));
  if(remaining.length){
   const more=create('details');more.className='ts-tool-group';
   more.append(create('summary','More for '+selected.label));
   for(const id of remaining)more.append(navLink(id,relatedLabels[id]));
   list.append(more);
  }
  related.append(summary,list);area.append(related);
 }
 return area;
}
function render(){
 const active=resolve(window.location.pathname,window.location.hash);
 const {workspace,tab}=workspaceSelection(active.id);
 const primary=navigation('Workspaces','ts-hierarchy-nav');
 for(const area of workspaces){
  const link=navLink(area.default,area.label,workspace?.id===area.id);
  link.dataset.workspace=area.id;
  if(workspace?.id===area.id)link.setAttribute('aria-current','location');
  primary.append(link);
 }
 const row=create('div');row.className='ts-hierarchy-row';
 row.append(primary,tickerSearch(),toolDirectory());
 shell.replaceChildren(row,workspaceViews(active,workspace,tab));
 if(isPreview&&['global-feed','global-event-universe','noaa-numerical-precursors','source-control',
    'autonomous-source-monitor','source-monitor-inbox','source-monitor-audit','cases','agent-desk','agent-runs'].includes(active.id)){
  const note=create('p','This view needs the TradeScope backend for source data or saved records. ');
  note.className='ts-preview-note';
  note.append(navLink('overview','See available IEX quotes'));
  shell.append(note);
 }
}
function applyLocalRoute(){
 if(!isRoot())return;
 const value=window.location.hash.replace(/^#/,'');
 let nav='monitor',tab=null,focus=null;
 if(['blotter','replay','intel','cases'].includes(value))nav=value;
 else if(value==='assist'){nav='cases';focus='#assistPanel';}
 else if(value==='feed-health'){
  nav='monitor';focus='.feed-health';
  const button=$('#feedHealthToggle');
  if(button?.getAttribute('aria-expanded')==='false')button.click();
 }
 else if(value.startsWith('research/')){
  const part=value.slice('research/'.length);
  if(!/^(company|signals|screener|atlas|monitoring|filings|discovery|crisis|analogues)$/.test(part))return;
  nav='research';tab=part;
 }else if(value&&value!=='monitor')return;
 if(tab)window.TradeScopeResearch?.setLinkContext(context(),tab);
 const legacy=$('.legacy-navigation [data-nav="'+nav+'"]');
 legacy?.click();
 if(tab)$('[data-research-tab="'+tab+'"]')?.click();
 if(focus&&typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(()=>{
  $(focus)?.scrollIntoView?.({block:'start',behavior:'smooth'});
  if(value==='assist')$('#assistQuestion')?.focus?.({preventScroll:true});
 });
}
function onLocationChange(){applyLocalRoute();render();}
window.addEventListener('popstate',onLocationChange);
window.addEventListener('hashchange',onLocationChange);
document.addEventListener('tradescope:navigation-context',render);
document.addEventListener('click',event=>{
 const keptOpen=event.target.closest('.ts-tool-directory,.ts-related-tools');
 for(const disclosure of shell.querySelectorAll('details[open]'))if(disclosure!==keptOpen)disclosure.open=false;
 const toggle=shell.querySelector('.ts-view-toggle');
 if(!event.target.closest('.ts-local-navigation'))toggle?.setAttribute('aria-expanded','false');
});
shell.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 const disclosure=event.target.closest('details[open]');
 if(disclosure){disclosure.open=false;disclosure.querySelector('summary').focus();return;}
 const toggle=shell.querySelector('.ts-view-toggle[aria-expanded="true"]');
 if(toggle){toggle.setAttribute('aria-expanded','false');toggle.focus();}
});
document.addEventListener('click',event=>{
 const tab=event.target.closest?.('[data-research-tab]');
 if(!isRoot()||!tab)return;
 const dest='/#research/'+tab.dataset.researchTab;
 if(window.location.hash!==dest.slice(1))window.history.replaceState(null,'','/'+window.location.search+dest.slice(1));
 render();
});
onLocationChange();
})();
