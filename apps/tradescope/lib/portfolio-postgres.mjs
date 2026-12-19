import {createHash} from 'node:crypto';
import {normalizePortfolioTransaction,replayPortfolio} from './portfolio-ledger.mjs';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const identity=/^[a-z0-9][a-z0-9-]{0,63}$/;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export async function preparePortfolioSchema(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS researchos_portfolio_journals (
  workspace text NOT NULL, owner_id text NOT NULL, journal text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace,owner_id)
 );`);
}
function decode(row){
 if(!row)return [];
 try{
  if(Buffer.byteLength(row.journal)>4e6)throw Error();
  const {schemaVersion,entries}=JSON.parse(row.journal);if(schemaVersion!==1||!Array.isArray(entries)||entries.length>2000)throw Error();
  const ids=new Set();let previousHash=null,previousDate='';
  for(const [i,e] of entries.entries()){
   const transaction=normalizePortfolioTransaction(e.transaction);
   const core={revision:i+1,id:e.id,previousHash,transaction,recordedAt:e.recordedAt};
   if(!idPattern.test(e.id)||ids.has(e.id)||e.previousHash!==previousHash||e.revision!==i+1||
      !Number.isFinite(Date.parse(e.recordedAt))||transaction.date<previousDate||hash(core)!==e.hash)throw Error();
   ids.add(e.id);previousHash=e.hash;previousDate=transaction.date;
  }
  replayPortfolio(entries);return entries;
 }catch{throw fail('Portfolio journal integrity failure',503);}
}
export function createPostgresPortfolioStore(pool,{workspaceId,ownerId},{validateSymbol=async()=>false}={}){
 if(![workspaceId,ownerId].every(x=>typeof x==='string'&&identity.test(x)))throw fail('Invalid portfolio identity');
 const keys=[workspaceId,ownerId],where='workspace=$1 AND owner_id=$2',select='SELECT journal FROM researchos_portfolio_journals WHERE '+where;
 const snapshot=async()=>{const entries=decode((await pool.query(select,keys)).rows[0]);return {schemaVersion:1,revision:entries.length,...replayPortfolio(entries),entries};};
 async function append({id,expectedRevision,transaction}={}){
  if(typeof id!=='string'||!idPattern.test(id)||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)throw fail('Valid transaction ID and revision required');
  const t=normalizePortfolioTransaction(transaction);
  if(t.symbol&&!await validateSymbol(t.symbol))throw fail('Register issuer before recording trades');
  const c=await pool.connect();let releaseError;
  try{
   await c.query('BEGIN');
   await c.query('INSERT INTO researchos_portfolio_journals (workspace,owner_id,journal) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[...keys,JSON.stringify({schemaVersion:1,entries:[]})]);
   const entries=decode((await c.query(select+' FOR UPDATE',keys)).rows[0]);
   const prior=entries.find(e=>e.id===id);
   if(prior){
    if(hash(prior.transaction)!==hash(t))throw fail('Transaction ID conflict',409);
    await c.query('COMMIT');return {schemaVersion:1,revision:entries.length,entry:prior,duplicate:true};
   }
   if(expectedRevision!==entries.length||entries.length>=2000||t.date<(entries.at(-1)?.transaction.date||''))throw fail('Journal changed, full or transaction date precedes history',409);
   const core={revision:entries.length+1,id,previousHash:entries.at(-1)?.hash??null,transaction:t,recordedAt:new Date().toISOString()};
   const entry={...core,hash:hash(core)};entries.push(entry);replayPortfolio(entries);
   await c.query('UPDATE researchos_portfolio_journals SET journal=$3,updated_at=now() WHERE '+where,[...keys,JSON.stringify({schemaVersion:1,entries})]);
   await c.query('COMMIT');return {schemaVersion:1,revision:entries.length,entry,duplicate:false};
  }catch(e){try{await c.query('ROLLBACK');}catch(err){releaseError=err;}throw e;}finally{c.release(releaseError);}
 }
 return {snapshot,append};
}
