import pg from 'pg';
const connectionString=process.env.RESEARCHOS_USER_MIGRATION_DATABASE_URL;
if(!connectionString)throw Error('Dedicated user schema migration URL required');
const pool=new pg.Pool({connectionString,connectionTimeoutMillis:5000,statement_timeout:15000});
try{
 await pool.query(`CREATE TABLE IF NOT EXISTS researchos_user_profiles (
 user_id text PRIMARY KEY CHECK(user_id ~ '^[a-f0-9]{64}$'),
 role text NOT NULL DEFAULT 'member' CHECK(role='member'),
 created_at timestamptz NOT NULL DEFAULT now(),
 last_login_at timestamptz NOT NULL DEFAULT now()
 )`);
 console.log('User profile schema prepared; grant only SELECT, INSERT(user_id), UPDATE(last_login_at) to the application role.');
}finally{await pool.end();}
