import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir,open,rename,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {streamNasdaqItchFrames} from './nasdaq-itch.mjs';
import {createNasdaqItchProjection} from './nasdaq-itch-import.mjs';
import {privateRoot} from './private-mbo-store.mjs';
import {defaultMarketCoreBinary,reconstructMbo} from './market-core.mjs';
import {encodeMboEvents,validateMboInstrument} from './mbo-dataset.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const datasetId=/^[a-z0-9][a-z0-9-]{0,63}$/;
const manifestName='manifest.json';

export async function publishPrivateItchPartitions(root,filename,settings,{
 partitionEvents=4096,cli=defaultMarketCoreBinary()
}={}){
 const projection=createNasdaqItchProjection(settings);
 if(!datasetId.test(settings.datasetId)||!Number.isInteger(partitionEvents)||partitionEvents<2||partitionEvents>4096){
  throw new Error('Choose a valid study dataset ID and 2 to 4096 events per partition');
 }
 const instrument=validateMboInstrument({
  id:settings.instrumentId,symbol:settings.symbol,venue:'XNAS',currency:'USD',tickSize:'0.0001'
 });
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(settings.capturedAt)||
    !Number.isFinite(Date.parse(settings.capturedAt))||new Date(settings.capturedAt).toISOString()!==settings.capturedAt||
    !settings.rightsReference.trim()||settings.rightsReference.length>160||/[\x00-\x1f\x7f]/.test(settings.rightsReference)){
  throw new Error('Use an exact UTC capture timestamp and a bounded rights reference');
 }
 const path=resolve(filename);
 const sourcePath=join(await privateRoot(dirname(path)),basename(path));
 const target=join(await privateRoot(root),settings.datasetId);
 const file=await open(sourcePath,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 let created=false;
 try{
  const before=await file.stat({bigint:true});
  if(!before.isFile()||before.size===0n)throw new Error('Expected a nonempty regular ITCH capture file');
  await mkdir(target,{mode:0o700});
  created=true;
  const sourceHash=createHash('sha256');
  let sourceBytes=0n;
  async function* chunks(){
   for await(const chunk of file.createReadStream({autoClose:false})){
    sourceHash.update(chunk);
    sourceBytes+=BigInt(chunk.length);
    yield chunk;
   }
  }
  let events=[],ordinals=[],checkpoint=null,previousSha256=null;
  const partitions=[];
  async function publish(){
   if(partitions.length>=8192)throw new Error('ITCH study exceeds the partition count limit');
   const [next]=await reconstructMbo(cli,encodeMboEvents(events),[events.at(-1)],checkpoint);
   if(next.status!=='ready')throw new Error('MarketCore did not produce a ready checkpoint');
   const index=partitions.length+1;
   const name='part-'+index+'.json';
   const record={schemaVersion:1,index,previousSha256,events,ordinals,checkpoint:next};
   const bytes=JSON.stringify(record);
   const sha256=digest(bytes);
   await writeFile(join(target,name),bytes,{flag:'wx',mode:0o600});
   partitions.push({name,sha256,firstSequence:events[0].sequence,lastSequence:next.sequence,
    firstFrame:ordinals[0],lastFrame:ordinals.at(-1)});
   checkpoint=next;
   previousSha256=sha256;
   events=[];
   ordinals=[];
  }

  for await(const frame of streamNasdaqItchFrames(chunks())){
   const projected=projection.consume(frame);
   if(events.length+projected.length>partitionEvents)await publish();
   for(const event of projected){
    events.push(event);
    ordinals.push(frame.ordinal);
   }
  }
  const coverage=projection.finish();
  if(Date.parse(settings.capturedAt)<Date.parse(coverage.session.endsAt)){
   throw new Error('Historical ITCH capture requires a capture timestamp after session close and a rights reference');
  }
  if(events.length)await publish();
  const after=await file.stat({bigint:true});
  if(sourceBytes!==before.size||after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs){
   throw new Error('ITCH capture changed during ingestion');
  }
  const manifest={schemaVersion:1,kind:'private-itch-partitions',datasetId:settings.datasetId,
   instrument,
   source:{format:'itch-file-ordinal-v1',sha256:sourceHash.digest('hex'),bytes:String(sourceBytes),
    capturedAt:settings.capturedAt,rightsReference:settings.rightsReference,transportContinuity:'unverified'},
   coverage,partitions};
  const report={...manifest,manifestSha256:digest(JSON.stringify(manifest))};
  await writeFile(join(target,manifestName+'.tmp'),JSON.stringify(report),{flag:'wx',mode:0o600});
  await rename(join(target,manifestName+'.tmp'),join(target,manifestName));
  return report;
 }catch(error){
  if(created)await rm(target,{recursive:true,force:true});
  throw error;
 }finally{await file.close();}
}
