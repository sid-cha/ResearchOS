import {loadPulse,parsePlaybackCutoff} from "@/services/pulse";
import {workstationLink} from "@/services/market-lab";
import MarketPulse from "@/components/market-pulse";

export default async function Home({searchParams}:{searchParams:Promise<{benchmark?:string;asOf?:string}>}){
 const params=await searchParams;
 const requested=typeof params.asOf==="string"?params.asOf:null;
 const asOf=parsePlaybackCutoff(requested);
 const benchmark=!asOf&&params.benchmark==="1";
 const {pulse,intelligence,marketReads,phase2}=await loadPulse(benchmark,requested&&!asOf?"invalid":asOf);
 return <MarketPulse asOf={asOf} invalidCutoff={!!requested&&!asOf} phase2={phase2} data={pulse} intelligence={intelligence} marketReads={marketReads} benchmark={benchmark} radar={workstationLink("/event-portal.html#global-feed")} evidence={workstationLink("/dynamic-exposure.html")} atlas={workstationLink("/#research/analogues")} crisis={workstationLink("/#research/crisis")} desk={workstationLink("/agent-desk.html")}/>;
}
