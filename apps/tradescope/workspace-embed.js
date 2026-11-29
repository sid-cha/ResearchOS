/* Mark embedded local workspaces before their stylesheets render. */
(()=>{
'use strict';
const root=document.documentElement,params=new URLSearchParams(location.search);
if(params.get('embed')!=='1')return;
root.dataset.workspaceEmbed='true';
if(params.get('view')==='financials')root.dataset.embedView='financials';
const workspace=params.get('workspace');
if(['monitor','research','intel','cases'].includes(workspace))root.dataset.workspace=workspace;
const reportHeight=()=>{
 if(window.parent===window)return;
 const height=Math.max(document.documentElement.scrollHeight,document.body?.scrollHeight||0);
 window.parent.postMessage({type:'research-hub-height',height},location.origin);
};
window.addEventListener('message',event=>{
 if(event.source!==window.parent||event.origin!==location.origin)return;
 if(event.data?.type==='research-hub-theme'&&['dark','light'].includes(event.data.theme)){
  root.dataset.theme=event.data.theme;root.style.colorScheme=event.data.theme;
 }
});
if(window.parent!==window){
 window.addEventListener('load',reportHeight);
 if(typeof ResizeObserver==='function')new ResizeObserver(reportHeight).observe(document.documentElement);
 setTimeout(reportHeight,80);
}
})();
