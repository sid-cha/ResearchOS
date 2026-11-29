/* One workspace at a time, for trader-grade screen efficiency. */
(()=>{
'use strict';
const html=document.documentElement;
function switchWorkspace(nav){
 const view=nav==='research-hub'?'research-hub':nav==='intel'?'intel':nav==='cases'?'cases':
  ['research','signals','screener'].includes(nav)?'research':'monitor';
 const previous=html.dataset.workspace;html.dataset.workspace=view;
 document.querySelectorAll('[data-nav]').forEach(button=>{
  const selected=button.dataset.nav===nav;
  button.classList.toggle('active',selected||(button.dataset.primaryNav==='true'&&button.dataset.nav===view));
  button.setAttribute('aria-current',selected?'page':'false');
 });
 document.querySelectorAll('.workspace-menu').forEach(menu=>{menu.open=false;});
 if(view==='research-hub'){
  const frame=document.getElementById('researchHubFrame');
  if(frame&&!frame.dataset.loaded){frame.src='/research-hub.html?embed=1';frame.dataset.loaded='true';}
 }
 if(html.dataset.workspaceEmbed==='true'&&window.parent!==window&&(nav==='cases'||nav==='intel')){
  window.parent.postMessage({type:'research-hub-navigate',section:nav==='cases'?'investigations':'disruption',page:nav==='cases'?'case-workbench':'event-study'},location.origin);
 }
 if(view!==previous){window.scrollTo({top:0,behavior:'instant'});}
 if(nav==='blotter')requestAnimationFrame(()=>document.getElementById('blotterPanel')?.scrollIntoView({behavior:'smooth',block:'start'}));
 document.dispatchEvent(new CustomEvent('tradescope:workspace',{detail:{nav,view}}));
}
document.querySelectorAll('[data-nav]').forEach(b=>b.addEventListener('click',()=>switchWorkspace(b.dataset.nav)));
document.getElementById('assistOpen')?.addEventListener('click',()=>{
 document.querySelector('[data-nav="cases"]')?.click();
 requestAnimationFrame(()=>{document.getElementById('assistPanel')?.scrollIntoView({behavior:'smooth',block:'start'});document.getElementById('assistQuestion')?.focus({preventScroll:true});});
});
const requested=new URLSearchParams(location.search).get('workspace');
switchWorkspace(html.dataset.workspaceEmbed==='true'&&['research','intel','cases'].includes(requested)?requested:
 requested==='research-hub'?'research-hub':'monitor');
})();
