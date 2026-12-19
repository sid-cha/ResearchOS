import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// Single-process, bounded local research history, not an execution or notification service.
export function createLiveSignalStore({filename=null,maxRecords=500}={}){
 if(!Number.isInteger(maxRecords)||maxRecords<1||maxRecords>5000)throw Error('Invalid retention bound');
 let records=[],status=filename?'READY':'MEMORY_ONLY';
 if(filename){
  try{
   const size=fs.statSync(filename).size;
   if(size>8*1024*1024)throw Error('Size limit');
   const parsed=JSON.parse(fs.readFileSync(filename,'utf8'));
   if(parsed.schemaVersion!==1||!Array.isArray(parsed.records)||parsed.records.length>5000||
      parsed.records.some(r=>!r||typeof r.id!=='string'||!['SIGNAL_CHANGE','BAR_REVISION'].includes(r.type)||typeof r.symbol!=='string'||!Number.isFinite(Date.parse(r.observedAt))))throw Error('Invalid history');
   records=parsed.records.slice(-maxRecords);
  }catch(e){if(e.code!=='ENOENT')status='READ_FAILED';}
 }
 function append(record){
  const next=[...records,{...structuredClone(record),id:randomUUID()}].slice(-maxRecords);
  if(filename&&status!=='READ_FAILED'){
   let temp;
   try{
    fs.mkdirSync(path.dirname(filename),{recursive:true,mode:0o700});
    temp=filename+'.'+randomUUID()+'.tmp';
    fs.writeFileSync(temp,JSON.stringify({schemaVersion:1,records:next}),{mode:0o600,flag:'wx',flush:true});
    fs.renameSync(temp,filename);status='READY';
   }catch{status='WRITE_FAILED';if(temp)try{fs.unlinkSync(temp);}catch{}}
  }
  records=next;
 }
 return {append,snapshot:()=>({schemaVersion:1,status,retention:maxRecords,records:structuredClone(records).reverse(),
  note:'Local descriptive signal transitions and observed bar revisions; not trade instructions, delivery receipts, or point-in-time backtest evidence.'})};
}
