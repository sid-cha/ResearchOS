import {workstationLink} from "./market-lab";
import {normalizePulse} from "./pulse-model";
import {normalizeIntelligence,sectorProxies,marketProxies,companyProxies} from "./intelligence-model";
export function parsePlaybackCutoff(value:string|null,clock=Date.now()){
 if(!value||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?Z?$/.test(value))return null;
 const raw=value.endsWith("Z")?value:value+"Z",n=Date.parse(raw);
 if(!Number.isFinite(n)||n>clock)return null;
 const canonical=new Date(n).toISOString();
 return raw.slice(0,16)===canonical.slice(0,16)?canonical:null;
}
// Workstation-only, no private local data in hosted Vercel deployments.
export async function loadPulse(benchmark=false,asOf:string|null=null){
 const origin=workstationLink("/");
 if(asOf==="invalid"||!origin||process.env.VERCEL||process.env.TRADESCOPE_PULSE_LOCAL_ENABLED!=="1"||!["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname))return {pulse:normalizePulse(null,null),intelligence:normalizeIntelligence(),marketReads:false,phase2:null};
 const get=async(path:string,timeout=4000)=>{try{const r=await fetch(new URL(path,origin),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(timeout)});return r.ok?await r.json():null;}catch{return null;}};
 const marketReads=!asOf&&process.env.TRADESCOPE_PULSE_MARKET_READS_ENABLED==="1";
 const series=(symbols:readonly (readonly [string,string])[])=>"/api/market-hub/series?"+new URLSearchParams({symbols:symbols.map(x=>x[0]).join(","),range:"1M"});
 const cutoff=asOf?"?"+new URLSearchParams({asOf}):"";
 const [radar,evaluation,graph,precursors,atlas,validation,signals,sector,market,company,bench,phase2]=await Promise.all([
 get("/api/v1/local/intelligence/radar"+cutoff),asOf?null:get("/api/v1/market/evaluations"),get("/api/v1/local/intelligence/exposure"+cutoff),get("/api/precursors/analysis"+cutoff),asOf?null:get("/api/v1/intelligence/crisis-catalog"),asOf?null:get("/api/v1/local/intelligence/validation"),asOf?null:get("/api/v1/market/alerts"),
 marketReads?get(series(sectorProxies)):null,marketReads?get(series(marketProxies)):null,marketReads?get(series(companyProxies)):null,marketReads&&benchmark?get("/api/v1/research/predictive?symbol=SPY&interval=1Min",15000):null,asOf?null:get("/api/v1/local/pulse/status")]);
 return {pulse:normalizePulse(radar,evaluation),intelligence:normalizeIntelligence({graph,precursors,atlas,validation,signals,sector,market,company,benchmark:bench}),marketReads,phase2};
}
