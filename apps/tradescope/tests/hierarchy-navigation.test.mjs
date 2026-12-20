import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const root=new URL('../',import.meta.url);
const read=name=>readFile(new URL(name,root),'utf8');
const js=await read('hierarchy-navigation.js');
const css=await read('hierarchy-navigation.css');
const ctx={window:{},URL,URLSearchParams};
vm.runInNewContext(js,ctx,{timeout:1000});
const model=ctx.window.TradeScopeNavigationModel;
const pages=['index.html','market-hub.html','commodity.html','source-control.html',
 'transmission-lab.html','fred-research.html','evidence-ledger.html',
 'geo-exposure.html','exposure-review.html','event-portal.html','market-capture.html','agent-desk.html','agent-validation.html','facility-exposure.html','relationship-verification.html','entity-graph.html','corroboration-case.html','hazard-footprints.html','usgs-shakemap.html','corporate-precursor.html','mechanism-radar.html','climate-numeric.html','source-monitor.html','dynamic-exposure.html','quant-lab.html','research-data.html'];
const rootTools=new Set(['monitor','blotter','replay','intel','cases','assist','feed-health']);
const researchTabs=new Set(['company','signals','screener','atlas','monitoring','filings','discovery','crisis','analogues']);
const marketTabs=new Set(['overview','dashboard','compare','financials','watchlists','screener','themes','macro']);

