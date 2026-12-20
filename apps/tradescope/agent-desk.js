(()=>{'use strict';
const el=id=>document.getElementById(id);
const text=(id,x)=>{el(id).textContent=String(x??'—');};
function create(tag,content){const n=document.createElement(tag);if(content!==undefined)n.textContent=String(content);return n;}
function append(parent,tag,content,className){const n=create(tag,content);if(className)n.className=className;parent.append(n);return n;}
async function api(route,{method='GET',body=null}={}){
 const response=await fetch('/api/agent-desk/'+route,{
  method,cache:'no-store',headers:body?{'Content-Type':'application/json','X-ResearchOS-Agent-Run':'1'}:{},
  body:body?JSON.stringify(body):undefined});
 const json=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(json.error||'Local research request failed');
 return json;
}
let active=false,ready=false;
let entryContext;
async function loadConfig(){
 const x=await api('catalog');
 ready=x.enabled===true;
 const m=x.localModel;
 text('deskMode',m.enabled?'LOCAL MODEL READY · '+m.provider:'DETERMINISTIC MODE');
 const mode=el('deskAnalysisMode');
 for(const option of mode.options)if(option.value==='local')option.disabled=!m.enabled;
 mode.value=mode.options[0].value;
 return x;
}
async function loadEvents(){
 const asOf=el('deskAsOf').value.trim(),query=new URLSearchParams({limit:'200'});
 if(asOf)query.set('asOf',asOf);
 const response=await fetch('/api/global-events/events?'+query,{cache:'no-store'});
 const x=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(x.error||'Could not load locally captured events');
 const select=el('deskEvent'),before=select.value||entryContext?.eventId;
 select.replaceChildren();
 append(select,'option','Choose a source event').value='';
 for(const e of x.events||[]){
  const option=append(select,'option',(e.source+' · '+e.title).slice(0,150));
  option.value=e.id;
 }
 if(before&&Array.from(select.options).some(o=>o.value===before))select.value=before;
 el('deskRun').disabled=!ready||!select.value||active;
 if(x.isPartial)text('deskStatus','Archive contains more than 200 events. Narrow or archive older events before running agents.');
 else if(before&&!select.value)text('deskStatus','The linked event is unavailable at this cutoff. Review its captured timeline or choose another event.');
 else if(!x.events.length)text('deskStatus','No locally captured events. Collect a permitted source event in Global Event Intelligence first.');
 else text('deskStatus',x.events.length+' captured source events available; choose one to investigate.');
}
async function loadRuns(){
 const x=await api('runs'),box=el('deskRuns');box.replaceChildren();
 if(!x.runs.length){append(box,'p','No saved investigations yet.');return;}
 for(const run of x.runs){
  const row=append(box,'div',undefined,'desk-run-item'),meta=append(row,'div');
  append(meta,'strong',run.eventId);
  append(meta,'small',run.createdAt+' · '+run.mode);
  const button=append(row,'button','Open saved run','secondary');
  button.addEventListener('click',()=>void openRun(run.id));
 }
}
function list(parent,title,items,refs=[]){
 if(!items?.length)return;
 append(parent,'strong',title);
 const ul=append(parent,'ul');
 for(const it of items){
  const line=typeof it==='string'?it:it.text;
  const tail=typeof it==='string'?'':it.refs?.length?' ['+it.refs.join(', ')+']':'';
  append(ul,'li',line+tail);
 }
}
let currentRun=null;
function displayRun(run){
 currentRun=run;
 if(el('deskCaseForm')){el('deskCaseForm').hidden=false;el('deskCaseLink').hidden=true;text('deskCaseStatus','');}
 text('runDisposition',run.debate.arbiter.disposition);
 text('runSummary','Run '+run.id+' · event '+run.debate.focusEventId+
  ' · archive as-of '+run.asOf+' · '+run.mode+' · SHA-256 '+run.integrity.slice(0,16)+'…'+
  ' · ALL CONCLUSIONS REQUIRE HUMAN REVIEW');
 const refs=el('referenceList');refs.replaceChildren();
 for(const e of run.evidence){
  const div=append(refs,'div',undefined,'ref-item');
  append(div,'strong',e.ref+' · '+e.source+' · '+e.id);
  append(div,'small','Locally observed: '+e.firstObservedAt);
  append(div,'small','Source time: '+(e.eventTime||'unknown'));
  if(e.sourceUrl){
   const a=append(div,'a','Official provider link');a.href=e.sourceUrl;a.target='_blank';a.rel='noopener noreferrer';
  }
 }
 const stages=el('agentStages');stages.replaceChildren();
 for(const [index,s] of run.debate.stages.entries()){
  const card=append(stages,'article',undefined,'stage'+(s.id==='anti_agent'?' anti':s.id==='research_arbiter'?' arbiter':''));
  append(card,'small','STAGE '+(index+1)+' / '+s.method);
  append(card,'h3',s.role);
  list(card,'Observations',s.facts);
  list(card,'Claims requiring verification',s.claims);
  list(card,'Questions / falsification checks',s.questions);
  if(s.flags?.length){append(card,'strong','Open evidence flags');
   const flags=append(card,'div');for(const f of s.flags)append(flags,'span',f,'flag');}
 }
}
async function openRun(id){
 try{displayRun(await api('run?id='+encodeURIComponent(id)));
  el('deskResult').scrollIntoView({block:'start',behavior:'smooth'});
 }catch(e){text('deskStatus',e.message);}
}
async function run(){
 if(active)return;
 const eventId=el('deskEvent').value,asOf=el('deskAsOf').value.trim(),mode=el('deskAnalysisMode').value;
 if(!eventId){text('deskStatus','Choose a captured source event.');return;}
 if(asOf&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(asOf)||!Number.isFinite(Date.parse(asOf)))){
  text('deskStatus','As-of must be a complete UTC timestamp such as 2026-11-14T18:00:00Z.');return;
 }
 active=true;el('deskRun').disabled=true;
 text('deskStatus','Running six evidence-first research stages locally. Model proposals, when enabled, remain unverified.');
 try{
  const run=await api('run',{method:'POST',body:{eventId,mode,...(asOf?{asOf}:{})}});
  displayRun(run);await loadRuns();
  text('deskStatus','Research run recorded. '+run.debate.arbiter.disposition+' · No trading action.');
  el('deskResult').scrollIntoView({block:'start',behavior:'smooth'});
 }catch(e){text('deskStatus','Research run could not complete: '+e.message);}
 finally{active=false;el('deskRun').disabled=!ready||!el('deskEvent').value;}
}
el('deskCaseForm')?.addEventListener('submit',async event=>{
 event.preventDefault();if(!currentRun)return;
 const runId=currentRun.id,button=event.target.querySelector('button');button.disabled=true;
 text('deskCaseStatus','Saving verified run provenance and unresolved questions…');
 try{
  const response=await fetch('/api/v1/local/research/investigation',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-TradeScope-Local-Workflow':'1'},body:JSON.stringify({runId,symbol:el('deskCaseSymbol').value.trim().toUpperCase()})});
  const record=await response.json();if(!response.ok)throw Error(record.error||'Unable to save case');
  if(currentRun.id!==runId)return;
  text('deskCaseStatus','Saved '+record.id+' · issuer relationship remains unverified.');
  const link=el('deskCaseLink');link.href='/?case='+encodeURIComponent(record.id)+'#cases';link.hidden=false;
 }catch(e){text('deskCaseStatus',e.message);}finally{button.disabled=false;}
});
let quantitativeReview;
const decisionForm=el('deskQuantDecision'), reviewId=el('deskQuantReviewId');
const quantConfig=el('deskQuantConfig');
if(window.location.hash==='#quant-review'){
 try{
  const key='tradescope.agent-scenario.v1';
  const draft=sessionStorage.getItem(key);
  if(draft){
   sessionStorage.removeItem(key);
   quantConfig.value=JSON.stringify(JSON.parse(draft),null,2);
   text('deskQuantStatus','Scenario loaded from Order Book Replay. Start the review to verify its input fingerprint.');
  }
 }catch{}
}
function displayQuantReview(result){
 quantitativeReview=result;
 el('deskQuantExport').hidden=false;
 const report=el('deskQuantReport');
 report.textContent=JSON.stringify(result,null,2);
 report.hidden=false;
 if(result.reviewId)reviewId.value=result.reviewId;
 const {humanDecision,disposition}=result;
 decisionForm.hidden=!result.reviewId||Boolean(humanDecision);
 const accept=el('deskQuantDisposition').options[0];
 accept.disabled=disposition!=='human-review-required';
 el('deskQuantDisposition').value=accept.disabled?'reject':'accept-for-research';
 el('deskQuantNote').value='';
 const dispositions={
  'human-review-required':'Synthetic checks passed. The evidence is ready for human review.',
  'rejected-validation':'Synthetic reconciliation failed. Review the recorded checks.',
  'abstained-no-baseline-fills':'The baseline had no fills. The review abstained.',
  'abstained-unsupported-dataset':'The review abstained because the dataset is unavailable here.'
 };
 text('deskQuantStatus',humanDecision
  ?'Research decision recorded · '+humanDecision.disposition.replaceAll('-',' ')
  :dispositions[disposition]??'Synthetic review complete.');
}
function openQuantRecord(record){
 displayQuantReview({...record.report,reviewId:record.id,humanDecision:record.decision,
  archiveIntegrity:record.integrity});
}
el('deskQuantLookup').addEventListener('submit',async event=>{
 event.preventDefault();
 const button=event.currentTarget.querySelector('button');
 button.disabled=true;
 try{openQuantRecord(await api('quant-evidence?'+new URLSearchParams({id:reviewId.value})));}
 catch(error){text('deskQuantStatus',error.message);}
 finally{button.disabled=false;}
});
decisionForm.addEventListener('submit',async event=>{
 event.preventDefault();
 const button=decisionForm.querySelector('button');
 button.disabled=true;
 try{openQuantRecord(await api('quant-decision',{method:'POST',body:{id:quantitativeReview.reviewId,
  disposition:el('deskQuantDisposition').value,note:el('deskQuantNote').value}}));}
 catch(error){text('deskQuantStatus',error.message);}
 finally{button.disabled=false;}
});
el('deskQuantExport').addEventListener('click',()=>{
 if(!quantitativeReview)return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(quantitativeReview,null,2)],{type:'application/json'}));
 const link=create('a');
 link.href=url;
 link.download='tradescope-synthetic-research-review.json';
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
});
el('deskQuantRun').addEventListener('click',async()=>{
 const button=el('deskQuantRun'), report=el('deskQuantReport');
 button.disabled=true;
 report.hidden=true;
 decisionForm.hidden=true;
 el('deskQuantExport').hidden=true;
 text('deskQuantStatus','Replaying the baseline, cost and latency challenges, and cutoff control…');
 try{
  displayQuantReview(await api('quant-review',{method:'POST',body:JSON.parse(quantConfig.value)}));
 }catch(error){text('deskQuantStatus',error.message);}
 finally{button.disabled=false;}
});
el('deskEvent').addEventListener('change',()=>{el('deskRun').disabled=!ready||!el('deskEvent').value||active;});
el('deskRun').addEventListener('click',()=>void run());
el('deskReloadEvents').addEventListener('click',()=>void loadEvents().catch(e=>text('deskStatus',e.message)));
void (async()=>{try{
 await loadConfig();
 entryContext=window.TradeScopeNavigationModel.readContext(window.location.search);
 el('deskAsOf').value=entryContext.asOf;
 await Promise.all([loadEvents(),loadRuns()]);}
 catch(e){text('deskStatus','Agent Desk initialization unavailable: '+e.message);}})();
})();
