import pg from 'pg';
import {preparePulseAlertSchema} from '../lib/pulse-alert-postgres.mjs';
const connectionString=process.env.RESEARCHOS_PULSE_MIGRATION_DATABASE_URL;
if(!connectionString)throw Error('Dedicated pulse alert migration URL required');
const pool=new pg.Pool({connectionString,connectionTimeoutMillis:5000,statement_timeout:15000});
try{await preparePulseAlertSchema(pool);console.log('Pulse alert schema prepared; separate API and worker privileges required.');}finally{await pool.end();}
