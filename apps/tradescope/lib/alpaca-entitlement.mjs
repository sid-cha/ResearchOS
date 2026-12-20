// Fixed read-only endpoints. A successful REST observation is not evidence of
// streaming authorization, redistribution rights or current-session freshness.
export async function checkAlpacaEntitlements({env=process.env,fetchImpl=fetch,now=()=>Date.now()}={}){
 const key=env.APCA_API_KEY_ID,secret=env.APCA_API_SECRET_KEY;
 const probes=[];
 for(const feed of ['iex','sip'])for(const kind of ['trades','quotes','bars']){
  const row={feed,kind,http:null,status:'NOT_CONFIGURED',observationAt:null,ageSeconds:null};
  if(key&&secret&&!/^(replace_with|your_|example|changeme)/i.test(key)&&!/^(replace_with|your_|example|changeme)/i.test(secret)){
   try{
    const url=new URL('https://data.alpaca.markets/v2/stocks/'+kind+'/latest');
    url.search=new URLSearchParams({symbols:'SPY',feed}).toString();
    const response=await fetchImpl(url,{headers:{'APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':secret,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
    row.http=response.status;
    if(!response.ok){await response.body?.cancel?.();row.status=response.status===401?'AUTHORIZATION_REJECTED':response.status===403?'ACCESS_FORBIDDEN':response.status===429?'RATE_LIMITED':'UPSTREAM_ERROR';}
    else{
     if(Number(response.headers.get('content-length')||0)>32000){await response.body?.cancel?.();throw Error();}
     const reader=response.body?.getReader();if(!reader)throw Error();const chunks=[];let size=0;
     try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32000){await reader.cancel();throw Error();}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
     const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));
     const stamp=Date.parse(payload?.[kind]?.SPY?.t);
     if(Number.isFinite(stamp)&&stamp<=now()+10000){row.observationAt=new Date(stamp).toISOString();row.ageSeconds=Math.max(0,Math.floor((now()-stamp)/1000));row.status='OBSERVATION_RECEIVED';}
     else row.status='EMPTY_OR_INVALID';
    }
   }catch{row.status='UNAVAILABLE';}
  }
  probes.push(row);
 }
 return {probes,streamingVerified:false,redistributionVerified:false};
}
