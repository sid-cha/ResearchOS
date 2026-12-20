import {createFreeDataGateway,archiveFreeHistory} from '../lib/free-data.mjs';
const gateway=createFreeDataGateway();
try{
 const [mode,...args]=process.argv.slice(2);let result;
 if(mode==='catalog'&&!args.length)result=gateway.catalog();
 else if(mode==='probe'&&args.length===1)result=await gateway.probe(args[0]);
 else if(mode==='capture'&&args.length===4){
  const [primary,symbol,start,end]=args;
  const history=await gateway.history({symbol,start,end},{primary});
  if(!history.bars)throw new Error('No verified response; no capture written.');
  result=await archiveFreeHistory(process.env.FREE_DATA_WAREHOUSE_ROOT,history);
 }else throw new Error('Usage: free-data.mjs catalog | probe PROVIDER | capture PROVIDER SYMBOL START END');
 console.log(JSON.stringify(result,null,2));if(result.status&&result.status!=='RESPONSE_VALIDATED')process.exitCode=1;
}catch{console.error('Free data operation failed; check inputs, private directory, provider rights and configuration.');process.exitCode=1;}
