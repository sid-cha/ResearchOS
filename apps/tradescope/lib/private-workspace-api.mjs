import {RESEARCH_SYMBOLS} from './research-catalog.mjs';
import {openSharedAlertInvestigation} from './shared-research.mjs';
import {investigationId} from './investigation-postgres.mjs';
import {STATUSES} from './cases.mjs';
import {loadMboExperiment} from './mbo-experiments.mjs';
import {readPrivateMbo} from './private-mbo-store.mjs';
import {bearerTokenHash,loadPrivateWorkspacePolicy,workspacePrincipalAt} from './private-workspace-policy.mjs';
import {createPrivateWorkspaceAudit} from './private-workspace-audit.mjs';

const prefix='/api/private-research/';
const loopback=new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);
const studyId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revisionNumber=/^[1-9][0-9]{0,14}$/;
const studyModes=new Set(['strategy','stress']);
const summaryId=/^[a-f0-9]{64}$/;
const reply=(res,status,payload,headers={})=>{
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff','Vary':'Authorization',...headers});
 res.end(JSON.stringify(payload));
};

async function catalog(principal) {
 const datasets=[];
 for(const [datasetId,datasetSha256] of principal.grants) {
  try {
   const {manifest}=await readPrivateMbo(principal.dataRoot,datasetId);
   if(manifest.datasetSha256!==datasetSha256)continue;
   datasets.push({datasetId,datasetSha256,instrument:{id:manifest.instrument.id,venue:manifest.instrument.venue},
    session:manifest.session,eventCount:manifest.eventCount,
    sequenceCoverage:manifest.sequenceGaps.length?'gaps-observed':'no-gaps-observed',
    ...(manifest.sourceFrameCoverage?{transportContinuity:manifest.sourceFrameCoverage.transportContinuity}:{}),
    entitlementStatus:manifest.entitlementStatus});
  } catch(error) {
   if(error.code!=='ENOENT')throw error;
  }
 }
 return {schemaVersion:1,kind:'private-workspace-catalog',workspaceId:principal.workspaceId,datasets};
}

async function runSummary(principal,id) {
 let report;
 try {report=await loadMboExperiment(principal.runRoot,id);}
 catch(error){if(error.code==='ENOENT')return null;throw error;}
 const {manifest,experiment}=report;
 if(manifest?.source?.kind!=='operator-import'||!principal.grants.has(manifest.datasetId)||
    principal.grants.get(manifest.datasetId)!==manifest.datasetSha256)return null;
 try {
  const {manifest:current}=await readPrivateMbo(principal.dataRoot,manifest.datasetId);
  if(current.datasetSha256!==manifest.datasetSha256)return null;
 } catch(error){if(error.code==='ENOENT')return null;throw error;}
 return {schemaVersion:1,kind:'private-workspace-run-summary',workspaceId:principal.workspaceId,id,datasetId:manifest.datasetId,
  datasetSha256:manifest.datasetSha256,inputSha256:experiment?.inputSha256??null,
  engineVersion:experiment?.engine?.version??null,throughSequence:report.throughSequence,
  pnlTicks:report.pnlTicks,position:report.position,maxCheckpointDrawdownBps:report.maxCheckpointDrawdownBps};
}

const editFields={
 update:['status','priority','assignee','conclusion','summary'],
 note:['body'],
 evidence:['label','url','source','kind','claimedAt']
};

async function privateJson(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')){
  throw Object.assign(new Error('Expected JSON'),{status:415});
 }
 const chunks=[];
 let length=0;
 for await(const chunk of req){
  length+=chunk.length;
  if(length>16384)throw Object.assign(new Error('Investigation edit exceeds 16 KiB'),{status:413});
  chunks.push(chunk);
 }
 let input;
 try{input=JSON.parse(Buffer.concat(chunks));}catch{/* handled below */}
 return input;
}

async function investigationEdit(req,store,id,owner){
 const input=await privateJson(req);
 if(!input||typeof input!=='object'||Array.isArray(input)||!Object.hasOwn(editFields,input.action)||
    !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1||
    Object.keys(input).some(key=>!['action','expectedRevision',...editFields[input.action]].includes(key))){
  throw Object.assign(new Error('Invalid investigation edit'),{status:400});
 }
 const {action,...fields}=input;
 if(action==='note')return store.addNote(id,{...fields,author:owner});
 if(action==='evidence')return store.addEvidence(id,fields);
 return store.update(id,fields);
}

