import {createHash} from 'node:crypto';

const fail=message=>Object.assign(new TypeError(message),{status:400});
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const CODE=/^[a-z][a-z0-9_.-]{0,79}$/;
const REF=/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,179}$/;
const DAY=86400000;
const MAX_WINDOW=365*DAY;
const DEFAULT_WINDOW=24*60*60*1000;
const MAX_EVENTS=100;
const MAX_INPUT_BYTES=1024*1024;
const MAX_EVENT_BYTES=20000;
const compare=(left,right)=>left<right?-1:left>right?1:0;

function boundedString(value,label,max=300){
 if(typeof value!=='string')throw fail(`${label} must be a string`);
 const result=value.trim();
 if(!result||result.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result))throw fail(`${label} is invalid`);
 return result;
}

function refs(value,label){
 if(value===undefined||value===null)return [];
 if(!Array.isArray(value)||value.length>100)throw fail(`${label} must be an array of at most 100 identifiers`);
 return [...new Set(Array.from(value,item=>{
  if(typeof item!=='string'||!REF.test(item))throw fail(`${label} contains an invalid identifier`);
  return item;
 }))].sort();
}

function clock(value,label){
 const match=typeof value==='string'&&value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/i);
 if(!match||value.length>40)throw fail(`${label} must be a full ISO instant`);
 const [,yearText,monthText,dayText,hourText,minuteText,secondText,zone,,offsetHourText,offsetMinuteText]=match;
 const year=Number(yearText),month=Number(monthText),day=Number(dayText),hour=Number(hourText),minute=Number(minuteText),second=Number(secondText);
 const offsetHour=Number(offsetHourText??0),offsetMinute=Number(offsetMinuteText??0);
 const daysInMonth=month>=1&&month<=12?new Date(Date.UTC(year,month,0)).getUTCDate():0;
 if(year<1000||day<1||day>daysInMonth||hour>23||minute>59||second>59||offsetHour>14||offsetMinute>59||(offsetHour===14&&offsetMinute!==0)){
  throw fail(`${label} must be a valid ISO instant`);
 }
 const time=Date.parse(value);
 if(!Number.isFinite(time))throw fail(`${label} must be a valid ISO instant`);
 return new Date(time).toISOString();
}

function clocksFor(input){
 const given=input.clocks===undefined?{}:input.clocks;
 if(!object(given))throw fail('clocks must be an object');
 const result={};
 for(const [key,value] of Object.entries(given)){
  if(!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key))throw fail('clock names must be bounded identifiers');
  if(value!==undefined&&value!==null)result[key]=clock(value,`clocks.${key}`);
 }
 for(const key of ['occurredAt','eventAt','eventTime','startAt','endAt','startedAt','endedAt','publishedAt','releasedAt','reportedAt','observedAt','firstSeenAt','updatedAt','providerUpdatedAt','sourceUpdatedAt']){
  if(result[key]===undefined&&input[key]!==undefined&&input[key]!==null)result[key]=clock(input[key],key);
 }
 if(input.eventClock!==undefined&&input.eventClock!==null){
  if(typeof input.eventClock==='string')result.eventClock=clock(input.eventClock,'eventClock');
  else if(object(input.eventClock)){
   for(const key of ['startAt','endAt']){
    if(input.eventClock[key]!==undefined&&input.eventClock[key]!==null)result[`eventClock.${key}`]=clock(input.eventClock[key],`eventClock.${key}`);
   }
   if(!result['eventClock.startAt']&&!result['eventClock.endAt'])throw fail('eventClock requires startAt or endAt');
  }else throw fail('eventClock must be an ISO instant or a bounded interval');
 }
 return result;
}

function regionList(input){
 if(input.regions!==undefined&&(!Array.isArray(input.regions)||input.regions.length>32))throw fail('regions must contain at most 32 regions');
 const values=input.regions===undefined?[]:[...input.regions];
 if(input.region!==undefined&&input.region!==null)values.push(input.region);
 if(values.length>32)throw fail('regions must contain at most 32 regions');
 const result=new Map();
 for(const value of values){
  if(!object(value))throw fail('Each region must be an object');
  const code=value.code==null?null:boundedString(value.code,'region code',64);
  const name=value.name==null?null:boundedString(value.name,'region name',120);
  const level=value.level==null?null:boundedString(value.level,'region level',40);
  if(!code&&!name)throw fail('Each region requires a code or name');
  const key=code?`code:${code.toLowerCase()}`:`name:${name.toLowerCase()}`;
  result.set(JSON.stringify({code,name,level}),{code,name,level,key});
 }
 return [...result.entries()].sort(([,a],[,b])=>compare(a.key,b.key)||compare(JSON.stringify(a),JSON.stringify(b)))
  .map(([,value])=>({code:value.code,name:value.name,level:value.level}));
}

