import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const SOURCE_ID=/^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/;
const MAX_SOURCES=50;
const MAX_CURSOR_LENGTH=2048;
const MAX_STORE_BYTES=524288;
const COVERAGE_STATES=new Set(['complete','partial','unknown']);
const ISO=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const integer=(value,min,max,label)=>{
 if(!Number.isInteger(value)||value<min||value>max)throw fail(`${label} is outside its supported bound`);
 return value;
};
const cursorOf=value=>{
 if(value===null)return null;
 if(typeof value!=='string'||value.length>MAX_CURSOR_LENGTH||/[\u0000-\u001f\u007f]/.test(value))throw fail('Source cursor is invalid');
 return value;
};
const snapshot=source=>({
 id:source.id,status:source.status,lastAttemptAt:source.lastAttemptAt,lastSuccessAt:source.lastSuccessAt,
 consecutiveFailures:source.consecutiveFailures,recordsFetched:source.recordsFetched,recordsCaptured:source.recordsCaptured,
 cursorPresent:source.cursor!==null,coverage:{...source.coverage},failure:source.failure
});
const defaultSource=id=>({
 id,cursor:null,status:'idle',lastAttemptAt:null,lastSuccessAt:null,consecutiveFailures:0,
 recordsFetched:0,recordsCaptured:0,coverage:{status:'unknown',recordsAvailable:null,recordsFetched:0,windowStart:null,windowEnd:null},
 failure:null
});
const safeCoverage=(input,recordsFetched)=>{
 if(input===undefined||input===null)input={};
 if(!object(input))throw fail('Source coverage summary is invalid');
 const status=input.status??'unknown';
 if(!COVERAGE_STATES.has(status))throw fail('Source coverage status is invalid');
 const recordsAvailable=input.recordsAvailable??null;
 if(recordsAvailable!==null&&(!Number.isSafeInteger(recordsAvailable)||recordsAvailable<0||recordsAvailable>1000000))throw fail('Source coverage count is invalid');
 const windowStart=input.windowStart??null,windowEnd=input.windowEnd??null;
 if(windowStart!==null&&!ISO(windowStart)||windowEnd!==null&&!ISO(windowEnd))throw fail('Source coverage window is invalid');
 return {status,recordsAvailable,recordsFetched,windowStart,windowEnd};
};

/**
 * Collects normalized event observations from injected adapters. An adapter is
 * {id, fetch({cursor, limit, signal})}, returning
 * {events: [{event, source?, observedAt?, historicalImport?, captureKind?}],
 *  nextCursor? (a non-secret continuation checkpoint), coverage?}. Adapters own provider access; this module never
 * selects URLs, reads credentials, or makes network requests.
 */
