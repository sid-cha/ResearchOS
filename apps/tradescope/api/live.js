import {snapshotPath,snapshotPayload} from '../lib/alpaca-snapshots.mjs';
import {sourceJson} from '../lib/research-provider.mjs';

const snapshotUrl=new URL(snapshotPath,'https://data.alpaca.markets');
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const error=(status,message,extra={})=>Response.json({error:message},{status,headers:{...headers,...extra}});

export default {
 async fetch(request){
  if(request.method!=='GET')return error(405,'IEX snapshots are read only',{Allow:'GET'});
  if(new URL(request.url).search)return error(400,'Unsupported IEX snapshot query');
  // Scope personal-use credentials to a Preview with Vercel Authentication enabled.
  if(process.env.VERCEL_ENV!=='preview')return error(503,'IEX snapshots are available on the protected Vercel Preview');
  const key=process.env.APCA_API_KEY_ID,secret=process.env.APCA_API_SECRET_KEY;
  if(!key||!secret)return error(503,'Add APCA_API_KEY_ID and APCA_API_SECRET_KEY to Vercel Preview settings and redeploy');
  try{
   const payload=await sourceJson(fetch,snapshotUrl,{label:'Alpaca IEX',max:160000,headers:{
    Accept:'application/json','APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':secret
   }});
   if(!payload||typeof payload!=='object'||Array.isArray(payload))return error(502,'Invalid Alpaca IEX snapshot response');
   return Response.json(snapshotPayload(payload),{headers});
  }catch(cause){
   if(cause.status===503)return error(503,'Alpaca rejected the credentials or IEX entitlement');
   if(cause.status===429)return error(429,'Alpaca rate limited the snapshot request');
   if(cause.status===504)return error(504,'Alpaca IEX timed out');
   return error(502,'Alpaca IEX snapshot unavailable');
  }
 }
};