function causesFor(input){
 const value=input.causeHypotheses??input.causes??[];
 if(!Array.isArray(value)||value.length>50)throw fail('causeHypotheses must contain at most 50 hypotheses');
 return Array.from(value,item=>{
  const hypothesis=typeof item==='string'?item:item?.hypothesis??item?.text??item?.label;
  const normalized={hypothesis:boundedString(hypothesis,'cause hypothesis',300),status:'hypothesis'};
  if(object(item)&&item.id!==undefined)normalized.id=boundedString(item.id,'cause hypothesis id',120);
  if(object(item)&&item.evidenceIds!==undefined)normalized.evidenceIds=refs(item.evidenceIds,'cause evidenceIds');
  return normalized;
 }).sort((a,b)=>compare(JSON.stringify(a),JSON.stringify(b)));
}

function safeValue(value,depth=0){
 if(depth>4)throw fail('update value is too deeply nested');
 if(value===null||typeof value==='boolean')return value;
 if(typeof value==='number'&&Number.isFinite(value))return value;
 if(typeof value==='string'){
  if(value.length>1000)throw fail('update value is too long');
  return value;
 }
 if(Array.isArray(value)){
  if(value.length>50)throw fail('update arrays may contain at most 50 values');
  return Array.from(value,item=>safeValue(item,depth+1));
 }
 if(object(value)){
  const entries=Object.entries(value);
  if(entries.length>30)throw fail('update objects may contain at most 30 fields');
  return Object.fromEntries(entries.sort(([a],[b])=>compare(a,b)).map(([key,item])=>[
   boundedString(key,'update key',80),safeValue(item,depth+1)
  ]));
 }
 throw fail('update values must be JSON-safe');
}

function updatesFor(input){
 const updates=input.updates??input.conflictingUpdates??[];
 if(!Array.isArray(updates)||updates.length>100)throw fail('updates must contain at most 100 entries');
 return Array.from(updates,item=>{
  if(!object(item))throw fail('Each update must be an object');
  const result={};
  if(item.id!==undefined){
   if(typeof item.id!=='string'||!REF.test(item.id))throw fail('update id is invalid');
   result.id=item.id;
  }
  if(item.field!==undefined)result.field=boundedString(item.field,'update field',80);
  if(Object.prototype.hasOwnProperty.call(item,'value'))result.value=safeValue(item.value);
  if(item.sourceId!==undefined){
   if(typeof item.sourceId!=='string'||!REF.test(item.sourceId))throw fail('update sourceId is invalid');
   result.sourceId=item.sourceId;
  }
  if(item.observedAt!==undefined)result.observedAt=clock(item.observedAt,'update observedAt');
  if(item.evidenceIds!==undefined)result.evidenceIds=refs(item.evidenceIds,'update evidenceIds');
  return result;
 }).sort((a,b)=>compare(JSON.stringify(a),JSON.stringify(b)));
}

