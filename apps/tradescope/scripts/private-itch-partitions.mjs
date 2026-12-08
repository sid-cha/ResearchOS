import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {publishPrivateItchPartitions} from '../lib/private-itch-partitions.mjs';

try{
 const [command,root,capture,metadata,limit,...extra]=process.argv.slice(2);
 if(command!=='ingest'||!root||!capture||!metadata||extra.length||
    (limit!==undefined&&!/^[1-9][0-9]{0,3}$/.test(limit))){
  throw new Error('Usage: private-itch-partitions.mjs ingest STORE CAPTURE METADATA [PARTITION_EVENTS]');
 }
 const path=resolve(metadata);
 const bytes=await boundedRead(join(await privateRoot(dirname(path)),basename(path)),64*1024);
 const settings=JSON.parse(bytes.toString('utf8'));
 const report=await publishPrivateItchPartitions(root,capture,settings,{partitionEvents:limit===undefined?4096:Number(limit)});
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
}catch(error){
 process.stderr.write('Private ITCH partition operation failed: '+(error.code??error.message)+'\n');
 process.exitCode=1;
}
