import pg from 'pg';
import {preparePortfolioSchema} from '../lib/portfolio-postgres.mjs';
const connectionString=process.env.RESEARCHOS_PORTFOLIO_MIGRATION_DATABASE_URL;
if(!connectionString)throw Error('Set a dedicated portfolio migration database URL');
const pool=new pg.Pool({connectionString,connectionTimeoutMillis:5000,statement_timeout:15000});
try{await preparePortfolioSchema(pool);console.log('Portfolio schema prepared; configure separate read/write role grants.');}finally{await pool.end();}
