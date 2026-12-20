import {workstationLink} from "./market-lab";
import {normalizePulse} from "./pulse-model";
import {normalizeIntelligence,sectorProxies,marketProxies} from "./intelligence-model";
// Workstation-only, no private local data in hosted Vercel deployments.
export async function loadPulse(benchmark=false){
 const origin=workstationLink("/");
 if(!origin||process.env.VERCEL||process.env.TRADESCOPE_PULSE_LOCAL_ENABLED!=="1"||!["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname))return {pulse:normalizePulse(null,null),intelligence:normalizeIntelligence(),marketReads:false};
 const get=async(path:string,timeout=4000)=>{try{const r=await fetch(new URL(path,origin),{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(timeout)});return r.ok?await r.json():null;}catch{return null;}};
 const marketReads=process.env.TRADESCOPE_PULSE_MARKET_READS_ENABLED==="1";
 const series=(symbols:readonly (readonly [string,string])[])=>"/api/market-hub/series?"+new URLSearchParams({symbols:symbols.map(x=>x[0]).join(","),range:"1M"});
 const [radar,evaluation,graph,precursors,atlas,validation,signals,sector,market,bench]=await Promise.all([
 get("/api/v1/local/intelligence/radar"),get("/api/v1/market/evaluations"),get("/api/v1/local/intelligence/exposure"),get("/api/precursors/analysis"),get("/api/v1/intelligence/crisis-catalog"),get("/api/v1/local/intelligence/validation"),get("/api/v1/market/alerts"),
 marketReads?get(series(sectorProxies)):null,marketReads?get(series(marketProxies)):null,marketReads&&benchmark?get("/api/v1/research/predictive?symbol=SPY&interval=1Min",15000):null]);
 return {pulse:normalizePulse(radar,evaluation),intelligence:normalizeIntelligence({graph,precursors,atlas,validation,signals,sector,market,benchmark:bench}),marketReads};
}
