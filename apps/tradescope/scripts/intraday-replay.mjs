import {readFile,stat,writeFile} from 'node:fs/promises';
import {createIntradaySnapshot,replayIntradaySnapshot} from '../lib/intraday-replay.mjs';

try{
 const [command,input,third,fourth,...extra]=process.argv.slice(2);
 if(!input||extra.length||!['snapshot','replay'].includes(command)||
    (command==='snapshot'&&(!third||fourth!==undefined))||
    (command==='replay'&&fourth!==undefined&&!/^\d+(\.\d+)?$/.test(fourth))){
  throw new Error('Usage: intraday-replay.mjs snapshot INPUT OUTPUT | replay SNAPSHOT [AS_OF_UTC] [ONE_WAY_COST_BPS]');
 }
 if((await stat(input)).size>32*1024*1024)throw new Error('Input exceeds 32 MiB');
 const data=JSON.parse(await readFile(input,'utf8'));
 if(command==='snapshot'){
  const snapshot=createIntradaySnapshot(data);
  await writeFile(third,JSON.stringify(snapshot)+'\n',{flag:'wx'});
  console.log(snapshot.sha256);
 }else{
  const report=replayIntradaySnapshot(data,{asOf:third,oneWayCostBps:fourth===undefined?undefined:Number(fourth)});
  console.log(JSON.stringify(report,null,2));
 }
}catch(error){
 console.error(error.message);
 process.exitCode=1;
}
