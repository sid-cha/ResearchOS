import {workstationLink} from "@/services/market-lab";
const allowed=new Set(["rule","disable-rule","briefing","study","precursor-replay","analogues","entitlements","gdelt-probe","crisis-studies"]);
export async function POST(request:Request){
 const json=(body:unknown,status:number)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 const origin=workstationLink("/");
 if(!origin||process.env.VERCEL||process.env.TRADESCOPE_PULSE_LOCAL_ENABLED!=="1"||!["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname))return json({error:"Local pulse actions unavailable"},403);
 try{
  const host=request.headers.get("host"),site=request.headers.get("origin");
  if(!host||!site||!["127.0.0.1","localhost","[::1]"].includes(new URL("http://"+host).hostname)||site!=="http://"+host||request.headers.get("sec-fetch-site")==="cross-site"||request.headers.get("x-pulse-action")!=="1")return json({error:"Same-origin workstation action required"},403);
  if(request.headers.get("content-type")?.split(";")[0]!=="application/json")return json({error:"JSON required"},415);
  const reader=request.body?.getReader();if(!reader)return json({error:"Body required"},400);
  const chunks:Uint8Array[]=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>4096){await reader.cancel();return json({error:"Request too large"},413);}chunks.push(value);}}finally{reader.releaseLock();}
  const {action,args}=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(!allowed.has(action)||!args||Array.isArray(args)||typeof args!=="object")return json({error:"Unsupported action"},400);
  if(["study","entitlements","crisis-studies"].includes(action)&&process.env.TRADESCOPE_PULSE_MARKET_READS_ENABLED!=="1")return json({error:"Licensed market reads disabled"},403);
  const r=await fetch(new URL("/api/v1/local/pulse/"+action,origin),{method:"POST",headers:{"Content-Type":"application/json","x-tradescope-local-workflow":"1"},body:JSON.stringify(args),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(90000)});
  return json(await r.json(),r.status);
 }catch{return json({error:"Pulse operation unavailable"},503);}
}
