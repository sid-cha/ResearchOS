import {createHash, randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {open, realpath, stat, readdir, link, unlink} from 'node:fs/promises';
import {isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createMboDataset} from './mbo-dataset.mjs';

const maxBytes = 4 * 1024 * 1024;
const maxEntries = 256;
const idPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const sha = value => createHash('sha256').update(value).digest('hex');
const maxNanoseconds = 9223372036854775807n;

export function privateReceiveTimestamp(value) {
 return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= maxNanoseconds;
}

function exactRecord(value, keys, name) {
 if (!value || typeof value !== 'object' || Array.isArray(value) ||
     Object.keys(value).length !== keys.length ||
     !keys.every(key => Object.hasOwn(value, key))) throw new Error('Invalid ' + name + ' fields');
}
function label(value, name, max = 160) {
 if (typeof value !== 'string' || !value.trim() || value !== value.trim() ||
     value.length > max || /[\x00-\x1f\x7f]/.test(value)) throw new Error('Invalid ' + name);
 return value;
}
function utc(value) {
 if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ||
     !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw new Error('Invalid capture timestamp');
 return value;
}

function normalizeReceiveClock(input, events, capturedAt) {
 exactRecord(input,['id','timestampsNs'],'receive clock');
 const id = label(input.id,'receive clock identifier',80);
 const {timestampsNs} = input;
 if (!Array.isArray(timestampsNs) || timestampsNs.length !== events.length) {
  throw new Error('Supply one receive timestamp or explicit null per ordered event');
 }
 const capture = BigInt(Date.parse(capturedAt))*1000000n;
 let present = 0, precedingEvent = 0, regressions = 0, last = null;
 const timestamps = Array.from(timestampsNs,(timestamp,index)=>{
  if (timestamp === null) return null;
  if (!privateReceiveTimestamp(timestamp) || BigInt(timestamp) > capture) {
   throw new Error('Invalid receive timestamp or receipt after capture time');
  }
  const current = BigInt(timestamp);
  present++;
  if (current < BigInt(events[index].eventTimeNs)) precedingEvent++;
  if (last !== null && current < last) regressions++;
  last = current;
  return timestamp;
 });
 return {clock:{id,timestampsNs:timestamps},summary:{clockId:id,recordedEvents:present,
  missingEvents:events.length-present,receivedBeforeEventTime:precedingEvent,sequenceOrderRegressions:regressions,
  synchronization:'unverified'}};
}

function normalizeSourceFrames(input,events) {
 const sequenced=input?.kind==='itch-moldudp64-v1';
 exactRecord(input,['kind','frameCount','ordinals','completeMessageDay',...(sequenced?['transport']:[])],'source frames');
 if(!['itch-file-ordinal-v1','itch-moldudp64-v1'].includes(input.kind)||!Number.isSafeInteger(input.frameCount)||
    input.frameCount<1||input.frameCount>1500000||typeof input.completeMessageDay!=='boolean'||
    !Array.isArray(input.ordinals)||input.ordinals.length!==events.length) {
  throw new Error('Invalid ITCH source frame mapping');
 }
 let prior=0, repeated=false;
 const ordinals=Array.from(input.ordinals,(ordinal,i)=>{
  const same=ordinal===prior;
  if(!Number.isSafeInteger(ordinal)||ordinal<1||ordinal<prior||ordinal>input.frameCount||
     (i===0&&ordinal!==1)||events[i].sequence!==i+1||
     same&&(repeated||events[i-1].action!=='cancel'||events[i].action!=='add'||
      events[i].eventTimeNs!==events[i-1].eventTimeNs||events[i].orderId===events[i-1].orderId)) {
   throw new Error('Invalid ITCH frame ordinal or replacement mapping');
  }
  repeated=same;
  prior=ordinal;
  return ordinal;
 });
 let transport;
 if(sequenced) {
  const data=input.transport;
  const sequence=value=>typeof value==='string'&&/^[1-9][0-9]{0,19}$/.test(value)&&BigInt(value)<=18446744073709551615n;
  exactRecord(data,['session','packetCount','messageCount','firstSequence','lastSequence','endOfSession'],'source transport');
  if(typeof data.session!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,9}$/.test(data.session)||
     !Number.isSafeInteger(data.packetCount)||data.packetCount<1||data.packetCount>800000||
     data.messageCount!==input.frameCount||!sequence(data.firstSequence)||!sequence(data.lastSequence)||
     BigInt(data.lastSequence)-BigInt(data.firstSequence)+1n!==BigInt(input.frameCount)||typeof data.endOfSession!=='boolean') {
   throw new Error('Invalid ITCH MoldUDP64 sequence evidence');
  }
  transport={session:data.session,packetCount:data.packetCount,messageCount:data.messageCount,
   firstSequence:data.firstSequence,lastSequence:data.lastSequence,endOfSession:data.endOfSession};
 }
 return {kind:input.kind,frameCount:input.frameCount,ordinals,completeMessageDay:input.completeMessageDay,
  ...(transport?{transport}:{})};
}

