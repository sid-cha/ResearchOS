// OneSignal explicit single-alias targeting; no recipient or source data from client.
// https://documentation.onesignal.com/reference/create-message
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createPulseDelivery({env=process.env,fetchImpl=fetch}={}){
 let aliases=null;
 try {const x=JSON.parse(env.PULSE_DELIVERY_ALIASES_JSON??'null');if(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length<=1000&&Object.entries(x).every(([k,v])=>/^[a-z0-9][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9-]{0,63}$/.test(k)&&typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v))&&new Set(Object.values(x)).size===Object.keys(x).length)aliases=x;}catch{}
 const enabled=env.PULSE_EXTERNAL_DELIVERY_ENABLED==='1'&&env.PULSE_EXTERNAL_DELIVERY_CONSENT_CONFIRMED==='1'&&typeof env.ONESIGNAL_API_KEY==='string'&&env.ONESIGNAL_API_KEY.length>=16&&uuid.test(env.ONESIGNAL_APP_ID??'')&&!!aliases;
 async function send(job){
  if(!enabled)return {accepted:false,retry:false,code:'PROVIDER_NOT_CONFIGURED'};
  const alias=Object.hasOwn(aliases,job.workspace+'/'+job.owner_id)?aliases[job.workspace+'/'+job.owner_id]:null;
  if(!alias||!uuid.test(job.id)||!['email','push'].includes(job.channel))return {accepted:false,retry:false,code:'NO_VERIFIED_TARGET'};
  // Generic private-account message: no event details, source excerpts, user IDs or financial data.
  const body={app_id:env.ONESIGNAL_APP_ID,include_aliases:{external_id:[alias]},target_channel:job.channel,idempotency_key:job.id,
    ...(job.channel==='email'?{email_subject:'TradeScope notification',email_body:'<p>A new observation matches your alert rule. Sign in to TradeScope to review it.</p>'}:{headings:{en:'TradeScope notification'},contents:{en:'A new observation matches your alert rule. Sign in to review.'}})};
  try{
   const r=await fetchImpl('https://api.onesignal.com/notifications',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Key '+env.ONESIGNAL_API_KEY,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
   if(!r.ok){await r.body?.cancel?.();return {accepted:false,retry:r.status===429||r.status>=500,code:r.status===429?'RATE_LIMITED':r.status>=500?'UPSTREAM_UNAVAILABLE':'PROVIDER_REJECTED'};}
   const reader=r.body?.getReader();if(!reader)return {accepted:false,retry:true,code:'RESPONSE_UNAVAILABLE'};let size=0;const chunks=[];
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();return {accepted:false,retry:true,code:'RESPONSE_INVALID'};}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
   const p=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!uuid.test(p.id??'')||p.errors)return {accepted:false,retry:false,code:'NO_CONFIRMED_PROVIDER_ACCEPTANCE'};
   return {accepted:true,providerId:p.id};
  }catch{return {accepted:false,retry:true,code:'NETWORK_UNAVAILABLE'};}
 }
 return {enabled,send};
}
