import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createPrivateWorkspaceApi} from '../lib/private-workspace-api.mjs';
import {parsePrivateWorkspacePolicy} from '../lib/private-workspace-policy.mjs';
import {importPrivateMbo} from '../lib/private-mbo-store.mjs';
import {verifyPrivateWorkspaceAudit} from '../lib/private-workspace-audit.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const token=()=>randomBytes(32).toString('base64url');

test('private workspace checks exact grants and credential scope on each read', async t=>{
 const root=await mkdtemp(join(tmpdir(),'researchos-private-access-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const dataRoot=join(root,'datasets'),runRoot=join(root,'runs');
 await Promise.all([mkdir(dataRoot,{mode:0o700}),mkdir(runRoot,{mode:0o700})]);
 const manifestFor=async datasetId=>{
  const fixture={schemaVersion:2,datasetId,
   source:{kind:'operator-import',provider:'Fixture',dataset:'Sample',sourceSha256:'a'.repeat(64),
    capturedAt:'2025-01-06T15:00:00.000Z',rightsReference:'do not leak',permittedUse:'private-offline-research',redistribution:false},
   instrument:{id:'TEST:DEMO',symbol:'DEMO',venue:'TEST',currency:'USD',tickSize:'0.01'},
   session:{startsAt:'2025-01-06T14:30:00Z',endsAt:'2025-01-06T14:31:00Z'},
   events:[{sequence:1,eventTimeNs:'1736173800000000000',action:'reset'}]};
  const filename=join(root,datasetId+'.json');
  await writeFile(filename,JSON.stringify(fixture));
  return (await importPrivateMbo(dataRoot,filename)).manifest;
 };
 const [allowed,blocked]=await Promise.all([manifestFor('allowed'),manifestFor('blocked')]);
 const stored=JSON.stringify({schemaVersion:1,kind:'hypothetical-mbo-scenario',manifest:allowed,
  experiment:{inputSha256:'b'.repeat(64),engine:{version:'0.3.0'}},throughSequence:1,
  pnlTicks:'0',position:0,maxCheckpointDrawdownBps:0,journal:[{secret:'not available'}]});
 const runId=sha(stored);
 await writeFile(join(runRoot,runId+'.mbo-experiment'),stored);
 const owner=token(),catalogOnly=token(),other=token(),timed=token();
 const grant=({datasetId,datasetSha256})=>({datasetId,datasetSha256});
 const rule=(secret,scopes)=>({tokenSha256:sha(secret),scopes});
 const scopes=['catalog','report-summary'];
 const policy={schemaVersion:1,workspaces:[
  {id:'alpha',dataRoot,runRoot,grants:[grant(allowed)],credentials:[rule(owner,scopes),rule(catalogOnly,['catalog']),
   {...rule(timed,['catalog']),window:{activeFrom:'2026-12-01T00:00:00.000Z',expiresAt:'2026-12-08T00:00:00.000Z'}}]},
  {id:'beta',dataRoot,runRoot,grants:[grant(blocked)],credentials:[rule(other,scopes)]}
 ]};
 assert.throws(()=>parsePrivateWorkspacePolicy({...policy,workspaces:[
  policy.workspaces[0],{...policy.workspaces[1],credentials:[rule(owner,scopes)]}
 ]}),/Invalid private workspace policy/);
 const policyPath=join(root,'policy.json'), stage=join(root,'policy.tmp');
 async function publishPolicy(){
  await writeFile(stage,JSON.stringify(policy),{mode:0o600});
  await rename(stage,policyPath);
 }
 await publishPolicy();
 const auditPath=join(root,'access.jsonl');
 let current=Date.parse('2026-12-07T00:00:00.000Z');
 const api=createPrivateWorkspaceApi({policyPath,auditPath,now:()=>current});
 const server=createServer(async(req,res)=>{
  if(!await api(req,res,new URL(req.url,'http://localhost')))res.writeHead(404).end();
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const rootUrl='http://127.0.0.1:'+server.address().port+'/api/private-research/';
 const get=(route,key,options={})=>fetch(rootUrl+route,{...options,headers:key?{Authorization:'Bearer '+key}:{}});
 const anonymous=await get('catalog');
 assert.equal(anonymous.status,401);
 assert.equal(anonymous.headers.get('www-authenticate'),'Bearer');
 const response=await get('catalog',owner);
 assert.equal(response.headers.get('cache-control'),'private, no-store');
 const inventory=await response.json();
 assert.equal(inventory.workspaceId,'alpha');
 assert.deepEqual(inventory.datasets.map(row=>row.datasetId),['allowed']);
 assert(!JSON.stringify(inventory).includes('do not leak'));
 assert(!JSON.stringify(inventory).includes(dataRoot));
 assert.equal((await get('catalog?workspace=beta',owner)).status,404);
 assert.equal((await get('catalog',owner,{method:'POST'})).status,405);
 const location='run-summary?id='+runId;
 assert.equal((await get(location,other)).status,404);
 assert.equal((await get(location,catalogOnly)).status,404);
 const summary=await (await get(location,owner)).json();
 assert.equal(summary.id,runId);
 assert.equal(summary.pnlTicks,'0');
 assert.equal(summary.journal,undefined);
 const audited=await verifyPrivateWorkspaceAudit(auditPath);
 assert.equal(audited.entries,2);
 assert.match(audited.head,/^[a-f0-9]{64}$/);
 const concurrent=await Promise.all([get('catalog',owner),get('catalog',owner),get('catalog',owner)]);
 assert(concurrent.every(reply=>reply.status===200));
 assert.equal((await verifyPrivateWorkspaceAudit(auditPath)).entries,5);
 assert.equal((await get('catalog',timed)).status,200);
 current=Date.parse('2026-12-08T00:00:00.000Z');
 assert.equal((await get('catalog',timed)).status,401);
 policy.workspaces[0].credentials.shift();
 await publishPolicy();
 assert.equal((await get(location,owner)).status,401);
 policy.workspaces[0].grants[0].datasetSha256='f'.repeat(64);
 await publishPolicy();
 assert.deepEqual((await (await get('catalog',catalogOnly)).json()).datasets,[]);
 const records=await readFile(auditPath,'utf8');
 assert(!records.includes(owner));
 assert(!records.includes(sha(owner)));
 await writeFile(auditPath,records.replace('"workspaceId":"alpha"','"workspaceId":"beta"'));
 await assert.rejects(verifyPrivateWorkspaceAudit(auditPath),/integrity check/);
 assert.equal((await get('catalog',catalogOnly)).status,503);
});

test('saved studies bind journal reads to credential owner and workspace and require successful audit',async t=>{
 const root=await mkdtemp(join(tmpdir(),'researchos-private-studies-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const policyPath=join(root,'policy.json');
 const auditPath=join(root,'audit.jsonl');
 const alice=token(),bob=token(),other=token(),catalog=token();
 const credential=(key,studyOwnerId)=>({tokenSha256:sha(key),scopes:['saved-studies'],studyOwnerId});
 const alpha={id:'alpha',dataRoot:root,runRoot:root,grants:[],credentials:[credential(alice,'alice'),credential(bob,'bob')]};
 const beta={...alpha,id:'beta',credentials:[credential(other,'alice')]};
 const market={...alpha,id:'market',grants:[{datasetId:'fixture',datasetSha256:'a'.repeat(64)}],
  credentials:[{tokenSha256:sha(catalog),scopes:['catalog']}]};
 const policy={schemaVersion:1,workspaces:[alpha,beta,market]};
 for(const invalid of [
  {tokenSha256:sha(alice),scopes:['saved-studies']},
  {tokenSha256:sha(alice),scopes:['saved-studies'],studyOwnerId:'../alice'},
  {tokenSha256:sha(alice),scopes:['catalog']}
 ]){
  assert.throws(()=>parsePrivateWorkspacePolicy({schemaVersion:1,workspaces:[{...alpha,credentials:[invalid]}]}),
   /Invalid private workspace policy/);
 }
 await writeFile(policyPath,JSON.stringify(policy),{mode:0o600});
 const {createQuantRunStore}=await import('../lib/quant-runs.mjs');
 const ownerStore=createQuantRunStore(join(root,'alpha-alice.json'));
 const saved=await ownerStore.append('Research', {study:'strategy',status:'available',inputSha256:'b'.repeat(64)});
 const api=createPrivateWorkspaceApi({policyPath,auditPath,
  savedStudies:({workspaceId,ownerId})=>createQuantRunStore(join(root,workspaceId+'-'+ownerId+'.json'))});
 const server=createServer(async(req,res)=>{
  if(!await api(req,res,new URL(req.url,'http://localhost')))res.writeHead(404).end();
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api/private-research/saved-studies';
 const get=(query,key,method='GET')=>fetch(url+query,{method,headers:key?{Authorization:'Bearer '+key}:{}});
 const list='?mode=strategy';
 const detail='?id='+saved.id;
 assert.equal((await get(list)).status,401);
 assert.equal((await get(list,catalog)).status,404);
 assert.equal((await get(list,alice,'POST')).status,405);
 assert.equal((await get(list+'&ownerId=bob',alice)).status,404);
 assert.equal((await get(detail,bob)).status,404);
 assert.equal((await get(detail,other)).status,404);
 const listing=await get(list,alice);
 assert.equal(listing.headers.get('cache-control'),'private, no-store');
 assert.deepEqual((await listing.json()).runs.map(run=>run.id),[saved.id]);
 assert.deepEqual((await (await get(detail,alice)).json()).study,await ownerStore.get(saved.id));
 assert.equal((await verifyPrivateWorkspaceAudit(auditPath)).entries,2);
 const audit=await readFile(auditPath,'utf8');
 assert(audit.includes('"studyOwnerId":"alice"'));
 assert(!audit.includes(alice));
 await writeFile(auditPath,audit.replace('"studyOwnerId":"alice"','"studyOwnerId":"bob"'));
 assert.equal((await get(detail,alice)).status,503);
});