function normalizeEvent(input){
 if(!object(input))throw fail('Each event must be an object');
 let family=input.family??input.canonical?.family??null;
 let subtype=input.subtype??input.canonical?.subtype??null;
 if(family!==null){
  if(typeof family!=='string'||!CODE.test(family))throw fail('family must be a canonical lowercase code');
 }
 if(subtype!==null){
  if(typeof subtype!=='string'||!CODE.test(subtype))throw fail('subtype must be a canonical lowercase code');
 }
 const sourceIds=refs(input.sourceIds??(input.sourceId==null?[]:[input.sourceId]),'sourceIds');
 if(input.sources!==undefined)sourceIds.push(...refs(input.sources,'sources'));
 const uniqueSourceIds=[...new Set(sourceIds)].sort();
 const eventId=input.eventId??input.id??uniqueSourceIds[0];
 if(typeof eventId!=='string'||!REF.test(eventId))throw fail('Each event requires a bounded eventId, id, or source identifier');
 if(input.evidence!==undefined&&!Array.isArray(input.evidence))throw fail('evidence must be an array');
 const evidenceIds=refs(input.evidenceIds??[],'evidenceIds');
 if(input.evidence!==undefined){
  if(input.evidence.length>100)throw fail('evidence may contain at most 100 entries');
  for(const entry of input.evidence){
   if(!object(entry)||typeof entry.id!=='string'||!REF.test(entry.id))throw fail('Each evidence entry requires a valid id');
   evidenceIds.push(entry.id);
  }
 }
 const incidentIds=[
  ...refs(input.incidentIds??[],'incidentIds'),
  ...refs(input.incidentId==null?[]:[input.incidentId],'incidentId'),
  ...refs(input.incidentGroupId==null?[]:[input.incidentGroupId],'incidentGroupId')
 ].filter((value,index,array)=>array.indexOf(value)===index).sort();
 const causeHypotheses=causesFor(input),updates=updatesFor(input);
 const event={
  eventId,family,subtype,sourceIds:uniqueSourceIds,
  evidenceIds:[...new Set([...evidenceIds,...causeHypotheses.flatMap(cause=>cause.evidenceIds??[]),...updates.flatMap(update=>update.evidenceIds??[])])].sort(),
  incidentIds,regions:regionList(input),clocks:clocksFor(input),
  causeHypotheses,updates
 };
 event.sourceIds=[...new Set([...event.sourceIds,...updates.flatMap(update=>update.sourceId?[update.sourceId]:[])])].sort();
 const serialized=JSON.stringify(event);
 if(Buffer.byteLength(serialized)>MAX_EVENT_BYTES)throw fail('An event exceeds the 20 KB normalized record limit');
 return event;
}

function eventRange(event){
 const clocks=event.clocks;
 const eventTime=clocks.eventClock??clocks.occurredAt??clocks.eventAt??clocks.eventTime;
 const start=clocks['eventClock.startAt']??clocks.startAt??clocks.startedAt??eventTime??clocks['eventClock.endAt']??clocks.endAt??clocks.endedAt;
 const end=clocks['eventClock.endAt']??clocks.endAt??clocks.endedAt??eventTime??start;
 if(!start||!end)return null;
 const startMs=Date.parse(start),endMs=Date.parse(end);
 return {startMs:Math.min(startMs,endMs),endMs:Math.max(startMs,endMs)};
}

function windowFor(event,options){
 const specific=`${event.family}.${event.subtype}`;
 if(Object.prototype.hasOwnProperty.call(options.timeWindows,specific))return options.timeWindows[specific];
 if(Object.prototype.hasOwnProperty.call(options.timeWindows,event.family))return options.timeWindows[event.family];
 return options.timeWindowMs;
}

function assess(left,right,options){
 const reasons=[];
 if(!left.family||!left.subtype||!right.family||!right.subtype)reasons.push('missing_canonical_family_or_subtype');
 else if(left.family!==right.family||left.subtype!==right.subtype)reasons.push('canonical_type_mismatch');
 let sharedRegions=[];
 if(left.regions.length&&right.regions.length){
  const rightKeys=new Set(right.regions.map(regionKey));
  sharedRegions=left.regions.filter(region=>rightKeys.has(regionKey(region))).map(region=>regionKey(region));
  if(!sharedRegions.length)reasons.push('region_mismatch');
 }
 const rangeA=eventRange(left),rangeB=eventRange(right);
 if(!rangeA||!rangeB)reasons.push('missing_event_clock');
 const windowMs=windowFor(left,options);
 if(rangeA&&rangeB){
  const gap=Math.max(0,rangeA.startMs-rangeB.endMs,rangeB.startMs-rangeA.endMs);
  if(gap>windowMs)reasons.push('outside_time_window');
 }else reasons.push('outside_time_window_unassessable');
 const shared={
  incidentIds:left.incidentIds.filter(value=>right.incidentIds.includes(value)),
  sourceIds:left.sourceIds.filter(value=>right.sourceIds.includes(value)),
  evidenceIds:left.evidenceIds.filter(value=>right.evidenceIds.includes(value))
 };
 if(!shared.incidentIds.length&&!shared.sourceIds.length&&!shared.evidenceIds.length)reasons.push('no_shared_event_identity_reference');
 const linkage=shared.incidentIds.length?'shared_incident_identifier':shared.sourceIds.length?'shared_source_identifier':shared.evidenceIds.length?'shared_evidence_reference':null;
 const allowed=reasons.length===0;
 return {allowed,reasons,shared,linkage,windowMs};
}

function regionKey(region){
 return region.code?`code:${region.code.toLowerCase()}`:`name:${region.name.toLowerCase()}`;
}

function hashId(ids){
 return `evt-cluster-${createHash('sha256').update(ids.join('\n')).digest('hex').slice(0,20)}`;
}

