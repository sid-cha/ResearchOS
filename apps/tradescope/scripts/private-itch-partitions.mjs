import {basename,dirname,join,resolve} from 'node:path';
import {reviewPrivateItchPartitionStudy,runPrivateItchPartitionStudy} from '../lib/private-itch-partition-study.mjs';
import {boundedRead,privateRoot} from '../lib/private-mbo-store.mjs';
import {archivePrivateItchPartitions,attestPrivateItchPartitionIdentity,auditPrivateItchPartitions,benchmarkPrivateItchPartitions,publishPrivateItchPartitions,reconcilePrivateItchPartitions,replayPrivateItchPartition,replayPrivateItchSourceCutoff,runPrivateItchExecutionSensitivity,samplePrivateItchLiquidity,verifyPrivateItchPartitionSource} from '../lib/private-itch-partitions.mjs';

const ingestFormats={
 ingest:{format:'payload',compression:'none'},
 'ingest-gzip':{format:'payload',compression:'gzip'},
 'ingest-moldudp64':{format:'moldudp64',compression:'none'},
 'ingest-moldudp64-gzip':{format:'moldudp64',compression:'gzip'}
};

async function readLocal(filename){
 const path=resolve(filename);
 return boundedRead(join(await privateRoot(dirname(path)),basename(path)),4*1024*1024);
}

try{
 const [command,root,...args]=process.argv.slice(2);
 let report;
 if(Object.hasOwn(ingestFormats,command)&&root&&[2,3].includes(args.length)&&
    (args[2]===undefined||/^[1-9][0-9]{0,3}$/.test(args[2]))){
  const [capture,metadata,limit]=args;
  const settings=JSON.parse(await readLocal(metadata));
  report=await publishPrivateItchPartitions(root,capture,settings,{...ingestFormats[command],partitionEvents:limit===undefined?4096:Number(limit)});
 }else if(command==='benchmark'&&root&&args.length===1){
  report=await benchmarkPrivateItchPartitions(root,args[0]);
 }else if(command==='audit'&&root&&args.length===1){
  report=await auditPrivateItchPartitions(root,args[0]);
 }else if(command==='replay'&&root&&args.length===2&&/^[1-9][0-9]*$/.test(args[1])){
  report=await replayPrivateItchPartition(root,args[0],Number(args[1]));
 }else if(command==='review-study'&&root&&args.length===2){
  report=await reviewPrivateItchPartitionStudy(root,args[0],args[1]);
  if(report.status!=='controls-passed')process.exitCode=1;
 }else if(command==='study'&&root&&args.length===1){
  report=await runPrivateItchPartitionStudy(root,args[0]);
  if(report.status!=='supplied-evidence-matched')process.exitCode=1;
 }else if(command==='identity'&&root&&args.length===2){
  report=await attestPrivateItchPartitionIdentity(root,args[0],JSON.parse(await readLocal(args[1])));
 }else if(command==='observe'&&root&&args.length===2){
  report=await samplePrivateItchLiquidity(root,args[0],JSON.parse(await readLocal(args[1])));
 }else if(command==='sensitivity'&&root&&args.length===2){
  report=await runPrivateItchExecutionSensitivity(root,args[0],JSON.parse(await readLocal(args[1])));
 }else if(command==='archive'&&root&&args.length===1){
  report=await archivePrivateItchPartitions(root,args[0]);
 }else if(command==='archive-query'&&root&&args.length===2){
  report=await archivePrivateItchPartitions(root,args[0],{sourceCutoff:args[1]});
 }else if(command==='verify-source'&&root&&args.length===2){
  report=await verifyPrivateItchPartitionSource(root,args[0],args[1]);
  if(!report.matched)process.exitCode=1;
 }else if(command==='reconcile'&&root&&args.length===2){
  report=await reconcilePrivateItchPartitions(root,args[0],await readLocal(args[1]));
  if(!report.matched)process.exitCode=1;
 }else if(command==='source-cutoff'&&root&&args.length===2){
  report=await replayPrivateItchSourceCutoff(root,args[0],args[1]);
 }else{
  throw new Error('Usage: private-itch-partitions.mjs (ingest|ingest-gzip|ingest-moldudp64|ingest-moldudp64-gzip) STORE CAPTURE METADATA [PARTITION_EVENTS] | audit STORE ID | benchmark STORE ID | replay STORE ID SEQUENCE | source-cutoff STORE ID SOURCE_SEQUENCE | reconcile STORE ID REFERENCE_JSON | verify-source STORE ID CAPTURE | archive STORE ID | archive-query STORE ID SOURCE_SEQUENCE | sensitivity STORE ID CONFIG_JSON | study STORE PLAN_JSON | review-study STORE PLAN_JSON EVIDENCE_JSON | observe STORE ID CONFIG_JSON | identity STORE ID REGISTRY_JSON');
 }
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
}catch(error){
 process.stderr.write('Private ITCH partition operation failed: '+(error.code??error.message)+'\n');
 process.exitCode=1;
}
