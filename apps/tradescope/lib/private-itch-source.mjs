import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {link,open,unlink} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {maxItchCaptureBytes,readNasdaqItchFrames} from './nasdaq-itch.mjs';
import {privateRoot} from './private-mbo-store.mjs';

const readSize=64*1024;

async function privateFile(filename) {
 const path=resolve(filename);
 return join(await privateRoot(dirname(path)),basename(path));
}

export async function readPrivateItchCapture(filename,{throughFrames=null}={}) {
 if(throughFrames!==null&&(!Number.isSafeInteger(throughFrames)||throughFrames<1||throughFrames>1500000)) {
  throw new Error('Choose a prefix of 1 to 1,500,000 ITCH frames');
 }
 const path=await privateFile(filename);
 const source=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try {
  const version=await source.stat({bigint:true});
  if(!version.isFile()||version.size<=0n)throw new Error('Expected a nonempty regular ITCH capture');
  if(throughFrames===null&&version.size>BigInt(maxItchCaptureBytes)) {
   throw new Error('ITCH capture exceeds 16 MiB. Extract a bounded frame prefix first.');
  }
  const limit=Number(version.size>BigInt(maxItchCaptureBytes+1)?BigInt(maxItchCaptureBytes+1):version.size);
  const bytes=Buffer.allocUnsafe(limit);
  let count=0,available=0,offset=0;
  while(available<limit&&(throughFrames===null||count<throughFrames)) {
   const {bytesRead}=await source.read(bytes,available,Math.min(readSize,limit-available),available);
   if(!bytesRead)break;
   available+=bytesRead;
   if(throughFrames===null)continue;
   while(offset+2<=available&&count<throughFrames) {
    const length=bytes.readUInt16BE(offset);
    if(length<11||length>50)throw new Error('Invalid ITCH frame length in capture prefix');
    const end=offset+2+length;
    if(end>available)break;
    offset=end;
    count++;
   }
  }
  const after=await source.stat({bigint:true});
  if(after.size!==version.size||after.mtimeNs!==version.mtimeNs||after.ctimeNs!==version.ctimeNs) {
   throw new Error('ITCH source changed during the read');
  }
  if(throughFrames===null) {
   if(available!==limit)throw new Error('ITCH source read ended early');
   return bytes.subarray(0,available);
  }
  if(count!==throughFrames||offset>maxItchCaptureBytes)throw new Error('Requested ITCH prefix is absent or exceeds 16 MiB');
  const prefix=bytes.subarray(0,offset);
  for(const frame of readNasdaqItchFrames(prefix)) {
   if(frame.ordinal===1&&(frame.type!=='S'||frame.systemEvent!=='O'))throw new Error('ITCH prefix must begin at start of messages');
  }
  return prefix;
 } finally {await source.close();}
}

export async function publishPrivateItchPrefix(source,output,throughFrames) {
 const target=await privateFile(output);
 const bytes=await readPrivateItchCapture(source,{throughFrames});
 const temporary=join(dirname(target),'.itch-prefix-'+randomUUID());
 const file=await open(temporary,'wx',0o600);
 try {
  try {await file.writeFile(bytes);await file.sync();}
  finally {await file.close();}
  await link(temporary,target);
 } finally {await unlink(temporary);}
 return {schemaVersion:1,kind:'private-itch-payload-prefix',frames:throughFrames,bytes:bytes.length};
}
