import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {auditPrivateItchPartitions,publishPrivateItchPartitions,replayPrivateItchPartition} from '../lib/private-itch-partitions.mjs';

try{
 const [command,root,...args]=process.argv.slice(2);
 let report;
 if(command==='ingest'&&root&&[2,3].includes(args.length)&&
    (args[2]===undefined||/^[1-9][0-9]{0,3}$/.test(args[2]))){
  const [capture,metadata,limit]=args;
  const path=resolve(metadata);
  const bytes=await boundedRead(join(await privateRoot(dirname(path)),basename(path)),64*1024);
  const settings=JSON.parse(bytes.toString('utf8'));
  report=await publishPrivateItchPartitions(root,capture,settings,{partitionEvents:limit===undefined?4096:Number(limit)});
 }else if(command==='audit'&&root&&args.length===1){
  report=await auditPrivateItchPartitions(root,args[0]);
 }else if(command==='replay'&&root&&args.length===2&&/^[1-9][0-9]*$/.test(args[1])){
  report=await replayPrivateItchPartition(root,args[0],Number(args[1]));
 }else{
  throw new Error('Usage: private-itch-partitions.mjs ingest STORE CAPTURE METADATA [PARTITION_EVENTS] | audit STORE ID | replay STORE ID SEQUENCE');
 }
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
}catch(error){
 process.stderr.write('Private ITCH partition operation failed: '+(error.code??error.message)+'\n');
 process.exitCode=1;
}
