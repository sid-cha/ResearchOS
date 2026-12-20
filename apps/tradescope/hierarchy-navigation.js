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
   {id:'portfolio',label:'Portfolio positions',href:'/market-hub.html#portfolio'},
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
  {id:'screener',label:'Universal Screener',related:['market-screener','atlas']},
  {id:'watchlists',label:'Watchlists',related:[]},
  {id:'macro',label:'Macro',related:['vintage','cpi-releases','data-coverage','futures-statistics','quant-rates']},
  {id:'monitor',label:'Live Terminal',related:['blotter','feed-health']},
  {id:'dashboard',label:'Price & Compare',related:['compare','option-chain']},
  {id:'financials',label:'Financials',related:['company']},
  {id:'filings',label:'Filings & News',related:['discovery','corporate-precursors','news-first-seen']},
  {id:'facility-crosswalk',label:'Facilities',related:['facility-candidates','relationship-verification','effective-timeline','entity-graph','source-contracts','proof','source-corroboration','source-challenges']}
 ]},
 {id:'events',label:'Intelligence',default:'global-feed',tabs:[
  {id:'global-feed',label:'Active Events',related:['global-event-universe','terminal-events','precursor-radar','dynamic-exposure-graph','exposure-review-paths','exposure-proof-gates','geo-exposure','hazard-footprints','hazard-revisions','usgs-shakemap-mmi','usgs-mmi-history']},
  {id:'crisis',label:'Case Library',related:['analogues','aviation','quant-event-study']},
  {id:'noaa-numerical-precursors',label:'Climate & Commodities',related:['noaa-precursor-vintages','mechanism-radar','mechanism-ensopath','transmission-lab','commodity']}
 ]},
 {id:'research',label:'AI Research',default:'agent-desk',tabs:[
  {id:'agent-desk',label:'AI Research Desk',related:['anti-agent','agent-runs','assistant']},
  {id:'agent-validation',label:'Research Validation',related:['prospective-review','outcome-evidence','dataset-export']}
 ]},
 {id:'investigations',label:'Investigations',default:'cases',tabs:[
  {id:'cases',label:'Investigations & Evidence',related:['evidence-ledger']}
 ]},
 {id:'quant',label:'Quant Lab',default:'mbo-replay',tabs:[
  {id:'mbo-replay',label:'MarketLab',related:['replay','recordings','quant-strategy']},
  {id:'quant-factors',label:'Quant Lab',related:['quant-pairs','quant-volatility','quant-options']}
 ]},
 {id:'portfolio',label:'Portfolio',default:'portfolio',tabs:[
  {id:'portfolio',label:'Positions & Ledger',related:[]},
  {id:'quant-allocation',label:'Portfolio Analytics',related:['quant-stress']}
 ]},
 {id:'operations',label:'Data Operations',default:'source-control',tabs:[
  {id:'source-control',label:'Data Operations',related:['source-monitor-audit']},
  {id:'signals',label:'Signals & Monitoring',related:['monitoring','autonomous-source-monitor','source-monitor-inbox']}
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
const frame=create('div');frame.className='ts-workspace-frame';
const sidebar=create('aside');sidebar.className='ts-tool-directory';sidebar.id='tradescope-tools';
sidebar.setAttribute('aria-labelledby','tradescope-tools-title');
const content=create('div');content.className='ts-workspace-content';content.id='tradescope-content';
content.tabIndex=-1;
for(let node=shell.nextElementSibling;node;){
 const next=node.nextElementSibling;
 if(!['SCRIPT','STYLE','TEMPLATE'].includes(node.tagName))content.append(node);
 node=next;
}
frame.append(sidebar,content);
shell.insertAdjacentElement('afterend',frame);
sidebar.append(shell);
let searchSequence=0;
function navigate(event,anchor){
 const target=new URL(anchor.href,window.location.origin);
 if(!isRoot()||target.pathname!==window.location.pathname||target.search!==window.location.search||
    event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 if(window.location.hash!==target.hash)window.history.pushState(null,'',target.pathname+target.search+target.hash);
 onLocationChange();
 const focusTarget=sidebar.querySelector('[aria-current="page"]');
 (focusTarget??content).focus({preventScroll:true});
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
function renderDirectory(active){
 const heading=create('h2','All tools');heading.id='tradescope-tools-title';
 const list=navigation('All TradeScope tools','ts-tool-directory-list');
 for(const group of TREE){
  const section=create('section');section.className='ts-tool-group';
  section.append(create('h3',group.label));
  for(const item of group.sections){
   section.append(create('h4',item.label));
   for(const tool of item.tools)section.append(navLink(tool.id,undefined,active.id===tool.id));
  }
  list.append(section);
 }
 const catalog=create('details');catalog.className='ts-catalog-disclosure';
 const summary=create('summary','All tools');catalog.append(summary,heading,list);
 sidebar.replaceChildren(shell,catalog);
}
function workspaceViews(active,workspace,tab){
 const group=TREE.find(item=>item.id===active.group);
 const section=group.sections.find(item=>item.id===active.section);
 const options=workspace?.tabs??section.tools;
 const selected=tab??active;
 const sections=navigation((workspace?.label??section.label)+' views','ts-section-nav');
 for(const item of options){
  const current=item.id===active.id?'page':item.id===selected.id?'location':false;
  sections.append(navLink(item.id,item.label,current));
 }
 return sections;
}
function render(){
 const active=resolve(window.location.pathname,window.location.hash);
 const {workspace,tab}=workspaceSelection(active.id);
 const primary=navigation('Workspaces','ts-hierarchy-nav');
 for(const area of workspaces){
  const disclosure=create('details');disclosure.className='ts-workspace-disclosure';
  disclosure.open=workspace?.id===area.id;
  const summary=create('summary',area.label);summary.dataset.workspace=area.id;
  disclosure.append(summary);
  const activeArea=workspace?.id===area.id;
  const views=navigation(area.label+' views','ts-section-nav');
  for(const item of area.tabs){
   const current=activeArea&&(item.id===active.id?'page':item.id===tab?.id?'location':false);
   views.append(navLink(item.id,item.label,current));
   if(activeArea&&item.id===tab?.id&&item.related.length){
    const related=navigation(item.label+' tools','ts-section-nav ts-related-nav');
    for(const id of item.related)related.append(navLink(id,undefined,active.id===id));
    views.append(related);
   }
  }
  disclosure.append(views);primary.append(disclosure);
 }
 const row=create('div');row.className='ts-hierarchy-row';
 const jump=create('a','All tools');jump.href='#tradescope-tools';jump.className='ts-hierarchy-tab ts-jump-tools';
 const skip=create('a','Skip to workspace');skip.href='#tradescope-content';skip.className='ts-skip-tools';
 for(const [link,target] of [[skip,content],[jump,sidebar]]){
  target.tabIndex=-1;
  link.addEventListener('click',event=>{
   event.preventDefault();
   target.focus();
   target.scrollIntoView({block:'start'});
  });
 }
 row.append(skip,primary,tickerSearch());
 shell.replaceChildren(row);
 renderDirectory(active);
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
 const tab=event.target.closest?.('[data-research-tab]');
 if(!isRoot()||!tab)return;
 const dest='/#research/'+tab.dataset.researchTab;
 if(window.location.hash!==dest.slice(1))window.history.replaceState(null,'','/'+window.location.search+dest.slice(1));
 render();
});
onLocationChange();
})();
