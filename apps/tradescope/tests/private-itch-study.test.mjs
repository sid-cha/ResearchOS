import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {validatePrivateItchStudy} from '../lib/private-itch-study.mjs';

const input=n=>({datasetId:'session-'+n,capture:'/private/capture-'+n,metadata:'metadata.json',reference:'reference.json'});
const plan={schemaVersion:1,holdoutFrom:'session-3',sessions:[1,2,3].map(input)};
const load=async datasetId=>{
 const day=datasetId.at(-1).padStart(2,'0');
 return {manifest:{datasetId,datasetSha256:'a'.repeat(64),
  instrument:{id:'XNAS:EXAMPLE',venue:'XNAS',currency:'USD',tickSize:'0.01'},
  session:{startsAt:`2026-12-${day}T14:30:00Z`,endsAt:`2026-12-${day}T21:00:00Z`}}};
};

test('multi-session validation binds coverage and holdout without suppressing failed sessions',async()=>{
 const visited=[];
 const report=await validatePrivateItchStudy(plan,{load,validate:async row=>{
  visited.push(row.datasetId);
  if(row.datasetId==='session-2')throw new Error('sensitive path /private/worker');
  return {status:row.datasetId==='session-3'?'checkpoint-mismatch':'supplied-evidence-matched'};
 }});
 assert.deepEqual(visited,['session-1','session-2','session-3']);
 assert.deepEqual(report.sessions.map(row=>row.period),['training','training','holdout']);
 assert.deepEqual(report.sessions.map(row=>row.status),
  ['supplied-evidence-matched','validation-unavailable','checkpoint-mismatch']);
 assert.equal(report.status,'incomplete');
 assert.equal(report.matchedSessions,1);
 assert(!JSON.stringify(report).includes('/private/'));
 const {evidenceSha256,...payload}=report;
 assert.equal(evidenceSha256,createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
 const matched=await validatePrivateItchStudy(plan,{load,validate:async()=>({status:'supplied-evidence-matched'})});
 assert.equal(matched.status,'supplied-evidence-matched');
});

test('multi-session validation rejects mismatched identity and unordered or in-sample holdouts before replay',async()=>{
 const validate=()=>assert.fail('Invalid study should not start replay');
 await assert.rejects(validatePrivateItchStudy({...plan,holdoutFrom:'session-1'},{load,validate}),/holdout start/);
 await assert.rejects(validatePrivateItchStudy({...plan,sessions:[input(2),input(1),input(3)]},{load,validate}),/chronological/);
 await assert.rejects(validatePrivateItchStudy({...plan,sessions:[input(1),input(1),input(3)]},{load,validate}),/unique/);
 await assert.rejects(validatePrivateItchStudy(plan,{validate,load:async id=>{
  const stored=await load(id);
  if(id==='session-2')stored.manifest.instrument.tickSize='0.001';
  return stored;
 }}),/same instrument/);
});
