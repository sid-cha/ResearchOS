"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {eventHypothesis,type PulseData} from "@/services/pulse-model";
import StockResearch from "@/components/stock-research";
import PulsePhase2 from "@/components/pulse-phase2";
import PulseIntelligence from "@/components/pulse-intelligence";
import type {IntelligenceData} from "@/services/intelligence-model";

function when(value:string){return new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"}).format(new Date(value))+" ET";}
export default function MarketPulse({data,intelligence,marketReads,benchmark,radar,evidence,atlas,crisis,desk,asOf,invalidCutoff,phase2}:{asOf:string|null;invalidCutoff:boolean;phase2:unknown;data:PulseData;intelligence:IntelligenceData;marketReads:boolean;benchmark:boolean;radar:string|null;evidence:string|null;atlas:string|null;crisis:string|null;desk:string|null}){
 const router=useRouter();
 useEffect(()=>{if(benchmark||asOf||(data.eventStatus!=="available"&&data.evaluationStatus!=="available"))return;const timer=setInterval(()=>{if(document.visibilityState==="visible")router.refresh();},30000);return()=>clearInterval(timer);},[router,data.eventStatus,data.evaluationStatus,benchmark,asOf]);
 const [filter,setFilter]=useState("all"),[selected,setSelected]=useState(data.events[0]?.id??"");
 const providers=Array.from(new Set(data.events.map(e=>e.provider))).sort();
 const shown=data.events.filter(e=>filter==="all"||e.provider===filter);
 const event=shown.find(e=>e.id===selected)||shown[0];
 const hypothesis=event?eventHypothesis(event):null;
 const officialId=event?.id.startsWith("official-events|")?event.id.split("|").at(-1):null;
 const exposureLink=evidence&&officialId&&/^(USGS|NASA_EONET|FAA_NAS_STATUS):[A-Za-z0-9_.:-]{1,150}$/.test(officialId)?evidence+"?"+new URLSearchParams({eventId:officialId,...(data.asOf?{asOf:data.asOf}:{})}):evidence;
 const ready=data.rows.filter(r=>r.status==="READY"),above=ready.filter(r=>r.aboveSma20===true).length,below=ready.filter(r=>r.aboveSma20===false).length;
 const counts=data.sources.map(s=>({...s,count:data.events.filter(e=>e.id.startsWith(s.source+"|")).length}));
 const max=Math.max(1,...counts.map(x=>x.count));
 return <main className="pulse-page">
  <div className="pulse-header"><div><p className="pulse-kicker"><i/> MARKET INTELLIGENCE</p><h1>Market Pulse</h1><p>Track global events, their economic transmission and emerging market signals.</p></div><div className="pulse-header-actions"><span className="pulse-status"><i data-live={data.transportStatus==="streaming"}/>{data.transportStatus==="streaming"?"Streaming IEX":"Market feed "+data.transportStatus}</span><button type="button" onClick={()=>router.refresh()}>Refresh <span aria-hidden="true">↻</span></button></div></div>
  {!asOf&&!invalidCutoff&&<StockResearch/>}
  <div className="pulse-card pulse-playback"><form method="GET"><label>Historical playback (UTC) <input type="datetime-local" name="asOf" required defaultValue={asOf?.slice(0,16)}/></label><button type="submit">Replay as of cutoff</button>{asOf&&<Link href="/">Return to current observations</Link>}</form>{invalidCutoff&&<p role="alert">Invalid or future cutoff; no historical data loaded.</p>}{asOf&&<p>Historical archive as of {asOf}. Current market, outcome review and alert data are suppressed to prevent look-ahead.</p>}</div>
  <section className="pulse-metrics" aria-label="Data coverage">
   <article><span>Captured event observations</span><strong>{data.eventStatus==="available"?data.events.length:"—"}</strong><small>{data.eventStatus==="available"?(data.partial?"Partial source coverage":"Local captured sources"):"Archive unavailable"}</small></article>
   <article><span>Active evaluation coverage</span><strong>{data.evaluationStatus==="available"?ready.length+" / "+data.rows.length:"—"}</strong><small>Ready completed-bar evaluations</small></article>
   <article><span>Market breadth</span><strong>{above+below?Math.round(100*above/(above+below))+"%":"—"}</strong><small>Above SMA20 · evaluated symbols only</small></article>
   <article><span>Sources available</span><strong>{data.sources.length?data.sources.filter(s=>s.available).length+" / "+data.sources.length:"—"}</strong><small>{data.asOf?"As of "+when(data.asOf):"No source snapshot connected"}</small></article>
  </section>
  <div className="pulse-grid">
   <section className="pulse-card pulse-feed"><div className="pulse-card-head"><div><h2>What changed</h2><p>Latest captured observations</p></div><label className="pulse-filter">Source<select value={filter} onChange={e=>{setFilter(e.target.value);setSelected("");}}><option value="all">All sources</option>{providers.map(p=><option key={p}>{p}</option>)}</select></label></div>
    {shown.length?<div className="pulse-events">{shown.slice(0,30).map(e=><button type="button" key={e.id} className="pulse-event" aria-pressed={event?.id===e.id} onClick={()=>setSelected(e.id)}><span className="pulse-event-dot"/><span><small>{e.provider} · {e.category}</small><strong>{e.title}</strong><small>First seen {when(e.observed)}</small></span><span aria-hidden="true">›</span></button>)}</div>:<div className="pulse-empty"><span className="pulse-empty-icon">◎</span><h3>No captured events available</h3><p>{data.eventStatus==="available"?"The archive has no matching observations.":"Connect the local workstation and enable the pulse data source."}</p>{radar&&<a href={radar}>Open global event radar →</a>}</div>}
   </section>
   <section className="pulse-card pulse-impact"><div className="pulse-card-head"><div><h2>What could happen next?</h2><p>Event-to-market research pathway</p></div><span className="pulse-chip">Hypothesis</span></div>
    <div className="pulse-impact-title"><span>{hypothesis?.theme??"Event impact analysis"}</span><h3>{event?.title??"Select a captured event"}</h3>{event?.url&&<a href={event.url} target="_blank" rel="noreferrer">Original source ↗</a>}</div>
    <div className="pulse-path">
      <div><span>01</span><section><h4>Observed event</h4><p>{event?event.status.replaceAll("_"," ").toLowerCase():"Awaiting an actual source observation."}</p></section></div>
      <div><span>02</span><section><h4>Economic mechanism</h4><p>{hypothesis?.mechanism??"Identify transmission through supply, demand, costs or risk."}</p></section></div>
      <div><span>03</span><section><h4>Potential exposure</h4><p>{hypothesis?.exposure??"Map industries, assets and issuers using evidence."}{event?.symbol?" · Mentioned issuer: "+event.symbol:""}</p></section></div>
      <div><span>04</span><section><h4>Next evidence to watch</h4><p>{hypothesis?.next??"Check precursor signals, company disclosures and historical analogues."}</p></section></div>
    </div>
    <div className="pulse-counter"><strong>Counter-scenario</strong><p>{hypothesis?.alternative??"No directional forecast without corroborated evidence."}</p></div>
    <div className="pulse-actions">{exposureLink&&<a href={exposureLink}>Exposure graph →</a>}{atlas&&<a href={atlas}>Historical analogues →</a>}<a href="/research-runs">Research runs →</a></div>
    <p className="pulse-disclaimer">Candidate mechanisms, not verified causation or price forecasts. No probability assigned.</p>
   </section>
   <section className="pulse-card"><div className="pulse-card-head"><div><h2>Market trend monitor</h2><p>Completed 1-minute IEX bars · descriptive signals</p></div><span className="pulse-chip">{data.transportStatus}</span></div>
    <div className="pulse-breadth" aria-label="Above and below 20-period moving average"><div><span>Above SMA20</span><strong>{above+below?above:"—"}</strong></div><div className="pulse-breadth-track">{above+below>0&&<><i style={{width:100*above/(above+below)+"%"}}/><b style={{width:100*below/(above+below)+"%"}}/></>}</div><div><span>Below SMA20</span><strong>{above+below?below:"—"}</strong></div></div>
    {data.rows.length?<div className="pulse-table-wrap"><table><thead><tr><th>Symbol</th><th>Close</th><th>Rel. vol.</th><th>Evaluation</th></tr></thead><tbody>{data.rows.slice(0,15).map(r=><tr key={r.symbol}><td><a href={"/company/"+r.symbol}>{r.symbol}</a></td><td>{r.close===null?"—":"$"+r.close.toFixed(2)}</td><td>{r.relativeVolume===null?"—":r.relativeVolume.toFixed(2)+"×"}</td><td>{r.signals.length?r.signals.join(", "):r.status.replaceAll("_"," ")}</td></tr>)}</tbody></table></div>:<p className="pulse-muted">No evaluation coverage available. Market prices are never fabricated.</p>}
   </section>
   <section className="pulse-card"><div className="pulse-card-head"><div><h2>Event coverage</h2><p>Captured observations by source group</p></div></div>
    {counts.length?<div className="pulse-counts">{counts.map(s=><div key={s.source}><span>{s.source.replaceAll("-"," ")}</span><div className="pulse-count-track"><i style={{width:(s.count/max*100)+"%"}}/></div><strong>{s.available?s.count:"—"}</strong><small>{s.available?(s.partial?"Partial":"Archive readable"):"Unavailable"}</small></div>)}</div>:<div className="pulse-empty pulse-empty-small"><h3>Source coverage unavailable</h3><p>Source snapshots will populate this chart; absence is not evidence of no events.</p></div>}
    <p className="pulse-disclaimer">Counts describe captured records, not risk severity, likelihood or market impact.</p>
   </section>
  </div>
  <PulsePhase2 phase2={phase2} event={event} cutoff={asOf} marketReads={marketReads}/>
  <PulseIntelligence data={data} intelligence={intelligence} event={event} onSelect={e=>{setFilter("all");setSelected(e.id);}} marketReads={marketReads} benchmark={benchmark} crisis={crisis} desk={desk}/>
 </main>;
}
