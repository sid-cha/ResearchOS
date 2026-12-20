import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {preparePulseAlertSchema,createPostgresPulseAlertStore,createPulseAlertWorkerStore} from '../lib/pulse-alert-postgres.mjs';
import {createPulseDelivery} from '../lib/pulse-delivery.mjs';
import {crisisWindow,runCrisisStudies} from '../lib/crisis-event-study.mjs';
import {evaluateScenarioCalibration} from '../lib/scenario-calibration.mjs';

test('durable rule isolation, immutable revisions and fenced delivery', {skip:!process.env.RESEARCHOS_STUDY_TEST_DATABASE_URL},async()=>{
 const pool=new Pool({connectionString:process.env.RESEARCHOS_STUDY_TEST_DATABASE_URL});
 const workspaceId='pulse-'+randomUUID(), eventId='USGS:'+randomUUID();
 const a=createPostgresPulseAlertStore(pool,{workspaceId,ownerId:'alice'}), b=createPostgresPulseAlertStore(pool,{workspaceId,ownerId:'bob'});
 const worker=createPulseAlertWorkerStore(pool);
 try{
  await preparePulseAlertSchema(pool);
  const rule={action:'create',source:'ALL',kind:'ANY',channel:'email'};
  const {id}=await a.mutate(rule);
  await assert.rejects(a.mutate(rule),{status:409});
  await assert.rejects(b.mutate({action:'disable',id}),{status:404});
  await assert.rejects(b.mutate({...rule,ownerId:'alice'}),{status:400});
  await new Promise(r=>setTimeout(r,30));
  const event={eventId,version:1,source:'USGS',title:'Test observation',capturedAt:new Date().toISOString()};
  assert.equal(await worker.ingest(event),1);
  assert.equal(await worker.ingest(event),0);
  await assert.rejects(worker.ingest({...event,title:'Altered'}),{status:409});
  await assert.rejects(worker.ingest({...event,version:3}),{status:409});
  const n=(await a.snapshot()).notifications[0];assert.equal(n.delivery_state,'pending');
  assert.equal((await b.snapshot()).notifications.length,0);
  await assert.rejects(b.mutate({action:'acknowledge',id:n.id}),{status:404});
  const job=await worker.claim();assert.equal(job.id,n.id);
  assert.equal(await worker.settle({...job,lease_id:randomUUID()},{accepted:true,providerId:randomUUID()}),false);
  assert.equal(await worker.settle(job,{accepted:true,providerId:randomUUID()}),true);
  await a.mutate({action:'acknowledge',id:n.id});
  assert.equal((await a.snapshot()).notifications[0].delivery_state,'accepted');
  await a.mutate({action:'disable',id});
  assert.equal(await worker.ingest({...event,version:2}),0);
 }finally{
  await pool.query('DELETE FROM researchos_pulse_deliveries WHERE id IN (SELECT id FROM researchos_pulse_inbox WHERE workspace=$1)',[workspaceId]);
  await pool.query('DELETE FROM researchos_pulse_inbox WHERE workspace=$1',[workspaceId]);
  await pool.query('DELETE FROM researchos_pulse_event_revisions WHERE event_id=$1',[eventId]);
  await pool.query('DELETE FROM researchos_pulse_rules WHERE workspace=$1',[workspaceId]);await pool.end();
 }
});
test('external sends require opt-in and one unique verified target; acceptance is not delivery',async()=>{
 const id=randomUUID(), providerId=randomUUID(), env={PULSE_EXTERNAL_DELIVERY_ENABLED:'1',PULSE_EXTERNAL_DELIVERY_CONSENT_CONFIRMED:'1',ONESIGNAL_API_KEY:'test-not-real-key-123',ONESIGNAL_APP_ID:randomUUID(),PULSE_DELIVERY_ALIASES_JSON:JSON.stringify({'alpha/alice':'alias_a'})};
 const job={id,workspace:'alpha',owner_id:'alice',channel:'email'};
 let calls=0;
 const fetchImpl=async(url,o)=>{calls++;assert.equal(url,'https://api.onesignal.com/notifications');const body=JSON.parse(o.body);assert.deepEqual(body.include_aliases,{external_id:['alias_a']});assert.equal(body.idempotency_key,id);assert.equal(body.target_channel,'email');return Response.json({id:providerId});};
 assert.equal((await createPulseDelivery({env:{},fetchImpl}).send(job)).accepted,false);
 const p=createPulseDelivery({env,fetchImpl});assert.equal(p.enabled,true);
 assert.equal((await p.send({...job,owner_id:'bob'})).accepted,false);assert.equal(calls,0);
 assert.deepEqual(await p.send(job),{accepted:true,providerId});assert.equal(calls,1);
 assert.equal(createPulseDelivery({env:{...env,PULSE_DELIVERY_ALIASES_JSON:'{"alpha/alice":"same","alpha/bob":"same"}'}}).enabled,false);
 assert.equal((await createPulseDelivery({env,fetchImpl:async()=>new Response(null,{status:429})}).send(job)).retry,true);
});
test('crisis benchmark excludes anchor day and refuses insufficient evidence',async()=>{
 const bars=[{date:'2020-03-10',close:100},{date:'2020-03-11',close:70},{date:'2020-03-12',close:90}];
 const s=crisisWindow({anchorDate:'2020-03-11',bars});assert.equal(s.referenceDate,'2020-03-10');assert.ok(Math.abs(s.horizons[0].returnPct+10)<1e-8);assert.equal(s.horizons[1].returnPct,null);
 assert.throws(()=>crisisWindow({anchorDate:'2020-03-11',bars:bars.reverse()}));
 const r=await runCrisisStudies({sources:{researchBars:async()=>{throw Object.assign(Error(),{status:503});}}});assert.ok(r.rows.length>0);assert.equal(r.calibratedProbability,null);assert.equal(r.comparisons.length,0);
});
test('calibration abstains from unverified, duplicate and overlapping outcomes',()=>{
 const rows=Array.from({length:80},(_,i)=>{const date=n=>new Date(Date.UTC(2020,0,1+i*3+n)).toISOString();return {eventId:'e'+i,cohortId:'same',groundTruthVerified:true,reviewerIdentityVerified:true,sourceDocumentSemanticsVerified:true,forecastRegisteredBeforeOutcome:true,forecastProbability:i%2?.8:.2,binaryOutcome:i%2,registeredAt:date(0),horizonEndsAt:date(1),reviewCompletedAt:date(2)};});
 assert.equal(evaluateScenarioCalibration(rows.map(r=>({...r,groundTruthVerified:false}))).holdoutN,0);
 assert.equal(evaluateScenarioCalibration([...rows,...rows]).holdoutN,0);
 const r=evaluateScenarioCalibration(rows);assert.equal(r.holdoutN,40);assert.ok(r.brier<r.baselineBrier);assert.equal(r.probability,null);
 assert.equal(evaluateScenarioCalibration(rows.map(r=>({...r,reviewCompletedAt:'2025-01-01T00:00:00Z'}))).holdoutN,0);
});
test('NWS diagnostic is bounded, fixed and rejects mislabeled observations',async()=>{
 const {probeNwsAlerts}=await import('../lib/global-event-collector.mjs');
 const r=await probeNwsAlerts({fetchImpl:async(url,options)=>{assert.match(url,/^https:\/\/api\.weather\.gov\/alerts\/active\?/);assert.equal(options.redirect,'error');return Response.json({type:'FeatureCollection',features:[{type:'Feature',properties:{id:'urn:test',sent:'2020-01-01T00:00:00Z'}}]});}});
 assert.deepEqual(r,{count:1,observationDate:'2020-01-01'});
 await assert.rejects(probeNwsAlerts({fetchImpl:async()=>Response.json({type:'FeatureCollection',features:[{type:'Feature',properties:{}}]})}),{status:502});
});
