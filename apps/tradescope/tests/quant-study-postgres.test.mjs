import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import pg from 'pg';
import {createQuantRunStore} from '../lib/quant-runs.mjs';
import {createPostgresQuantRunStore,prepareQuantStudySchema} from '../lib/quant-study-postgres.mjs';

const connectionString=process.env.RESEARCHOS_STUDY_TEST_DATABASE_URL;
const transfer=fileURLToPath(new URL('../scripts/quant-study-transfer.mjs',import.meta.url));
const exec=promisify(execFile);

test('PostgreSQL staging preserves local studies across connections and isolates owners and workspaces',
 {skip:!connectionString},async t=>{
  const pool=new pg.Pool({connectionString});
  const workspaceId=randomUUID();
  const dir=await mkdtemp(join(tmpdir(),'study-parity-'));
  t.after(async()=>{
   try{await pool.query('DELETE FROM researchos_quant_study_journals WHERE workspace_id=ANY($1)',
    [[workspaceId,workspaceId+'-other']]);}
   finally{await pool.end();await rm(dir,{recursive:true,force:true});}
  });
  await prepareQuantStudySchema(pool);
  const journal=join(dir,'runs.json');
  const source=createQuantRunStore(journal,{now:()=>new Date('2026-12-07T00:00:00Z')});
  const scope={workspaceId,ownerId:'researcher'};
  const target=createPostgresQuantRunStore(pool,scope);
  const reopened=createPostgresQuantRunStore(pool,scope);
  const report={study:'strategy',status:'available',methodVersion:'v1',inputSha256:'a'.repeat(64),
   inputs:{costBps:5},net:{totalReturn:.02}};
  const first=await source.append('Strategy',report);
  const stress=await source.append('Stress',{...report,study:'stress',portfolioReturn:-.1});
  const snapshot=await source.exportSnapshot();

  const results=await Promise.all([target.importSnapshot(snapshot),reopened.importSnapshot(snapshot)]);
  assert.deepEqual(results.map(result=>result.imported).sort(),[0,2]);
  assert.deepEqual(await reopened.exportSnapshot(),snapshot);
  for(const mode of ['strategy','stress'])assert.deepEqual(await reopened.list(mode),await source.list(mode));
  assert.deepEqual(await reopened.get(stress.id),await source.get(stress.id));

  const otherOwner=createPostgresQuantRunStore(pool,{...scope,ownerId:'another'});
  const otherWorkspace=createPostgresQuantRunStore(pool,{...scope,workspaceId:workspaceId+'-other'});
  await assert.rejects(otherOwner.get(first.id),{status:404});
  assert.deepEqual(await otherWorkspace.list('strategy'),[]);

  async function transferStudy(operation,ownerId){
   const {stdout}=await exec(process.execPath,[transfer,operation,journal,workspaceId,ownerId],{
    env:{...process.env,RESEARCHOS_STUDY_STAGING_DATABASE_URL:connectionString}
   });
   return JSON.parse(stdout);
  }
  assert.deepEqual(await transferStudy('stage','another'),{imported:2,alreadyPresent:0});
  assert.deepEqual(await transferStudy('verify','another'),{
   verified:true,count:2,snapshotSha256:snapshot.snapshotSha256
  });

  const extra=await source.append('Extra',report);
  const {snapshotSha256,...changed}=await source.exportSnapshot();
  changed.runs.find(run=>run.id===first.id).name='Conflict';
  await assert.rejects(reopened.importSnapshot({...changed,
   snapshotSha256:createHash('sha256').update(JSON.stringify(changed)).digest('hex')}),{status:409});
  await assert.rejects(target.get(extra.id),{status:404});
  await Promise.all([target.append('First write',report),reopened.append('Second write',report)]);
  assert.equal((await target.list('strategy')).length,3);
  await assert.rejects(transferStudy('verify','another'),/Staged journal differs/);
 });
