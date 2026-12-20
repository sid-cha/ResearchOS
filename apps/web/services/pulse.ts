import {workstationLink} from "./market-lab";
import {normalizePulse} from "./pulse-model";
// Workstation-only: never proxy privately captured events or feeds into a public hosted page.
// Operator must explicitly enable this for local deployments; hosted private-only API rejects these routes.
export async function loadPulse(){
 const origin=workstationLink("/");
 if(!origin||process.env.VERCEL||process.env.TRADESCOPE_PULSE_LOCAL_ENABLED!=="1"||!["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname))return normalizePulse(null,null);
 const get=async(path:string)=>{try{const r=await fetch(new URL(path,origin),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4000)});return r.ok?await r.json():null;}catch{return null;}};
 const [radar,evaluation]=await Promise.all([get("/api/v1/local/intelligence/radar"),get("/api/v1/market/evaluations")]);
 return normalizePulse(radar,evaluation);
}