// Operator-supplied rights declarations are not independent evidence of entitlement.
// Reuse the v1 event validator without ever persisting its validation-only source label.
export function normalizePrivateMbo(input) {
 const version = input?.schemaVersion;
 if (![2,3,4].includes(version)) throw new Error('Expected private MBO schema version 2, 3 or 4');
 exactRecord(input, ['schemaVersion','datasetId','source','instrument','session','events',
  ...(version === 3 ? ['receiveClock'] : version===4 ? ['sourceFrames'] : [])], 'private MBO');
 exactRecord(input.source, ['kind','provider','dataset','sourceSha256','capturedAt','rightsReference','permittedUse','redistribution'], 'private source');
 const s = input.source;
 if (s.kind !== 'operator-import' || s.permittedUse !== 'private-offline-research' ||
     s.redistribution !== false || typeof s.sourceSha256 !== 'string' || !hashPattern.test(s.sourceSha256)) {
  throw new Error('Private research rights declaration required; redistribution must be disabled');
 }
 const source = {kind:s.kind, provider:label(s.provider,'provider'), dataset:label(s.dataset,'provider dataset'),
  sourceSha256:s.sourceSha256, capturedAt:utc(s.capturedAt), rightsReference:label(s.rightsReference,'rights reference'),
  permittedUse:s.permittedUse, redistribution:false};
 const validated = createMboDataset({
  schemaVersion:1, datasetId:input.datasetId,
  source:{kind:'synthetic',description:'Validation-only event contract',permittedUse:'offline-research-and-demonstration'},
  instrument:input.instrument, session:input.session, events:input.events
 });
 if (validated.manifest.instrument.venue === 'SYNTH') throw new Error('Synthetic venue is not eligible for private operator-import mode');
 if (Date.parse(source.capturedAt) < Date.parse(validated.manifest.session.endsAt)) throw new Error('Historical capture must not precede session close');
 const {manifest:m, events} = validated;
 const instrument = {id:m.instrument.id,symbol:m.instrument.symbol,venue:m.instrument.venue,currency:m.instrument.currency,tickSize:m.instrument.tickSize};
 const session = {startsAt:m.session.startsAt,endsAt:m.session.endsAt};
 const gaps = [];
 for(let i=1;i<events.length;i++) if(events[i].sequence !== events[i-1].sequence+1) {
  gaps.push({after:events[i-1].sequence,before:events[i].sequence});
 }
 const receive = version === 3 ? normalizeReceiveClock(input.receiveClock,events,source.capturedAt) : null;
 const sourceFrames = version === 4 ? normalizeSourceFrames(input.sourceFrames,events) : null;
 if(sourceFrames&&(source.provider!=='Nasdaq'||source.dataset!=='TotalView-ITCH 5.0'||instrument.venue!=='XNAS')) {
  throw new Error('ITCH source frames require Nasdaq TotalView-ITCH 5.0 and venue XNAS');
 }
 const normalized = {schemaVersion:version,datasetId:m.datasetId,source,instrument,session,events,
  ...(receive ? {receiveClock:receive.clock} : {}),...(sourceFrames?{sourceFrames}:{})};
 const manifest = {schemaVersion:version,datasetId:m.datasetId,source,instrument,session,
  eventCount:m.eventCount,firstSequence:m.firstSequence,lastSequence:m.lastSequence,eventSha256:m.sha256,
  datasetSha256:sha(JSON.stringify(normalized)),sequenceGaps:gaps,entitlementStatus:'operator-declared-unverified',
  ...(receive ? {receiveCoverage:receive.summary} : {}),
  ...(sourceFrames?{sourceFrameCoverage:{kind:sourceFrames.kind,frameCount:sourceFrames.frameCount,
   completeMessageDay:sourceFrames.completeMessageDay,
   transportContinuity:sourceFrames.transport?'operator-declared-contiguous':'unverified',
   ...(sourceFrames.transport?{transport:sourceFrames.transport}:{}),
   atomicSequenceCutoffs:events.filter((event,i)=>sourceFrames.ordinals[i]!==sourceFrames.ordinals[i+1]).map(event=>event.sequence)}}:{})};
 return {manifest,normalized};
}
export async function privateRoot(root) {
 if (typeof root !== 'string' || !isAbsolute(root)) throw new Error('An absolute private dataset directory is required');
 const actual = await realpath(root);
 const checkout = await realpath(repoRoot);
 const rel = relative(checkout,actual);
 if (!rel || (!rel.startsWith('..'+sep) && rel !== '..' && !isAbsolute(rel))) {
  throw new Error('Private datasets must be outside the ResearchOS checkout');
 }
 const info = await stat(actual);
 if (!info.isDirectory()) throw new Error('Private dataset directory required');
 if (process.platform !== 'win32' && (info.mode & 0o077) !== 0) throw new Error('Private dataset directory must not grant group or other permissions');
 return actual;
}
export async function boundedRead(path,limit=maxBytes) {
 const f = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
 try {
  const info = await f.stat();
  if (!info.isFile() || info.size > limit) throw new Error('Expected a regular file within the input size limit');
  const buffer = Buffer.alloc(limit+1);
  let pos=0;
  while(pos<buffer.length) {
   const {bytesRead}=await f.read(buffer,pos,buffer.length-pos,null);
   if(!bytesRead) break;
   pos+=bytesRead;
  }
  if(pos>limit) throw new Error('File exceeds the input size limit');
  return buffer.subarray(0,pos);
 } finally {await f.close();}
}
export async function verifyPrivateMboSource(manifest, sourcePath) {
 const file = await open(resolve(sourcePath),constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
 try {
  const before = await file.stat({bigint:true});
  if (!before.isFile() || before.size <= 0n || before.size > BigInt(Number.MAX_SAFE_INTEGER)) {
   throw new Error('Expected a nonempty regular provider source file');
  }
  const hash = createHash('sha256');
  const chunk = Buffer.alloc(256*1024);
  const limit = Number(before.size);
  let offset = 0;
  while (offset < limit) {
   const {bytesRead} = await file.read(chunk,0,Math.min(chunk.length,limit-offset),offset);
   if (!bytesRead) throw new Error('Provider source changed during verification');
   hash.update(chunk.subarray(0,bytesRead));
   offset += bytesRead;
  }
  const after = await file.stat({bigint:true});
  if (after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs) {
   throw new Error('Provider source changed during verification');
  }
  const sourceSha256 = hash.digest('hex');
  if (sourceSha256 !== manifest.source.sourceSha256) throw new Error('Provider source checksum mismatch');
  return {schemaVersion:1,kind:'operator-source-byte-match',datasetSha256:manifest.datasetSha256,
   sourceSha256,sourceBytes:String(before.size)};
 } finally {await file.close();}
}

function fileName(id) {
 if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('Invalid dataset ID');
 return id+'.json';
}
async function readStored(root,id) {
 const stored = JSON.parse((await boundedRead(join(root,fileName(id)))).toString('utf8'));
 exactRecord(stored,['manifest','normalized'],'stored dataset');
 const checked=normalizePrivateMbo(stored.normalized);
 if (checked.manifest.datasetId!==id || JSON.stringify(stored.manifest)!==JSON.stringify(checked.manifest)) {
  throw new Error('Dataset manifest or checksum mismatch: '+id);
 }
 return checked;
}
export async function importPrivateMbo(root,inputPath,{sourcePath} = {}) {
 const dir=await privateRoot(root);
 const data=normalizePrivateMbo(JSON.parse((await boundedRead(resolve(inputPath))).toString('utf8')));
 const sourceAttestation=sourcePath === undefined ? {} : {sourceAttestation:await verifyPrivateMboSource(data.manifest,sourcePath)};
 const id=data.manifest.datasetId;
 const target=join(dir,fileName(id));
 const tmp=join(dir,'.import-'+randomUUID());
 const serialized=JSON.stringify(data);
 if(Buffer.byteLength(serialized)>maxBytes) throw new Error('Stored dataset exceeds 4 MiB');
 const file=await open(tmp,'wx',0o600);
 try {
  try {await file.writeFile(serialized,'utf8');await file.sync();}
  finally {await file.close();}
  try {await link(tmp,target);}
  catch(err) {
   if(err.code!=='EEXIST') throw err;
   const existing=await readStored(dir,id);
   if(existing.manifest.datasetSha256!==data.manifest.datasetSha256) throw new Error('Dataset ID already exists with different content');
   return {created:false,manifest:existing.manifest,...sourceAttestation};
  }
  return {created:true,manifest:data.manifest,...sourceAttestation};
 } finally {await unlink(tmp);}
}
export async function catalogPrivateMbo(root) {
 const dir=await privateRoot(root);
 const names=(await readdir(dir)).filter(n=>n.endsWith('.json')).sort();
 if(names.length>maxEntries) throw new Error('Catalog exceeds 256 datasets; partition the private store');
 const manifests=[];
 for(const name of names) manifests.push((await readStored(dir,name.slice(0,-5))).manifest);
 return manifests;
}
export async function readPrivateMbo(root,id) {
 return readStored(await privateRoot(root),id);
}
