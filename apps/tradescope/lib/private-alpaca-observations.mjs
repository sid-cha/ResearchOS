import {createHash} from 'node:crypto';
import {marketEventIdentity, marketEventTimeNs, normalizeAlpacaEvent, validEventTimestamp} from './market-events.mjs';

const exactRecord=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
const digest=value=>createHash('sha256').update(value).digest('hex');

export function normalizePrivateAlpacaCapture(bytes) {
 const input=JSON.parse(bytes.toString('utf8'));
 if(!exactRecord(input,['schemaVersion','provider','feed','symbols','source','rows'])||input.schemaVersion!==1||
    input.provider!=='alpaca'||!['iex','sip'].includes(input.feed)||
    !Array.isArray(input.symbols)||!input.symbols.length||input.symbols.length>100||
    input.symbols.some(symbol=>typeof symbol!=='string'||!/^[A-Z][A-Z0-9.\-]{0,14}$/.test(symbol))||
    new Set(input.symbols).size!==input.symbols.length||
    !Array.isArray(input.rows)||!input.rows.length||input.rows.length>4096) {
  throw new Error('Expected a bounded version 1 Alpaca IEX or SIP capture');
 }
 if(!exactRecord(input.source,['rightsReference','permittedUse','redistribution'])||
    typeof input.source.rightsReference!=='string'||!input.source.rightsReference.trim()||
    input.source.rightsReference.length>160||/[\x00-\x1f\x7f]/.test(input.source.rightsReference)||
    input.source.permittedUse!=='private-offline-research'||input.source.redistribution!==false) {
  throw new Error('Declare the local rights reference and disable redistribution');
 }
 const symbols=new Set(input.symbols), identity=new Set(), observations=[], rejected=[];
 let priorReceipt=null, receiptRegressions=0, duplicates=0;
 for(const [index,row] of input.rows.entries()){
  const rowNumber=index+1;
  if(!exactRecord(row,['receivedAt','ingestedAt','message'])||
     !validEventTimestamp(row.receivedAt)||!validEventTimestamp(row.ingestedAt)||
     marketEventTimeNs(row.ingestedAt)<marketEventTimeNs(row.receivedAt)){
   rejected.push({row:rowNumber,reason:'invalid-capture-envelope-or-clock'});
   continue;
  }
  const receipt=marketEventTimeNs(row.receivedAt);
  if(priorReceipt!==null&&receipt<priorReceipt)receiptRegressions++;
  priorReceipt=receipt;
  const event=normalizeAlpacaEvent(row.message,{symbols,feed:input.feed,mode:'HISTORICAL',
   receivedAt:row.receivedAt,ingestedAt:row.ingestedAt});
  if(!event){
   rejected.push({row:rowNumber,reason:'unsupported-or-malformed-observation'});
   continue;
  }
  const key=marketEventIdentity(event);
  if(key!==null&&identity.has(key))duplicates++;
  if(key!==null)identity.add(key);
  observations.push({row:rowNumber,event});
 }
 const evidence={schemaVersion:1,kind:'private-alpaca-observations',provider:input.provider,feed:input.feed,
  source:{...input.source,entitlementStatus:'operator-declared-unverified',captureSha256:digest(bytes)},
  coverage:{inputRows:input.rows.length,acceptedRows:observations.length,rejectedRows:rejected.length,
   duplicateIdentities:duplicates,receiptRegressions,continuity:'unverified'},
  observations,rejected};
 return {...evidence,evidenceSha256:digest(JSON.stringify(evidence))};
}