export function createPrivateWorkspaceApi({
 policyPath=process.env.RESEARCHOS_PRIVATE_WORKSPACE_POLICY,
 auditPath=process.env.RESEARCHOS_PRIVATE_WORKSPACE_AUDIT,now=Date.now,savedStudies,investigations,investigationEdits,investigationEvidence,sharedResearch,researchRuns,researchOperations,researchOperationsWrite,portfolioReads,portfolioWrites,pulseAlertReads,pulseAlertWrites
}={}) {
 let activeReads=0;
 const audit=auditPath?createPrivateWorkspaceAudit(auditPath):null;
 return async(req,res,url)=>{
  if(!url.pathname.startsWith(prefix)||!policyPath)return false;
  if(!req.socket.encrypted&&!loopback.has(req.socket.remoteAddress)) {
   reply(res,403,{error:'Private workspace requires a secure transport'});return true;
  }
  const token=bearerTokenHash(req.headers.authorization);
  const unauthorized=()=>reply(res,401,{error:'Workspace authorization required'},{'WWW-Authenticate':'Bearer'});
  if(!token){unauthorized();return true;}
  if(activeReads>=4){reply(res,429,{error:'Private workspace is busy'});return true;}
  activeReads++;
  try {
   const principal=workspacePrincipalAt(await loadPrivateWorkspacePolicy(policyPath),token,now());
   if(!principal){unauthorized();return true;}
   const route=url.pathname.slice(prefix.length);
   if(route==='pulse-alerts'){
    if(url.searchParams.size){reply(res,400,{error:'No alert query parameters accepted'});return true;}
    const read=req.method==='GET',write=req.method==='POST',factory=read?pulseAlertReads:write?pulseAlertWrites:null;
    if(!factory||!principal.scopes.has(read?'pulse-alert-read':'pulse-alert-write')){reply(res,403,{error:'Pulse alert permission required'});return true;}
    const store=await factory({workspaceId:principal.workspaceId,ownerId:principal.pulseAlertOwnerId});
    try{const body=read?await store.snapshot():await store.mutate(await privateJson(req));reply(res,200,body);return true;}
    catch(e){if([400,404,409,413,415,503].includes(e.status)){reply(res,e.status,{error:e.message});return true;}throw e;}
   }
   if(route==='portfolio'){
    if(url.searchParams.size){reply(res,400,{error:'No portfolio query parameters accepted'});return true;}
    const read=req.method==='GET',write=req.method==='POST';
    const factory=read?portfolioReads:write?portfolioWrites:null;
    if(!factory||!principal.scopes.has(read?'portfolio-read':'portfolio-write')){reply(res,403,{error:'Portfolio permission required'});return true;}
    const store=await factory({workspaceId:principal.workspaceId,ownerId:principal.portfolioOwnerId});
    try{
     if(read){reply(res,200,await store.snapshot());return true;}
     const input=await privateJson(req);
     if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).some(k=>!['id','expectedRevision','transaction'].includes(k))){
      reply(res,400,{error:'Invalid portfolio transaction'});return true;
     }
     reply(res,200,await store.append(input));return true;
    }catch(e){if([400,409,413,415,422,503].includes(e.status)){reply(res,e.status,{error:e.message});return true;}throw e;}
   }

   if(route==='investigation-edit'&&req.method==='POST'&&investigationEdits&&principal.scopes.has('investigation-edit')){
    const id=url.searchParams.get('id');
    if(url.searchParams.size!==1||!investigationId.test(id??'')){
     reply(res,400,{error:'Choose one investigation ID'});return true;
    }
    const {workspaceId,investigationOwnerId}=principal;
    try{
     const store=await investigationEdits({workspaceId,ownerId:investigationOwnerId});
     const investigation=await investigationEdit(req,store,id,investigationOwnerId);
     reply(res,200,{schemaVersion:1,investigation});
    }catch(error){
     if(![400,403,404,409,413,415,422].includes(error.status))throw error;
     reply(res,error.status,{error:error.message});
    }
    return true;
   }
   if(route==='research-operations'&&req.method==='POST'&&researchOperationsWrite&&principal.scopes.has('research-operations')){
    const {workspaceId,investigationOwnerId}=principal;
    try{
     const input=await privateJson(req);
     if(url.searchParams.size||!input||typeof input!=='object'||Array.isArray(input)||
        !['acknowledge','resolve','open-case','schedule','pause','resume','cancel-job'].includes(input.action)){
      reply(res,400,{error:'Invalid research operation'});return true;
     }
     const {action,id,expectedRevision,intervalMinutes}=input;
     const fields=action==='schedule'?['action','id','intervalMinutes']:
      ['acknowledge','resolve'].includes(action)?['action','id','expectedRevision']:['action','id'];
     if(Object.keys(input).length!==fields.length||!fields.every(key=>Object.hasOwn(input,key))||
        typeof id!=='string'||!(/^(?:(?:ALERT|SCREEN)-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/).test(id)){
      reply(res,400,{error:'Invalid research operation record'});return true;
     }
     const {research,jobs,investigations}=await researchOperationsWrite({workspaceId,ownerId:investigationOwnerId});
     let result;
     if(action==='acknowledge'||action==='resolve'){
      result=await research.updateAlert(id,{expectedRevision,status:action==='resolve'?'resolved':'acknowledged'});
     }else if(action==='open-case'){
      result=await openSharedAlertInvestigation(research,investigations,id);
     }else if(action==='schedule'){
      const screen=await research.getScreen(id),symbols=screen.symbols??RESEARCH_SYMBOLS;
      if(!Number.isInteger(intervalMinutes)||intervalMinutes<5||intervalMinutes>1440||
         !symbols.length||symbols.some(symbol=>!RESEARCH_SYMBOLS.includes(symbol))){
       reply(res,400,{error:'Use a supported screen and a 5 to 1,440 minute interval'});return true;
      }
      result=await jobs.scheduleScreen({screen,symbols},intervalMinutes);
     }else if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)){
      reply(res,400,{error:'Invalid schedule or job ID'});return true;
     }else if(action==='pause')result=await jobs.pauseSchedule(id);
     else if(action==='resume')result=await jobs.resumeSchedule(id);
     else result=await jobs.cancel(id);
     if(!result){reply(res,404,{error:'Operation target unavailable'});return true;}
     reply(res,200,{schemaVersion:1,result});
    }catch(error){
     if(![400,403,404,409,413,415,422].includes(error.status))throw error;
     reply(res,error.status,{error:error.message});
    }
    return true;
   }
   if(req.method!=='GET'){reply(res,405,{error:'Unsupported private workspace method'},{Allow:'GET'});return true;}
   if(route==='catalog'&&url.searchParams.size===0&&principal.scopes.has('catalog')) {
    const result=await catalog(principal);
    if(audit)await audit({workspaceId:principal.workspaceId,operation:route,runId:null});
    reply(res,200,result);return true;
   }
   const id=url.searchParams.get('id');
   const mode=url.searchParams.get('mode');
   if(route==='research-operations'&&researchOperations&&principal.scopes.has('research-records')&&url.searchParams.size===0){
    const {workspaceId,investigationOwnerId}=principal;
    const jobs=await researchOperations({workspaceId,ownerId:investigationOwnerId});
    const [schedules,runs]=await Promise.all([jobs.listSchedules(),jobs.list()]);
    if(audit)await audit({workspaceId,investigationOwnerId,operation:route,runId:null});
    reply(res,200,{schemaVersion:1,schedules,runs});return true;
   }
   if(route==='research-runs'&&researchRuns&&principal.scopes.has('research-records')){
    const count=url.searchParams.size;
    const kind=url.searchParams.get('kind');
    const caseFilter=url.searchParams.get('caseFilter')??'';
    const keys=[...url.searchParams.keys()];
    if((id&&(!summaryId.test(id)||count!==1))||(!id&&(new Set(keys).size!==keys.length||
       keys.some(key=>!['kind','caseFilter'].includes(key))||(caseFilter&&!investigationId.test(caseFilter))))){
     reply(res,400,{error:'Choose a run ID or type'});return true;
    }
    const {workspaceId,investigationOwnerId}=principal;
    try{
     const registry=await researchRuns({workspaceId,ownerId:investigationOwnerId});
     const result=id?{run:await registry.get(id),review:await registry.review(id),decisions:await registry.decisions(id)}:
      {runs:await registry.list(kind??'',caseFilter)};
     if(audit)await audit({workspaceId,investigationOwnerId,operation:route,runId:id});
     reply(res,200,{schemaVersion:1,...result});
    }catch(error){
     if(![400,404].includes(error.status))throw error;
     reply(res,error.status,{error:error.message});
    }
    return true;
   }
   if(route==='research-records'&&sharedResearch&&principal.scopes.has('research-records')){
    const type=url.searchParams.get('type');
    if(url.searchParams.size!==1||!['screens','watchlists','alerts'].includes(type)){
     reply(res,400,{error:'Choose screens, watchlists or alerts'});return true;
    }
    const {workspaceId,investigationOwnerId}=principal;
    try{
     const store=await sharedResearch({workspaceId,ownerId:investigationOwnerId});
     const rows=type==='watchlists'?await store.universe.listWatchlists():
      type==='screens'?await store.research.listScreens():await store.research.listAlerts();
     if(audit)await audit({workspaceId,investigationOwnerId,operation:route,runId:null});
     reply(res,200,{schemaVersion:1,type,rows});
    }catch(error){
     if(error.status!==404)throw error;
     reply(res,404,{error:'Shared research journal unavailable'});
    }
    return true;
   }
   if(route==='investigation-evidence'&&investigationEvidence&&principal.scopes.has('investigations')){
    const params=url.searchParams,keys=[...params.keys()];
    const detail=investigationId.test(id??'')&&keys.length===3&&params.has('revision')&&params.has('ordinal')&&
     revisionNumber.test(params.get('revision')??'')&&/^(0|[1-9][0-9]{0,2})$/.test(params.get('ordinal')??'');
    const search=!id&&params.has('asOf')&&new Set(keys).size===keys.length&&
     keys.every(key=>['asOf','symbol','source','eventId','limit','caseFilter'].includes(key));
    if(!detail&&!search){reply(res,400,{error:'Choose an evidence reference or cutoff search'});return true;}
    try{
     const {workspaceId,investigationOwnerId}=principal;
     const store=await investigationEvidence({workspaceId,ownerId:investigationOwnerId});
     const result=detail?{evidence:await store.get(id,Number(params.get('revision')),Number(params.get('ordinal')))}:
      await store.search({...Object.fromEntries(params),limit:Number(params.get('limit')??50)});
     if(audit)await audit({workspaceId,investigationOwnerId,operation:route,runId:id});
     reply(res,200,{schemaVersion:1,...result});
    }catch(error){
     if(![400,404].includes(error.status))throw error;
     reply(res,error.status,{error:error.message});
    }
    return true;
   }
   if(route==='investigations'&&investigations&&principal.scopes.has('investigations')){
    const params=url.searchParams,keys=[...params.keys()];
    const status=params.get('status')??'ALL',search=params.get('search')??'';
    const list=!id&&new Set(keys).size===keys.length&&keys.every(key=>['status','search'].includes(key))&&
     (status==='ALL'||STATUSES.has(status))&&search.length<=100;
    const revision=params.get('revision');
    const from=params.get('from'),to=params.get('to');
    const compare=keys.length===3&&revisionNumber.test(from??'')&&revisionNumber.test(to??'')&&Number(from)<Number(to);
    const detail=investigationId.test(id??'')&&(keys.length===1||compare||
     keys.length===2&&(params.get('history')==='1'||revisionNumber.test(revision??'')));
    if(list||detail){
     const {workspaceId,investigationOwnerId}=principal;
     const store=await investigations({workspaceId,ownerId:investigationOwnerId});
     let result;
     try{
      if(list)result={investigations:await store.list({status,search})};
      else if(compare)result={comparison:await store.compare(id,Number(from),Number(to))};
      else if(revision)result=await store.revision(id,Number(revision));
      else if(params.has('history'))result={history:await store.history(id)};
      else result={investigation:await store.get(id)};
     }catch(error){if(error.status!==404)throw error;}
     if(result){
      if(audit)await audit({workspaceId,investigationOwnerId,operation:route,runId:id});
      reply(res,200,{schemaVersion:1,...result});return true;
     }
    }
   }
   if(route==='saved-studies'&&savedStudies&&principal.scopes.has('saved-studies')&&
      url.searchParams.size===1&&(studyModes.has(mode)||studyId.test(id??''))) {
    const {workspaceId,studyOwnerId}=principal;
    const store=await savedStudies({workspaceId,ownerId:studyOwnerId});
    let result;
    try {result=id?{study:await store.get(id)}:{runs:await store.list(mode)};}
    catch(error){if(error.status!==404)throw error;}
    if(result){
     if(audit)await audit({workspaceId,studyOwnerId,operation:route,runId:id});
     reply(res,200,{schemaVersion:1,...result});return true;
    }
   }
   if(route==='run-summary'&&url.searchParams.size===1&&id&&summaryId.test(id)&&principal.scopes.has('report-summary')) {
    const summary=await runSummary(principal,id);
    if(summary){
     if(audit)await audit({workspaceId:principal.workspaceId,operation:route,runId:id});
     reply(res,200,summary);return true;
    }
   }
   reply(res,404,{error:'Private workspace resource unavailable'});
  } catch {
   reply(res,503,{error:'Private workspace unavailable'});
  } finally {
   activeReads--;
  }
  return true;
 };
}