export function createEventCollector({
 filename,archive,sources,now=Date.now,maxEventsPerPoll=200,maxRetries=2,
 retryDelayMs=250,maxRetryDelayMs=5000,fetchTimeoutMs=30000,pollIntervalMs=60000,
 setTimeoutImpl=setTimeout,clearTimeoutImpl=clearTimeout,sleep
}={}){
 if(typeof filename!=='string'||!filename||filename.length>2048)throw fail('A valid event-collector filename is required');
 if(!archive||typeof archive.ingestBatch!=='function')throw fail('An event archive with batch ingestion is required');
 if(!Array.isArray(sources)||!sources.length||sources.length>MAX_SOURCES)throw fail('Configure between one and fifty source adapters');
 const adapters=new Map();
 for(const adapter of sources){
  if(!object(adapter)||typeof adapter.id!=='string'||!SOURCE_ID.test(adapter.id)||typeof adapter.fetch!=='function'||adapters.has(adapter.id))throw fail('Each source adapter needs a unique safe id and fetch function');
  adapters.set(adapter.id,adapter);
 }
 integer(maxEventsPerPoll,1,200,'Per-poll event limit');
 integer(maxRetries,0,5,'Retry count');
 integer(retryDelayMs,0,30000,'Retry delay');
 integer(maxRetryDelayMs,0,30000,'Maximum retry delay');
 integer(fetchTimeoutMs,100,120000,'Fetch timeout');
 integer(pollIntervalMs,1000,86400000,'Polling interval');
 if(typeof now!=='function'||typeof setTimeoutImpl!=='function'||typeof clearTimeoutImpl!=='function'||sleep!==undefined&&typeof sleep!=='function')throw fail('Collector scheduling functions are invalid');

 let state=null,loading=null,serial=Promise.resolve(),active=null,timer=null,started=false,closed=false;
 const clock=()=>{const value=Number(now());if(!Number.isFinite(value))throw fail('Collector clock is invalid',500);return value;};
 const timestamp=()=>new Date(clock()).toISOString();
 const pause=sleep??(delay=>new Promise(resolve=>setTimeoutImpl(resolve,delay)));
 const blankState=()=>({schema:1,sources:[...adapters.keys()].map(defaultSource)});
 function checkDocument(input){
  if(!object(input)||input.schema!==1||!Array.isArray(input.sources)||input.sources.length>MAX_SOURCES)throw fail('Event collector state has an invalid schema',500);
  const seen=new Set();
  const records=input.sources.map(item=>{
   if(!object(item)||typeof item.id!=='string'||!SOURCE_ID.test(item.id)||seen.has(item.id)||!['idle','healthy','failed'].includes(item.status)||
      item.cursor!==null&&typeof item.cursor!=='string'||item.cursor!==null&&(item.cursor.length>MAX_CURSOR_LENGTH||/[\u0000-\u001f\u007f]/.test(item.cursor))||
      item.lastAttemptAt!==null&&!ISO(item.lastAttemptAt)||item.lastSuccessAt!==null&&!ISO(item.lastSuccessAt)||
      !Number.isInteger(item.consecutiveFailures)||item.consecutiveFailures<0||item.consecutiveFailures>1000000||
      !Number.isInteger(item.recordsFetched)||item.recordsFetched<0||item.recordsFetched>1000000||
      !Number.isInteger(item.recordsCaptured)||item.recordsCaptured<0||item.recordsCaptured>1000000||
      !object(item.coverage)||!COVERAGE_STATES.has(item.coverage.status)||
      item.coverage.recordsAvailable!==null&&(!Number.isSafeInteger(item.coverage.recordsAvailable)||item.coverage.recordsAvailable<0||item.coverage.recordsAvailable>1000000)||
      !Number.isInteger(item.coverage.recordsFetched)||item.coverage.recordsFetched<0||item.coverage.recordsFetched>200||
      item.coverage.windowStart!==null&&!ISO(item.coverage.windowStart)||item.coverage.windowEnd!==null&&!ISO(item.coverage.windowEnd)||
      item.failure!==null&&!['source_failed','archive_failed','state_failed'].includes(item.failure))throw fail('Event collector source state is invalid',500);
   seen.add(item.id);
   return {id:item.id,cursor:item.cursor,status:item.status,lastAttemptAt:item.lastAttemptAt,lastSuccessAt:item.lastSuccessAt,
    consecutiveFailures:item.consecutiveFailures,recordsFetched:item.recordsFetched,recordsCaptured:item.recordsCaptured,
    coverage:{status:item.coverage.status,recordsAvailable:item.coverage.recordsAvailable,recordsFetched:item.coverage.recordsFetched,
     windowStart:item.coverage.windowStart,windowEnd:item.coverage.windowEnd},failure:item.failure};
  });
  const configured=records.filter(record=>adapters.has(record.id));
  for(const id of adapters.keys())if(!seen.has(id))configured.push(defaultSource(id));
  return {schema:1,sources:configured};
 }
 async function load(){
  if(state)return state;
  if(!loading)loading=(async()=>{
   try{
    const info=await fs.stat(filename);
    if(info.size>MAX_STORE_BYTES)throw fail('Event collector state exceeds its size bound',500);
    state=checkDocument(JSON.parse(await fs.readFile(filename,'utf8')));
   }catch(error){
    if(error.code==='ENOENT')state=blankState();
    else if(error.status===500)throw error;
    else throw fail('Event collector state could not be read safely',500);
   }
   return state;
  })().catch(error=>{loading=null;throw error;});
  return loading;
 }
 async function save(document){
  const contents=JSON.stringify(document,null,2)+'\n';
  if(Buffer.byteLength(contents)>MAX_STORE_BYTES)throw fail('Event collector state exceeds its size bound',500);
  const temporary=`${filename}.${randomUUID()}.tmp`;
  try{
   await fs.mkdir(path.dirname(filename),{recursive:true});
   await fs.writeFile(temporary,contents,{encoding:'utf8',mode:0o600});
   await fs.rename(temporary,filename);
  }catch{throw fail('Event collector state could not be saved safely',500);}
  finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
 }
 const write=operation=>{
  const pending=serial.then(async()=>{
   await load();const candidate=structuredClone(state),result=operation(candidate);
   await save(candidate);state=candidate;return result;
  });
  serial=pending.catch(()=>{});return pending;
 };
 const read=async operation=>{await serial;await load();return operation(state);};
 const recordFor=(document,id)=>{
  let record=document.sources.find(source=>source.id===id);
  if(!record){if(document.sources.length>=MAX_SOURCES)throw fail('Event collector source capacity reached',409);record=defaultSource(id);document.sources.push(record);}
  return record;
 };
 const persistFailure=async(id,attemptAt,failure,recordsFetched=0)=>{
  return write(document=>{
   const record=recordFor(document,id);
   Object.assign(record,{status:'failed',lastAttemptAt:attemptAt,consecutiveFailures:Math.min(1000000,record.consecutiveFailures+1),
    recordsFetched,recordsCaptured:0,coverage:{status:'unknown',recordsAvailable:null,recordsFetched,windowStart:null,windowEnd:null},failure});
   return {...snapshot(record),cursorAdvanced:false};
  });
 };
 const retry=async(operation,signal)=>{
  let lastError;
  for(let attempt=0;attempt<=maxRetries;attempt++){
   if(signal?.aborted)throw Object.assign(new Error('aborted'),{code:'ABORTED'});
   try{return await operation(attempt);}
   catch(error){
    lastError=error;
    if(attempt===maxRetries||signal?.aborted)break;
    const delay=Math.min(maxRetryDelayMs,retryDelayMs*2**attempt);
    if(delay)await pause(delay);
   }
  }
  throw lastError;
 };
 async function fetchWithTimeout(adapter,cursor,signal){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',abort,{once:true});
  let timeoutHandle;
  const timeout=new Promise((_,reject)=>{
   timeoutHandle=setTimeoutImpl(()=>{controller.abort();reject(Object.assign(new Error('timeout'),{code:'TIMEOUT'}));},fetchTimeoutMs);
  });
  try{
   return await Promise.race([Promise.resolve().then(()=>adapter.fetch({cursor,limit:maxEventsPerPoll,signal:controller.signal})),timeout]);
  }finally{
   if(timeoutHandle!==undefined)clearTimeoutImpl(timeoutHandle);
   signal?.removeEventListener('abort',abort);
  }
 }
 function pageOf(result){
  if(!object(result)||!Array.isArray(result.events)||result.events.length>maxEventsPerPoll)throw fail('Source returned an invalid or oversized event page');
  const nextCursor=result.nextCursor===undefined?undefined:cursorOf(result.nextCursor);
  const coverage=safeCoverage(result.coverage,result.events.length);
  return {events:result.events,nextCursor,coverage};
 }
 async function pollSource(id,signal){
  const adapter=adapters.get(id),attemptAt=timestamp();
  let previousCursor;
  try{previousCursor=await read(document=>recordFor(document,id).cursor);}
  catch{return {id,status:'failed',failure:'state_failed',recordsFetched:0,recordsCaptured:0,cursorAdvanced:false};}
  let page;
  try{
   page=pageOf(await retry(()=>fetchWithTimeout(adapter,previousCursor,signal),signal));
  }catch{
   let record;
   try{record=await persistFailure(id,attemptAt,'source_failed');}
   catch{return {id,status:'failed',failure:'state_failed',recordsFetched:0,recordsCaptured:0,cursorAdvanced:false};}
   return record;
  }
  try{
   let outcomes=[];
   if(page.events.length){
    outcomes=await retry(()=>archive.ingestBatch(page.events),signal);
    if(!Array.isArray(outcomes)||outcomes.length!==page.events.length)throw fail('Archive returned an invalid ingestion result',500);
   }
   const nextCursor=page.events.length&&page.nextCursor!==undefined?page.nextCursor:previousCursor;
   const cursorAdvanced=nextCursor!==previousCursor;
   const record=await write(document=>{
    const current=recordFor(document,id);
    Object.assign(current,{cursor:nextCursor,status:'healthy',lastAttemptAt:attemptAt,lastSuccessAt:timestamp(),consecutiveFailures:0,
     recordsFetched:page.events.length,recordsCaptured:outcomes.length,coverage:page.coverage,failure:null});
    return {...snapshot(current),cursorAdvanced};
   });
   return record;
  }catch{
   let record;
   try{record=await persistFailure(id,attemptAt,'archive_failed',page.events.length);}
   catch{return {id,status:'failed',failure:'state_failed',recordsFetched:page.events.length,recordsCaptured:0,cursorAdvanced:false};}
   return record;
  }
 }
 function clearTimer(){if(timer!==null){clearTimeoutImpl(timer);timer=null;}}
 function schedule(){
  clearTimer();
  if(!started||closed||active)return;
  timer=setTimeoutImpl(()=>{timer=null;void pollOnce().catch(()=>{}).finally(schedule);},pollIntervalMs);
  timer?.unref?.();
 }
 async function pollOnce({signal}={}){
  if(closed)throw fail('Event collector is closed',409);
  if(active)return {action:'busy',sources:[]};
  const run={controller:new AbortController()};
  active=run;clearTimer();
  const abort=()=>run.controller.abort();
  if(signal?.aborted)run.controller.abort();else signal?.addEventListener('abort',abort,{once:true});
  const startedAt=timestamp();
  try{
   await serial;await load();
   const results=[];
   for(const id of adapters.keys()){
    if(run.controller.signal.aborted)break;
    results.push(await pollSource(id,run.controller.signal));
   }
   return {action:run.controller.signal.aborted?'cancelled':results.some(item=>item.status==='failed')?'partial':'completed',
    startedAt,finishedAt:timestamp(),sources:results};
  }finally{
   signal?.removeEventListener('abort',abort);
   if(active===run)active=null;
   schedule();
  }
 }
 const getStatus=()=>read(document=>({
  started,closed,sourceCount:adapters.size,running:Boolean(active),pollIntervalMs,
  sources:[...adapters.keys()].map(id=>snapshot(recordFor(document,id)))
 }));
 return {
  pollOnce,
  getStatus,
  async start(){
   if(closed)throw fail('Event collector is closed',409);
   await serial;await load();started=true;
   if(!active&&!timer){timer=setTimeoutImpl(()=>{timer=null;void pollOnce().catch(()=>{});},0);timer?.unref?.();}
   return getStatus();
  },
  close(){if(closed)return;closed=true;started=false;clearTimer();active?.controller.abort();},
 };
}
