import {loadPulse} from "@/services/pulse";
import {workstationLink} from "@/services/market-lab";
import MarketPulse from "@/components/market-pulse";

export default async function Home(){
 const data=await loadPulse();
 return <MarketPulse data={data} radar={workstationLink("/event-portal.html#global-feed")} evidence={workstationLink("/dynamic-exposure.html")} atlas={workstationLink("/#research/analogues")}/>;
}
