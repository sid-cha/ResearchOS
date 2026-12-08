import {basename,dirname,join,resolve} from 'node:path';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {auditPrivateItchPartitions,publishPrivateItchPartitions,replayPrivateItchPartition,replayPrivateItchSourceCutoff} from '../lib/private-itch-partitions.mjs';

try{
 const [command,root,...args]=process.argv.slice(2);
 let report;
 if(['ingest','ingest-moldudp64'].includes(command)&&root&&[2,3].includes(args.length)&&
    (args[2]===undefined||/^[1-9][0-9]{0,3}$/.test(args[2]))){
  const [capture,metadata,limit]=args;
  const path=resolve(metadata);
  const bytes=await boundedRead(join(await privateRoot(dirname(path)),basename(path)),64*1024);
  const settings=JSON.parse(bytes.toString('utf8'));
  report=await publishPrivateItchPartitions(root,capture,settings,{format:command==='ingest'?'payload':'moldudp64',partitionEvents:limit===undefined?4096:Number(limit)});
 }else if(command==='audit'&&root&&args.length===1){
  report=await auditPrivateItchPartitions(root,args[0]);
 }else if(command==='replay'&&root&&args.length===2&&/^[1-9][0-9]*$/.test(args[1])){
  report=await replayPrivateItchPartition(root,args[0],Number(args[1]));
 }else if(command==='source-cutoff'&&root&&args.length===2){
  report=await replayPrivateItchSourceCutoff(root,args[0],args[1]);
 }else{
  throw new Error('Usage: private-itch-partitions.mjs (ingest|ingest-moldudp64) STORE CAPTURE METADATA [PARTITION_EVENTS] | audit STORE ID | replay STORE ID SEQUENCE | source-cutoff STORE ID SOURCE_SEQUENCE');
 }
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
}catch(error){
 process.stderr.write('Private ITCH partition operation failed: '+(error.code??error.message)+'\n');
 process.exitCode=1;
}