function optionsFor(options){
 if(options===undefined)options={};
 if(!object(options))throw fail('options must be an object');
 const maxEvents=options.maxEvents??MAX_EVENTS;
 if(!Number.isInteger(maxEvents)||maxEvents<1||maxEvents>MAX_EVENTS)throw fail(`maxEvents must be an integer from 1 to ${MAX_EVENTS}`);
 const timeWindowMs=options.timeWindowMs??DEFAULT_WINDOW;
 if(!Number.isSafeInteger(timeWindowMs)||timeWindowMs<0||timeWindowMs>MAX_WINDOW)throw fail(`timeWindowMs must be between 0 and ${MAX_WINDOW}`);
 const timeWindows=options.timeWindows??{};
 if(!object(timeWindows)||Object.keys(timeWindows).length>100)throw fail('timeWindows must be an object with at most 100 entries');
 const windows=[];
 for(const [key,value] of Object.entries(timeWindows)){
  if(!/^[a-z][a-z0-9_.-]{0,160}$/.test(key)||!Number.isSafeInteger(value)||value<0||value>MAX_WINDOW){
   throw fail('Each timeWindows key and duration must be valid');
  }
  windows.push([key,value]);
 }
 return {maxEvents,timeWindowMs,timeWindows:Object.fromEntries(windows)};
}

function conflictUpdates(members){
 const valuesByField=new Map();
 for(const member of members)for(const update of member.updates){
  if(update.field===undefined||!Object.prototype.hasOwnProperty.call(update,'value'))continue;
  const key=JSON.stringify(update.value);
  if(!valuesByField.has(update.field))valuesByField.set(update.field,new Map());
  const group=valuesByField.get(update.field);
  if(!group.has(key))group.set(key,[]);
  group.get(key).push({eventId:member.eventId,sourceIds:member.sourceIds});
 }
 return [...valuesByField.entries()].filter(([,values])=>values.size>1).sort(([a],[b])=>compare(a,b)).map(([field,values])=>({
  field,values:[...values.entries()].sort(([a],[b])=>compare(a,b)).map(([value,references])=>({
   value:JSON.parse(value),references:references.sort((a,b)=>compare(a.eventId,b.eventId))
  }))
 }));
}

function makeCluster(members,mergeDecisions){
 const eventIds=members.map(member=>member.eventId).sort();
 const canonicalValues=members.flatMap(member=>member.family&&member.subtype?[`${member.family}.${member.subtype}`]:[]);
 const canonical=[...new Set(canonicalValues)].sort();
 const regions=new Map();
 for(const member of members)for(const region of member.regions)regions.set(JSON.stringify(region),region);
 const causeHypotheses=new Map();
 for(const member of members)for(const cause of member.causeHypotheses){
  const key=JSON.stringify(cause);
  if(!causeHypotheses.has(key))causeHypotheses.set(key,{...cause,sourceEventIds:[],sourceIds:[]});
  const result=causeHypotheses.get(key);
  result.sourceEventIds.push(member.eventId);result.sourceIds.push(...member.sourceIds);
 }
 const sourceIds=[...new Set(members.flatMap(member=>member.sourceIds))].sort();
 const evidenceIds=[...new Set(members.flatMap(member=>member.evidenceIds))].sort();
 return {
  id:hashId(eventIds),eventIds,canonical:canonical.length===1?{family:canonical[0].split('.')[0],subtype:canonical[0].slice(canonical[0].indexOf('.')+1)}:null,
  regions:[...regions.entries()].sort(([a],[b])=>compare(a,b)).map(([,region])=>region),
  sourceIds,evidenceIds,
  causeHypotheses:[...causeHypotheses.entries()].sort(([a],[b])=>compare(a,b)).map(([,cause])=>({
   ...cause,sourceEventIds:[...new Set(cause.sourceEventIds)].sort(),sourceIds:[...new Set(cause.sourceIds)].sort()
  })),
  updates:members.flatMap(member=>member.updates.map(update=>({eventId:member.eventId,...update}))),
  conflictingUpdates:conflictUpdates(members),
  members:members.map(member=>({...member,regions:member.regions.map(region=>({...region})),causeHypotheses:member.causeHypotheses.map(cause=>({...cause})),updates:member.updates.map(update=>({...update}))})),
  mergeReasons:mergeDecisions.sort((a,b)=>compare(a.eventIds.join('\0'),b.eventIds.join('\0'))).map(({eventIds:ids,reasonCodes})=>({eventIds:ids,reasonCodes}))
 };
}

