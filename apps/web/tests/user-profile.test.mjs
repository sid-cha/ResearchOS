import test from 'node:test';
import assert from 'node:assert/strict';
import {profileIdentity,provisionProfile,provisionConfiguredProfile} from '../services/user-profile.ts';
test('profile identity is issuer-scoped, stable and does not disclose raw subject',()=>{
 const a={issuer:'https://id.example',subject:'alice'};
 assert.match(profileIdentity(a),/^[a-f0-9]{64}$/);
 assert.equal(profileIdentity(a),profileIdentity({...a}));
 assert.notEqual(profileIdentity(a),profileIdentity({...a,issuer:'https://other.example'}));
 assert.notEqual(profileIdentity(a),profileIdentity({...a,subject:'bob'}));
 assert.throws(()=>profileIdentity({...a,subject:''}));
});
test('provisioning uses a parameterized upsert and never trusts an asserted role',async()=>{
 const a={issuer:'https://id.example',subject:"' OR 1=1",role:'admin'};
 const db={query:async(sql,params)=>{assert.match(sql,/ON CONFLICT \(user_id\) DO UPDATE SET last_login_at=now\(\)/);assert.deepEqual(params,[profileIdentity(a)]);assert(!sql.includes(a.subject));return {rows:[{user_id:params[0],role:'member',created_at:new Date(),last_login_at:new Date()}]};}};
 assert.equal((await provisionProfile(db,a)).role,'member');
 await assert.rejects(provisionProfile({query:async()=>({rows:[{user_id:profileIdentity(a),role:'admin'}]})},a));
});
test('required profile mode fails closed when persistence is missing',async()=>{
 const old=process.env.TRADESCOPE_PROFILE_REQUIRED, oldUrl=process.env.TRADESCOPE_PROFILE_DATABASE_URL;
 try{process.env.TRADESCOPE_PROFILE_REQUIRED='1';delete process.env.TRADESCOPE_PROFILE_DATABASE_URL;await assert.rejects(provisionConfiguredProfile({issuer:'https://id.example',subject:'alice'}));}
 finally{if(old===undefined)delete process.env.TRADESCOPE_PROFILE_REQUIRED;else process.env.TRADESCOPE_PROFILE_REQUIRED=old;if(oldUrl!==undefined)process.env.TRADESCOPE_PROFILE_DATABASE_URL=oldUrl;}
});

test('Postgres profile persistence is idempotent and different issuer/subject pairs stay distinct',{skip:!process.env.RESEARCHOS_STUDY_TEST_DATABASE_URL},async()=>{
 const {default:pg}=await import('pg');
 const {randomUUID}=await import('node:crypto');
 const url=process.env.RESEARCHOS_STUDY_TEST_DATABASE_URL;
 // Execute the exact migration SQL via a fixture; CI database is disposable.
 const pool=new pg.Pool({connectionString:url});
 const issuer='https://test.example/'+randomUUID(),alice={issuer,subject:'alice'},bob={issuer,subject:'bob'};
 try{
  await pool.query(`CREATE TABLE IF NOT EXISTS researchos_user_profiles (
  user_id text PRIMARY KEY CHECK(user_id ~ '^[a-f0-9]{64}$'), role text NOT NULL DEFAULT 'member' CHECK(role='member'),
  created_at timestamptz NOT NULL DEFAULT now(),last_login_at timestamptz NOT NULL DEFAULT now())`);
  const [a,b]=await Promise.all([provisionProfile(pool,alice),provisionProfile(pool,alice)]);
  assert.equal(a.userId,b.userId); assert.equal(+a.createdAt,+b.createdAt);
  assert.notEqual((await provisionProfile(pool,bob)).userId,a.userId);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM researchos_user_profiles WHERE user_id = ANY($1)',[[profileIdentity(alice),profileIdentity(bob)]])).rows[0].count,2);
 }finally{await pool.query('DELETE FROM researchos_user_profiles WHERE user_id = ANY($1)',[[profileIdentity(alice),profileIdentity(bob)]]).catch(()=>{});await pool.end();}
});
