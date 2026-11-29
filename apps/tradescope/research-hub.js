/* Research navigation shell. Child workspaces are loaded lazily and retained. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const root=document.documentElement;
const contextKey='tradescope.research.symbol.v1';
if(new URLSearchParams(location.search).get('embed')==='1')root.dataset.shellEmbed='true';
const sections={
 company:{label:'Company research',description:'Company fundamentals, research alerts, screening and historical context.',pages:[
  {id:'company-research',label:'Company & issuer research',title:'Company and issuer research',src:'/?embed=1&workspace=research&researchTab=company',frameGroup:'research-workspace',researchTab:'company'},
  {id:'financial-trends',label:'Financial trends',title:'Quarterly and annual financial trends',src:'/market-hub.html?embed=1&view=financials&period=quarterly'}]},
 markets:{label:'Markets',description:'Market overview, company dashboards, comparisons, financials and macro context.',pages:[
  {id:'market-data',label:'Market data',title:'Market data and analytics',src:'/market-hub.html?embed=1'}]},
 disruption:{label:'Disruption research',description:'Move from observed events and commodity sources to geographic exposure evidence.',pages:[
  {id:'global-events',label:'Global events',title:'Global event intelligence',src:'/event-portal.html?embed=1'},
  {id:'commodities',label:'Commodity research',title:'Commodity disruption research',src:'/commodity.html?embed=1'},
  {id:'geo-exposure',label:'Geographic exposure',title:'Geographic exposure research',src:'/geo-exposure.html?embed=1'},
  {id:'event-study',label:'Event study',title:'Event and market-reaction study',src:'/?embed=1&workspace=intel'},
  {id:'historical-analogues',label:'Historical analogues',title:'Historical and thematic event analogues',src:'/?embed=1&workspace=research&researchTab=analogues',frameGroup:'research-workspace',researchTab:'analogues'},
  {id:'crisis-climate',label:'Crisis & climate',title:'Crisis, climate and economic transmission research',src:'/?embed=1&workspace=research&researchTab=crisis',frameGroup:'research-workspace',researchTab:'crisis'}]},
 sources:{label:'Data sources',description:'Check provider readiness, inspect official economic series and review captured evidence.',pages:[
  {id:'source-status',label:'Source status',title:'Data source control center',src:'/source-control.html?embed=1'},
  {id:'fred',label:'FRED / macro data',title:'FRED and ALFRED research',src:'/fred-research.html?embed=1'},
  {id:'evidence-ledger',label:'Evidence ledger',title:'Evidence capture ledger',src:'/evidence-ledger.html?embed=1'}]},
 transmission:{label:'Economic transmission',description:'Trace event-to-sector hypotheses and review the evidence behind issuer exposure.',pages:[
  {id:'transmission-lab',label:'Transmission pathways',title:'Economic transmission lab',src:'/transmission-lab.html?embed=1'},
  {id:'exposure-proof',label:'Exposure proof',title:'Issuer exposure proof review',src:'/exposure-review.html?embed=1'}]},
 investigations:{label:'Investigations',description:'Keep sourced events, market observations, analyst notes and evidence gaps in one case record.',pages:[
  {id:'case-workbench',label:'Case workbench',title:'Investigation case workbench',src:'/?embed=1&workspace=cases'}]}
};
const frames=new Map(),frameGroups=new Map(),lastPageBySection=new Map();
const sectionButtons=new Map();
let activeSection=null,activePage=null;
function contextSymbol(){
 try{const value=localStorage.getItem(contextKey);return typeof value==='string'&&/^[A-Z][A-Z0-9.-]{0,11}$/.test(value)?value:null;}catch{return null;}
}
function updateContext(){
 const symbol=contextSymbol();
 $('sharedContext').textContent=symbol?'Shared issuer context: '+symbol+' · carried between Company Research and Markets':'Shared issuer context: none selected';
}
function saveLocation(section,page){
 const url=new URL(location.href);
 url.searchParams.set('section',section);url.searchParams.set('page',page);
 history.replaceState(null,'',url.pathname+url.search+url.hash);
}
function updateBreadcrumb(section,page){
 const group=sections[section],tool=group.pages.find(item=>item.id===page);
 $('areaTitle').textContent=group.label;
 $('areaDescription').textContent=group.description;
 document.title='TradeScope | '+group.label+' · '+tool.label;
}
function notifyTheme(frame){
 if(frame?.contentWindow)frame.contentWindow.postMessage({type:'research-hub-theme',theme:root.dataset.theme==='light'?'light':'dark'},location.origin);
}
function notifyResearchTab(frame,page){
 const tool=Object.values(sections).flatMap(section=>section.pages).find(item=>item.id===page);
 if(tool?.researchTab&&frame?.contentWindow)frame.contentWindow.postMessage({type:'research-hub-research-tab',tab:tool.researchTab},location.origin);
}
function createFrame(tool){
 const frame=document.createElement('iframe');
 frame.title=tool.title;frame.loading='lazy';frame.referrerPolicy='same-origin';
 frame.dataset.page=tool.id;frame.src=tool.src;
 frame.addEventListener('load',()=>{notifyTheme(frame);notifyResearchTab(frame,frame.dataset.page);});
 frames.set(tool.id,frame);$('researchFrameDeck').append(frame);return frame;
}
function setPage(section,page,{update=true}={}){
 const tool=sections[section]?.pages.find(item=>item.id===page);
 if(!tool)return;
 activeSection=section;activePage=page;lastPageBySection.set(section,page);
 for(const button of $('researchPages').querySelectorAll('[data-page]')){
  const selected=button.dataset.page===page;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
 }
 for(const frame of frames.values())frame.hidden=frame.dataset.page!==page;
 let frame=frames.get(page);
 if(!frame&&tool.frameGroup&&frameGroups.has(tool.frameGroup)){
  frame=frameGroups.get(tool.frameGroup);frames.set(page,frame);
 }
 if(!frame){
  frame=createFrame(tool);
  if(tool.frameGroup)frameGroups.set(tool.frameGroup,frame);
 }
 frame.title=tool.title;frame.dataset.page=page;frame.hidden=false;notifyResearchTab(frame,page);
 const placeholder=$('researchFrameDeck').querySelector('.frame-placeholder');
 if(placeholder)placeholder.hidden=true;
 notifyTheme(frame);
 updateBreadcrumb(section,page);
 if(update)saveLocation(section,page);
}
function renderPages(section,page){
 const list=$('researchPages');list.replaceChildren();
 for(const tool of sections[section].pages){
  const button=document.createElement('button');
  button.type='button';button.role='tab';button.id='research-page-'+tool.id;button.dataset.page=tool.id;
  button.setAttribute('aria-controls','researchFrameDeck');button.textContent=tool.label;
  button.addEventListener('click',()=>setPage(section,tool.id));
  button.addEventListener('keydown',event=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   event.preventDefault();const buttons=[...list.querySelectorAll('[data-page]')];
   const index=buttons.indexOf(button),next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
    (index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
   buttons[next].focus();buttons[next].click();
  });
  list.append(button);
 }
 setPage(section,page,{update:false});
}
function setSection(section,{page=null,update=true}={}){
 if(!sections[section])return;
 activeSection=section;
 for(const [id,button] of sectionButtons){
  const selected=id===section;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
 }
 const next=sections[section].pages.some(item=>item.id===page)?page:
  lastPageBySection.get(section)||sections[section].pages[0].id;
 renderPages(section,next);
 if(update)saveLocation(section,next);
}
for(const [id,section] of Object.entries(sections)){
 const button=document.createElement('button');
 button.type='button';button.role='tab';button.id='research-section-'+id;
 button.setAttribute('aria-controls','researchFrameDeck');button.dataset.section=id;button.textContent=section.label;
 button.addEventListener('click',()=>setSection(id));
 button.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();const buttons=[...$('researchSections').querySelectorAll('[data-section]')];
  const index=buttons.indexOf(button),next=event.key==='Home'?0:event.key==='End'?buttons.length-1:
   (index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
  buttons[next].focus();buttons[next].click();
 });
 $('researchSections').append(button);sectionButtons.set(id,button);
}
window.addEventListener('message',event=>{
 if(event.origin!==location.origin)return;
 const frame=[...frames.values()].find(item=>item.contentWindow===event.source);if(!frame)return;
 if(event.data?.type==='research-hub-height'&&Number.isFinite(event.data.height)){
  frame.style.height=Math.max(500,Math.min(8000,Math.ceil(event.data.height)))+'px';
 }
 if(event.data?.type==='research-hub-navigate'&&sections[event.data.section]&&
 sections[event.data.section].pages.some(item=>item.id===event.data.page)){
 setSection(event.data.section,{page:event.data.page});
 }
});
function applyTheme(theme,persist=true){
 if(theme!=='dark'&&theme!=='light')return;
 root.dataset.theme=theme;root.style.colorScheme=theme;
 const button=$('researchThemeToggle');
 button.textContent=theme==='dark'?'☀ LIGHT':'◐ DARK';
 button.setAttribute('aria-label','Switch to '+(theme==='dark'?'light':'dark')+' theme');
 if(persist)try{localStorage.setItem('tradescope.theme.v1',theme);}catch{}
 for(const frame of frames.values())notifyTheme(frame);
}
$('researchThemeToggle').addEventListener('click',()=>applyTheme(root.dataset.theme==='dark'?'light':'dark'));
window.addEventListener('storage',event=>{
 if(event.key==='tradescope.theme.v1'&&(event.newValue==='dark'||event.newValue==='light'))applyTheme(event.newValue,false);
 if(event.key===contextKey)updateContext();
});
updateContext();
const query=new URLSearchParams(location.search),requestedSection=query.get('section'),requestedPage=query.get('page');
setSection(sections[requestedSection]?requestedSection:'company',{page:requestedPage,update:false});
applyTheme(root.dataset.theme==='light'?'light':'dark',false);
})();
