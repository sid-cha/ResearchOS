import {workstationLink} from "@/services/market-lab";
import {resolveStock,runStockResearch,validStockQuery} from "@/services/stock-research";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
let active=0;
export async function POST(req:Request){
 try{
  const host=req.headers.get("host"),origin=req.headers.get("origin");
  if(!host||!origin||new URL(origin).host!==host||req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("x-stock-research")!=="1")return json({error:"Same-origin research request required"},403);
  if(req.headers.get("content-type")?.split(";")[0]!=="application/json")return json({error:"JSON required"},415);
  const reader=req.body?.getReader();if(!reader)return json({error:"Missing input"},400);
  const chunks:Uint8Array[]=[];let bytes=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1024){await reader.cancel();return json({error:"Input too large"},413);}chunks.push(value);}}finally{reader.releaseLock();}
  const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(!body||Object.keys(body).length!==1||!validStockQuery(body.query))return json({error:"Enter one ticker or company name"},400);
  if(active>=2)return json({error:"Research is busy; try again shortly."},429);
  const local=workstationLink("/");
  const enabled=!!local&&!process.env.VERCEL&&process.env.TRADESCOPE_PULSE_LOCAL_ENABLED==="1"&&["127.0.0.1","localhost","[::1]"].includes(new URL(local).hostname)&&["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname)&&origin==="http://"+host;
  const get=async(path:string)=>{if(!enabled||!local)return null;try{
    const response=await fetch(new URL(path,local),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
    if(!response.ok)return null;const r=response.body?.getReader();if(!r)return null;let n=0;const c:Uint8Array[]=[];
    try{for(;;){const {done,value}=await r.read();if(done)break;n+=value.byteLength;if(n>4_000_000){await r.cancel();return null;}c.push(value);}}finally{r.releaseLock();}
    return JSON.parse(Buffer.concat(c).toString("utf8"));
  }catch{return null;}};
  active++;
  try{
    const result=await resolveStock(body.query,get);
    const report=result.exact?.registered?await runStockResearch(result.exact,get,enabled&&process.env.TRADESCOPE_PULSE_MARKET_READS_ENABLED==="1"):null;
    return json({...result,report,workstationEnabled:enabled});
  }finally{active--;}
 }catch{return json({error:"Stock research unavailable"},503);}
}
