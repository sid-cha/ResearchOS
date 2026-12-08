import {createResearchRunRegistry,prepareResearchRunSchema} from '../lib/research-run-registry.mjs';
import {createResearchJobQueue,prepareResearchJobsSchema,runResearchJob} from '../lib/research-jobs.mjs';
import {createSharedResearchStore,openSharedAlertInvestigation,prepareSharedResearchSchema} from '../lib/shared-research.mjs';
import {createResearchUniverse} from '../lib/research-universe.mjs';
import {createResearchStore} from '../lib/research-store.mjs';
import {createInvestigationEvidenceStore} from '../lib/investigation-evidence.mjs';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import test from 'node:test';
import pg from 'pg';
import {createCaseStore} from '../lib/cases.mjs';
import {createPostgresInvestigationStore,prepareInvestigationSchema} from '../lib/investigation-postgres.mjs';
import {createPrivateWorkspaceApi} from '../lib/private-workspace-api.mjs';
import {verifyPrivateWorkspaceAudit} from '../lib/private-workspace-audit.mjs';

const database=process.env.RESEARCHOS_STUDY_TEST_DATABASE_URL;
const cli=fileURLToPath(new URL('../scripts/investigation-transfer.mjs',import.meta.url));
const exec=promisify(execFile);

test('investigation migration, revision ledger and owner-scoped HTTP reads share the existing case model',
 {skip:!database},async t=>{
 const pool=new pg.Pool({connectionString:database});
 const workspaceId=randomUUID();
 const root=await mkdtemp(join(tmpdir(),'researchos-investigation-'));
 t.after(async()=>{
  try{
   await pool.query('DELETE FROM researchos_run_reviews WHERE workspace=$1',[workspaceId]);
   await pool.query('DELETE FROM researchos_run_registry WHERE workspace=$1',[workspaceId]);
   await pool.query('DELETE FROM researchos_screen_schedules WHERE workspace=$1',[workspaceId]);
   await pool.query('DELETE FROM researchos_jobs WHERE workspace=$1',[workspaceId]);
   await pool.query('DELETE FROM researchos_shared_research WHERE workspace=$1',[workspaceId]);
   await pool.query('DELETE FROM researchos_investigation_evidence WHERE workspace=$1',[workspaceId]);
   await pool.query('DELETE FROM researchos_investigation_revisions WHERE workspace=$1',[workspaceId]);
   await pool.query('DELETE FROM researchos_investigation_journals WHERE workspace=$1',[workspaceId]);
  }finally{await pool.end();await rm(root,{recursive:true,force:true});}
 });
 await prepareInvestigationSchema(pool);
 await prepareResearchJobsSchema(pool);
 await prepareSharedResearchSchema(pool);
 await prepareResearchRunSchema(pool);
 const journal=join(root,'cases.json'),transfer=join(root,'transfer.json');
 const local=createCaseStore(journal);
 const original=await local.create({symbol:'AAPL',event:{id:'event-1',headline:'Fixture event',source:'Fixture'}});
 const command=async(...args)=>JSON.parse((await exec(process.execPath,[cli,...args],{
  env:{...process.env,RESEARCHOS_INVESTIGATION_STAGING_DATABASE_URL:database}
 })).stdout);
 const snapshot=await command('export-local',journal);
 await writeFile(transfer,JSON.stringify(snapshot),{mode:0o600});
 assert.deepEqual(await command('stage',workspaceId,'alice',transfer),{imported:1,alreadyPresent:0});
 assert.deepEqual(await command('stage',workspaceId,'alice',transfer),{imported:0,alreadyPresent:1});
 assert.equal((await command('verify',workspaceId,'alice',journal)).verified,true);
 const restore=join(root,'restored.json');
 await assert.rejects(command('restore',workspaceId,'alice',restore,'0'.repeat(64)),/approved checksum/);
 await command('restore',workspaceId,'alice',restore,snapshot.snapshotSha256);
 assert.deepEqual(await createCaseStore(restore).get(original.id),original);
 await assert.rejects(command('restore',workspaceId,'alice',restore,snapshot.snapshotSha256),/EEXIST/);

 const store=createPostgresInvestigationStore(pool,{workspaceId,ownerId:'alice'});
 const otherConnection=createPostgresInvestigationStore(pool,{workspaceId,ownerId:'alice'});
 const race=await Promise.allSettled([
  store.addEvidence(original.id,{expectedRevision:1,url:'https://example.com/evidence',label:'Citation'}),
  otherConnection.addEvidence(original.id,{expectedRevision:1,url:'https://example.com/second',label:'Second'})
 ]);
 assert.equal(race.filter(row=>row.status==='fulfilled').length,1);
 assert.equal(race.find(row=>row.status==='rejected').reason.status,409);
 assert.deepEqual((await store.revision(original.id,1)).document,original);
 assert.deepEqual((await store.history(original.id)).map(row=>row.revision),[2,1]);
 assert.equal((await store.compare(original.id,1,2)).evidenceAdded.length,1);
 await assert.rejects(store.importSnapshot(snapshot),{status:409});
 assert.deepEqual((await store.get(original.id)).evidence.length,1);

 const archive=createInvestigationEvidenceStore(pool,{workspaceId,ownerId:'alice'});
 const future=new Date(Date.now()+60_000).toISOString();
 const found=await archive.search({asOf:future,symbol:'AAPL',source:'Analyst provided',eventId:'event-1'});
 assert.equal(found.evidence.length,1);
 assert.equal(found.evidence[0].caseRevision,2);
 assert.deepEqual(await archive.get(original.id,2,0),found.evidence[0]);
 assert.deepEqual((await archive.search({asOf:'2000-01-01T00:00:00Z'})).evidence,[]);
 assert.deepEqual((await createInvestigationEvidenceStore(pool,{workspaceId,ownerId:'bob'}).search({asOf:future})).evidence,[]);
 await pool.query('DELETE FROM researchos_investigation_evidence WHERE workspace=$1',[workspaceId]);
 assert.equal((await command('backfill-evidence',workspaceId,'alice')).evidenceIndexed,1);
 assert.equal((await command('backfill-evidence',workspaceId,'alice')).evidenceIndexed,0);

 const scope={workspaceId,ownerId:'alice'};
 const registry=createResearchRunRegistry(pool,archive,scope);
 const report={study:'stress',status:'available',methodVersion:'stress-fixture-v1',inputSha256:'d'.repeat(64),portfolioReturn:-.1};
 const runInput={name:'Fixture',asOf:future,report,evidence:found.evidence};
 const registered=await registry.register(runInput);
 assert.equal((await registry.register(runInput)).id,registered.id);
 assert.equal((await registry.list('stress')).length,1);
 const review=await registry.review(registered.id);
 assert.equal(review.status,'evidence-checks-passed');
 const decision=await registry.decide(registered.id,review.reviewId,'accept-for-research','Evidence checked');
 assert.deepEqual(await registry.decisions(registered.id),[decision]);
 await assert.rejects(registry.decide(registered.id,review.reviewId,'reject','Different decision'),{status:409});
 const cutoffRun=await registry.register({...runInput,asOf:'2000-01-01T00:00:00.000Z'});
 assert.equal((await registry.review(cutoffRun.id)).status,'needs-review');
 const jobs=createResearchJobQueue(pool,scope);
 const enqueued=await jobs.enqueueEvidenceBackfill('first-backfill');
 assert.equal((await jobs.enqueueEvidenceBackfill('first-backfill')).id,enqueued.id);
 assert.equal((await runResearchJob(jobs,{archive})).status,'complete');
 const cancelled=await jobs.enqueueEvidenceBackfill('cancelled-backfill');
 const active=await jobs.claim();
 assert.equal(active.id,cancelled.id);
 assert.equal(await jobs.claim(),null);
 assert.equal((await jobs.cancel(active.id)).status,'cancelled');
 assert.equal(await jobs.heartbeat(active),false);
 assert.equal(await jobs.finish(active,{}),null);
 const schedule=await jobs.scheduleScreen({screen:{id:'fixture'},symbols:['AAPL']},5);
 assert.equal((await jobs.dispatchDueScreen()).kind,'screen-monitor');
 assert.equal(await jobs.dispatchDueScreen(),null);
 const monitor=await runResearchJob(jobs,{runScreen:async payload=>{
  assert.equal(payload.scheduleId,schedule.id);
  return {alertsCreated:1};
 }});
 assert.deepEqual(monitor.result,{alertsCreated:1});
 assert.equal((await jobs.pauseSchedule(schedule.id)).enabled,false);

 const shared=createSharedResearchStore(pool,scope);
 const universeFile=join(root,'universe.json'),researchFile=join(root,'research.json');
 const localUniverse=createResearchUniverse({filename:universeFile});
 const watchlist=await localUniverse.saveWatchlist({name:'Coverage',symbols:['AAPL']});
 const localResearch=createResearchStore(researchFile);
 const screen=await localResearch.saveScreen({name:'Example screen',match:'all',symbols:['AAPL'],
  conditions:[{metricId:'technical.relativeVolume20',operator:'gt',value:2}]});
 const recorded=await localResearch.recordEvaluation({ruleId:'activity',ruleName:'Activity',symbol:'AAPL',mode:'LIVE',
  status:'triggered',triggered:true,evaluatedAt:future,evidence:[{metricId:'technical.relativeVolume20',value:3,passed:true}]});
 const readLocal=async filename=>JSON.parse(await readFile(filename,'utf8'));
 const researchInput=await readLocal(researchFile);
 await shared.stage('universe',await readLocal(universeFile));
 assert.deepEqual(await shared.stage('research',researchInput),await shared.stage('research',researchInput));
 assert.deepEqual(await shared.universe.getWatchlist(watchlist.id),watchlist);
 assert.deepEqual(await shared.research.getScreen(screen.id),screen);
 assert.equal((await shared.research.updateAlert(recorded.alert.id,{expectedRevision:1,status:'acknowledged'})).status,'acknowledged');
 await assert.rejects(shared.stage('research',researchInput),{status:409});
 await assert.rejects(createSharedResearchStore(pool,{workspaceId,ownerId:'bob'}).universe.listWatchlists(),{status:404});
 const linked=await openSharedAlertInvestigation(shared.research,store,recorded.alert.id);
 assert.equal(linked.context.research.evidence[0].metricId,'technical.relativeVolume20');
 assert.equal((await openSharedAlertInvestigation(shared.research,store,recorded.alert.id)).id,linked.id);

 const tokens=Array.from({length:7},()=>randomBytes(32).toString('base64url'));
 const policyPath=join(root,'policy.json'),auditPath=join(root,'audit.jsonl');
 await writeFile(policyPath,JSON.stringify({schemaVersion:1,workspaces:[{
  id:workspaceId,dataRoot:root,runRoot:root,grants:[],credentials:tokens.map((token,index)=>({
   tokenSha256:createHash('sha256').update(token).digest('hex'),scopes:[index<2?'investigations':index<4?'investigation-edit':index===4?'research-records':'research-operations'],
   investigationOwnerId:[1,3,6].includes(index)?'bob':'alice'
  }))
 }]}),{mode:0o600});
 const repository=scope=>createPostgresInvestigationStore(pool,scope);
 const api=createPrivateWorkspaceApi({policyPath,auditPath,investigations:repository,
  investigationEvidence:scope=>createInvestigationEvidenceStore(pool,scope),
  sharedResearch:scope=>createSharedResearchStore(pool,scope),
  researchOperations:scope=>createResearchJobQueue(pool,scope),
  researchOperationsWrite:scope=>({...createSharedResearchStore(pool,scope),jobs:createResearchJobQueue(pool,scope),
   investigations:createPostgresInvestigationStore(pool,scope,{requireActive:true})}),
  researchRuns:scope=>createResearchRunRegistry(pool,createInvestigationEvidenceStore(pool,scope),scope),
  investigationEdits:scope=>createPostgresInvestigationStore(pool,scope,{requireActive:true})});
 const server=createServer(async(req,res)=>{
  if(!await api(req,res,new URL(req.url,'http://localhost')))res.writeHead(404).end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api/private-research/investigations';
 const read=(query='',index=0)=>fetch(url+query,{headers:{authorization:'Bearer '+tokens[index]}});
 assert.equal((await fetch(url)).status,401);
 assert.deepEqual((await (await read('?status=OPEN&search=aapl')).json()).investigations.map(row=>row.id).sort(),[original.id,linked.id].sort());
 assert.equal((await read('?id='+original.id,1)).status,404);
 assert.equal((await read('?ownerId=alice')).status,404);
 assert.equal((await (await read('?id='+original.id)).json()).investigation.revision,2);
 assert.equal((await (await read('?id='+original.id+'&history=1')).json()).history.length,2);
 assert.equal((await (await read('?id='+original.id+'&revision=1')).json()).document.revision,1);
 assert.equal((await (await read('?id='+original.id+'&from=1&to=2')).json()).comparison.evidenceAdded.length,1);
 assert.equal((await read('?id='+original.id+'&from=1&to=2',1)).status,404);
 assert.equal((await verifyPrivateWorkspaceAudit(auditPath)).entries,5);
 const evidenceUrl=url.replace(/investigations$/,'investigation-evidence');
 const evidenceRead=(query,index)=>fetch(evidenceUrl+query,{headers:{authorization:'Bearer '+tokens[index]}});
 assert.equal((await (await evidenceRead('?'+new URLSearchParams({asOf:future,symbol:'AAPL'}),0)).json()).evidence.length,1);
 assert.equal((await evidenceRead('?id='+original.id+'&revision=2&ordinal=0',1)).status,404);
 const registryUrl=url.replace(/investigations$/,'research-runs')+'?id='+registered.id;
 assert.equal((await fetch(registryUrl,{headers:{authorization:'Bearer '+tokens[0]}})).status,404);
 const runDetail=await (await fetch(registryUrl,{headers:{authorization:'Bearer '+tokens[4]}})).json();
 assert.equal(runDetail.run.id,registered.id);
 assert.equal(runDetail.review.reviewId,review.reviewId);
 assert.deepEqual(runDetail.decisions,[decision]);
 const relatedUrl=url.replace(/investigations$/,'research-runs')+'?caseFilter='+original.id;
 const related=await (await fetch(relatedUrl,{headers:{authorization:'Bearer '+tokens[4]}})).json();
 assert.equal(related.runs.length,2);
 const scopedEvidence=await (await evidenceRead('?'+new URLSearchParams({asOf:future,caseFilter:linked.id}),0)).json();
 assert.equal(scopedEvidence.evidence.length,0);
 const editUrl=url.replace(/investigations$/,'investigation-edit')+'?id='+original.id;
 const edit=(data,index)=>fetch(editUrl,{method:'POST',headers:{authorization:'Bearer '+tokens[index],
  'content-type':'application/json'},body:JSON.stringify(data)});
 const note={action:'note',expectedRevision:2,body:'Reviewed the evidence'};
 assert.equal((await edit(note,0)).status,405);
 assert.equal((await edit(note,2)).status,403);
 await assert.rejects(command('activate',workspaceId,'alice','0'.repeat(64)),/changed since approval/);
 const approval=await command('authority',workspaceId,'alice');
 assert.equal(approval.active,false);
 await command('activate',workspaceId,'alice',approval.snapshotSha256);
 assert.equal((await command('authority',workspaceId,'alice')).active,true);
 assert.equal((await edit(note,3)).status,403);
 await assert.rejects(command('restore',workspaceId,'alice',join(root,'active.json'),approval.snapshotSha256),/Pause hosted writes/);
 await assert.rejects(command('stage',workspaceId,'alice',transfer),/Pause hosted writes/);
 assert.equal((await edit({...note,author:'untrusted'},2)).status,400);
 const saved=await edit(note,2);
 assert.equal(saved.status,200);
 const edited=(await saved.json()).investigation;
 assert.equal(edited.revision,3);
 assert.equal(edited.notes[0].author,'alice');
 assert.equal((await edit(note,2)).status,409);
 assert.equal((await store.revision(original.id,2)).document.notes.length,0);
 assert.equal((await edit({action:'update',expectedRevision:3,status:'IN_REVIEW'},2)).status,200);
 assert.equal((await edit({action:'evidence',expectedRevision:4,label:'New source',url:'https://example.com/new'},2)).status,200);
 assert.equal((await read('?id='+original.id+'&revision=5')).status,200);
 assert.equal((await read('?id='+original.id,2)).status,404);
 const opsUrl=url.replace(/investigations$/,'research-operations');
 const operate=(data,index=5)=>fetch(opsUrl,{method:'POST',headers:{authorization:'Bearer '+tokens[index],
  'content-type':'application/json'},body:JSON.stringify(data)});
 const resolveAlert={action:'resolve',id:recorded.alert.id,expectedRevision:2};
 assert.equal((await operate(resolveAlert,4)).status,405);
 assert.equal((await operate(resolveAlert,6)).status,404);
 assert.equal((await operate({...resolveAlert,expectedRevision:1})).status,409);
 assert.equal((await (await operate(resolveAlert)).json()).result.status,'resolved');
 assert.equal((await (await operate({action:'open-case',id:recorded.alert.id})).json()).result.id,linked.id);
 assert.equal((await operate({action:'schedule',id:screen.id,intervalMinutes:1})).status,400);
 const newSchedule=(await (await operate({action:'schedule',id:screen.id,intervalMinutes:15})).json()).result;
 assert.equal(newSchedule.payload.screen.revision,screen.revision);
 assert.equal((await (await operate({action:'pause',id:newSchedule.id})).json()).result.enabled,false);
 assert.equal((await (await operate({action:'resume',id:newSchedule.id})).json()).result.enabled,true);
 const dashboard=await (await fetch(opsUrl,{headers:{authorization:'Bearer '+tokens[4]}})).json();
 assert(dashboard.schedules.some(row=>row.id===newSchedule.id));
 assert.equal((await operate({action:'pause',id:newSchedule.id},6)).status,404);
 await assert.rejects(command('pause',workspaceId,'alice',approval.snapshotSha256),/changed since approval/);
 const latest=await command('authority',workspaceId,'alice');
 await command('pause',workspaceId,'alice',latest.snapshotSha256);
 assert.equal((await edit({...note,expectedRevision:5},2)).status,403);
 const rollback=join(root,'rollback.json');
 await command('restore',workspaceId,'alice',rollback,latest.snapshotSha256);
 assert.equal((await createCaseStore(rollback).get(original.id)).revision,5);
});