test('the complete tool catalog retains unique identifiers and bookmarked routes',()=>{
 assert(model);
 assert.deepEqual(Array.from(model.tree,x=>x.id),['markets','companies','events','agents','operations']);
 assert(model.tree.every(g=>g.sections.length>0&&g.sections.every(s=>s.tools.length>0)));
 assert.equal(new Set(model.tools.map(x=>x.href)).size,model.tools.length);
 assert(model.tools.length>=25);
 assert(model.tools.every(x=>x.group&&x.section&&x.label&&x.href.startsWith('/')));
 assert(model.tools.some(x=>x.href==='/#feed-health'));
 assert(model.tools.some(x=>x.href==='/event-portal.html#case-study'));
});
test('every catalog destination is an existing page or supported first-party panel',async()=>{
 const [html,market,server]=await Promise.all([read('index.html'),read('market-hub.html'),read('server.mjs')]);
 for(const leaf of model.tools){
  const [path,hash='']=leaf.href.split('#');
  if(path==='/'){
   if(rootTools.has(hash))continue;
   assert(hash.startsWith('research/'),leaf.href);
   assert(researchTabs.has(hash.slice('research/'.length)),leaf.href);
   assert(html.includes('data-research-tab="'+hash.split('/')[1]+'"'),leaf.href);
  }else{
   assert(pages.includes(path.slice(1)),leaf.href);
   assert(server.includes("'"+path+"'"),leaf.href);
   if(path==='/market-hub.html'){
    if(hash==='portfolio'){assert(market.includes('id="portfolioRisk"'));continue;}
    assert(marketTabs.has(hash),leaf.href);
    assert(market.includes('data-view="'+hash+'"'),leaf.href);
   }
  }
 }
});
test('URL matching, market hash tabs and legacy home aliases are deterministic',()=>{
 assert.equal(model.resolve('/','#research/filings').id,'filings');
 assert.equal(model.resolve('/index.html','#research/filings').id,'filings');
 assert.equal(model.resolve('/','#feed-health').id,'feed-health');
 assert.equal(model.resolve('/market-hub.html','#financials').id,'financials');
 assert.equal(model.resolve('/event-portal.html','#case-study').id,'aviation');
 assert.equal(model.resolve('/event-portal.html','#event-library').id,'global-event-universe');
 assert.equal(model.resolve('/research-data.html','#futures').id,'futures-statistics');
 assert.equal(model.resolve('/research-data.html','').id,'data-coverage');
 assert.equal(model.resolve('/','#bogus').id,'monitor');
});
test('all user-facing TradeScope pages share the same source-controlled global navigation',async()=>{
 for(const name of pages){
  const html=await read(name);
  assert.match(html,/<link rel="stylesheet" href="\/hierarchy-navigation\.css">/,name);
  assert.match(html,/<script src="\/hierarchy-navigation\.js"><\/script>/,name);
 }
 const home=await read('index.html');
 assert.match(home,/class="primary-nav legacy-navigation"[^>]*hidden/);
 assert.match(home,/<button[^>]*data-nav="research"/);
 assert.match(home,/id="feedProvider"/);
 assert.match(home,/id="feedFreshness"/);
 const server=await read('server.mjs'),staticBuild=await read('scripts/build-static.mjs');
 for(const asset of ['hierarchy-navigation.css','hierarchy-navigation.js']){
  assert(server.includes("'/"+asset+"':'"+asset+"'"));
  assert(staticBuild.includes("'"+asset+"'"));
 }
});
test('workspace grouping keeps seven consolidated workspaces in the primary navigation',()=>{
 assert.deepEqual(Array.from(model.workspaces,w=>w.label),['Markets','Intelligence','AI Research','Investigations','Quant Lab','Portfolio','Data Operations']);
 for(const workspace of model.workspaces){
  assert.equal(model.workspaceSelection(workspace.default).workspace,workspace);
  for(const tool of workspace.tabs){
   assert.equal(model.workspaceSelection(tool.id).tab,tool);
   for(const related of tool.related){
    assert(model.tools.some(route=>route.id===related),related);
    assert.equal(model.workspaceSelection(related).tab,tool);
   }
  }
 }
 assert.equal(model.workspaceSelection('source-control').workspace.id,'operations');
 assert.equal(model.workspaceSelection('agent-desk').workspace.id,'research');
 assert.equal(model.workspaceSelection('screener').tab.label,'Universal Screener');
 assert.equal(model.workspaceSelection('vintage').tab.label,'Macro');
});
test('context routes retain the selected ticker and event cutoff and reject malformed input',()=>{
 const symbol=model.readContext('?symbol=NVDA');
 assert.equal(model.destination('filings',symbol),'/?symbol=NVDA#research/filings');
 assert.equal(model.destination('financials',symbol),'/market-hub.html?symbol=NVDA#financials');
 assert.equal(model.destination('corporate-precursors',symbol),'/corporate-precursor.html?symbol=NVDA');
 assert.equal(model.destination('overview',symbol),'/market-hub.html#overview');
 const context=model.readContext('?eventId=USGS%3Aus7001&asOf=2026-11-13T20%3A53%3A00Z');
 const toGraph=new URL(model.destination('dynamic-exposure-graph',context),'http://localhost');
 assert.equal(toGraph.pathname,'/dynamic-exposure.html');
 assert.deepEqual(Array.from(toGraph.searchParams.entries()),Object.entries({eventId:'USGS:us7001',asOf:'2026-11-13T20:53:00Z'}));
 assert.equal(model.destination('global-feed',model.readContext(toGraph.search)),
  '/event-portal.html?eventId=USGS%3Aus7001&asOf=2026-11-13T20%3A53%3A00Z#global-feed');
 assert.equal(model.destination('agent-desk',model.readContext('?eventId=..%2f.env&asOf=bogus')),'/agent-desk.html');
});
test('shared shell uses native links, an accessible ticker search and an always-open tool directory',()=>{
 class Element {
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.listeners={};this.value='';this.classList={add:()=>{}};}
  append(...items){this.children.push(...items);}
  insertAdjacentElement(position,node){assert.equal(position,'afterend');this.inserted=node;}
  replaceChildren(...items){this.children=items;}
  setAttribute(k,v){this.attributes[k]=v;}
  getAttribute(k){return this.attributes[k];}
  addEventListener(event,fn){this.listeners[event]=fn;}
 }
 const header=new Element('header'),oldNav=new Element('nav');
 header.querySelector=()=>oldNav;
 header.insertAdjacentElement=(pos,node)=>{assert.equal(pos,'afterend');header.inserted=node;};
 const document={body:{},createElement:name=>new Element(name),
  querySelector:selector=>selector==='header'?header:null,addEventListener:()=>{}};
 const window={location:{pathname:'/event-portal.html',hash:'#global-feed',search:'',origin:'http://127.0.0.1:8000'},
  addEventListener:()=>{},requestAnimationFrame:fn=>fn(),history:{pushState(){},replaceState(){}}};
 vm.runInNewContext(js,{window,document,URL,URLSearchParams},{timeout:1000});
 const shell=header.inserted;
 const [row]=shell.children;
 const [,primary,search]=row.children;
 const [directory,content]=shell.inserted.children;
 assert.equal(primary.attributes['aria-label'],'Workspaces');
 assert.deepEqual(Array.from(primary.children,group=>group.children[0].textContent),['Markets','Intelligence','AI Research','Investigations','Quant Lab','Portfolio','Data Operations']);
 assert(primary.children.every(x=>x.tag==='details'));
 assert.equal(primary.children.filter(x=>x.open).length,1);
 assert.equal(primary.children[1].open,true);
 const sections=primary.children[1].children[1];
 assert.deepEqual(Array.from(sections.children.filter(x=>x.tag==='a'),link=>link.textContent),['Active Events','Case Library','Climate & Commodities']);
 assert.equal(sections.children[0].attributes['aria-current'],'page');
 assert.equal(search.attributes.role,'search');
 assert.equal(directory.tag,'aside');
 assert.equal(directory.children[0],shell);
 assert.equal(content.id,'tradescope-content');
 const groups=directory.children[1].children[2].children;
 assert(groups.every(group=>group.tag==='section'));
 const links=groups.flatMap(group=>group.children.filter(child=>child.tag==='a'));
 assert.equal(links.length,model.tools.length);
 assert.equal(new Set(links.map(link=>link.dataset.navItem)).size,model.tools.length);
 assert.equal(links.find(link=>link.dataset.navItem==='global-feed').attributes['aria-current'],'page');
 assert.equal(oldNav.hidden,true);
});
test('market view supports deep-link initialization, hash changes and browser history',async()=>{
 const code=await read('market-hub.js');
 assert.doesNotThrow(()=>new vm.Script(code));
 assert.match(code,/window\.history\.pushState/);
 assert.match(code,/addEventListener\('hashchange',onRouteChange\)/);
 assert.match(code,/addEventListener\('popstate',onRouteChange\)/);
 assert.match(code,/readContext\(window.location.search\)/);
});
test('shared navigation remains responsive and keyboard accessible',()=>{
 assert.match(css,/\.ts-hierarchy-row/);
 assert.match(css,/@media\(max-width:640px\)/);
 assert.match(css,/:focus-visible/);
 assert.match(css,/overflow-x:auto/);
 assert.doesNotThrow(()=>new vm.Script(js));
});