export function clusterEvents(events,options={}){
 const config=optionsFor(options);
 if(!Array.isArray(events)||events.length>config.maxEvents)throw fail(`events must be an array of at most ${config.maxEvents} records`);
 let inputBytes;
 try{inputBytes=Buffer.byteLength(JSON.stringify(events));}catch{throw fail('events must be JSON-serializable');}
 if(inputBytes>MAX_INPUT_BYTES)throw fail('events exceeds the 1 MB input limit');
 const normalized=Array.from(events,normalizeEvent).sort((a,b)=>compare(a.eventId,b.eventId));
 if(new Set(normalized.map(event=>event.eventId)).size!==normalized.length)throw fail('event identifiers must be unique');
 const pairs=[];
 for(let left=0;left<normalized.length;left++)for(let right=left+1;right<normalized.length;right++){
  pairs.push({left,right,...assess(normalized[left],normalized[right],config)});
 }
 const sets=normalized.map((_,index)=>[index]);
 const root=index=>{
  for(let position=0;position<sets.length;position++)if(sets[position].includes(index))return position;
  return -1;
 };
 const pairIndex=new Map(pairs.map((pair,index)=>[`${pair.left}:${pair.right}`,index]));
 const priority=linkage=>linkage==='shared_incident_identifier'?0:linkage==='shared_source_identifier'?1:2;
 const candidates=pairs.filter(pair=>pair.allowed).sort((a,b)=>priority(a.linkage)-priority(b.linkage)||
  compare(normalized[a.left].eventId,normalized[b.left].eventId)||compare(normalized[a.right].eventId,normalized[b.right].eventId));
 for(const pair of candidates){
  const leftRoot=root(pair.left),rightRoot=root(pair.right);
  if(leftRoot===rightRoot)continue;
  const leftMembers=sets[leftRoot],rightMembers=sets[rightRoot];
  const completeLink=leftMembers.every(left=>rightMembers.every(right=>{
   const index=pairIndex.get(`${Math.min(left,right)}:${Math.max(left,right)}`);
   return index!==undefined&&pairs[index].allowed;
  }));
  if(completeLink){
   sets[leftRoot]=[...leftMembers,...rightMembers].sort((a,b)=>a-b);
   sets.splice(rightRoot,1);
  }
 }
 const grouped=sets.map(indices=>indices.map(index=>normalized[index])).sort((a,b)=>compare(a[0].eventId,b[0].eventId));
 const clusterFor=new Map();
 grouped.forEach((members,index)=>members.forEach(member=>clusterFor.set(member.eventId,index)));
 const decisions=pairs.map(pair=>{
  const left=normalized[pair.left],right=normalized[pair.right],same=clusterFor.get(left.eventId)===clusterFor.get(right.eventId);
  return {
   eventIds:[left.eventId,right.eventId],
   action:same?'merge':'split',
   reasonCodes:same?['shared_event_identity_reference',pair.linkage,'within_time_window','compatible_canonical_type',...(pair.shared.sourceIds.length?['shared_source_identifier']:[]),...(pair.shared.evidenceIds.length?['shared_evidence_reference']:[])].filter((value,index,array)=>value&&array.indexOf(value)===index):
    pair.allowed?['complete_link_constraint']:pair.reasons,
   sharedReferences:pair.shared,windowMs:pair.windowMs
  };
 });
 for(const members of grouped){
  if(members.length===1)decisions.push({eventIds:[members[0].eventId],action:'split',reasonCodes:['no_compatible_merge_candidate']});
 }
 decisions.sort((a,b)=>compare(a.eventIds.join('\0'),b.eventIds.join('\0'))||compare(a.action,b.action));
 const clusters=grouped.map(members=>{
  const memberSet=new Set(members.map(member=>member.eventId));
  const mergeDecisions=decisions.filter(decision=>decision.action==='merge'&&decision.eventIds.every(id=>memberSet.has(id)));
  return makeCluster(members,mergeDecisions);
 });
 return {
  clusters,decisions,
  policy:{
   method:'deterministic complete-link grouping',
   timeWindowMs:config.timeWindowMs,timeWindows:{...config.timeWindows},
   identitySignals:['shared_incident_identifier','shared_source_identifier','shared_evidence_reference'],
   ignoredSignals:['ticker','symbol','theme','headline similarity'],
   interpretation:'Grouping is a heuristic association, not a finding of causation, identity verification, or source truth.'
  }
 };
}
