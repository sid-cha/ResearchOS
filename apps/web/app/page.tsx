import {loadPulse} from "@/services/pulse";
import {workstationLink} from "@/services/market-lab";
import MarketPulse from "@/components/market-pulse";

export default async function Home({searchParams}:{searchParams:Promise<{benchmark?:string}>}){
 const benchmark=(await searchParams).benchmark==="1";
 const {pulse,intelligence,marketReads}=await loadPulse(benchmark);
 return <MarketPulse data={pulse} intelligence={intelligence} marketReads={marketReads} benchmark={benchmark} radar={workstationLink("/event-portal.html#global-feed")} evidence={workstationLink("/dynamic-exposure.html")} atlas={workstationLink("/#research/analogues")} crisis={workstationLink("/#research/crisis")} desk={workstationLink("/agent-desk.html")}/>;
}
