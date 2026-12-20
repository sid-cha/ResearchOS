import {checkAlpacaEntitlements} from '../lib/alpaca-entitlement.mjs';
const result=await checkAlpacaEntitlements();
console.log(JSON.stringify(result,null,2));
if(!result.probes.some(x=>x.feed==='iex'&&x.status==='OBSERVATION_RECEIVED'))process.exitCode=1;
