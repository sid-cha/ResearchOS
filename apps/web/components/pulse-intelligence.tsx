"use client";
import {useState} from "react";
import type {PulseData,PulseEvent} from "@/services/pulse-model";
import {eventHypothesis} from "@/services/pulse-model";
import {eventNotices,observedThemes,relatedCases,scenarioBranches,type IntelligenceData} from "@/services/intelligence-model";

const time=(value:string)=>new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"}).format(new Date(value))+" ET";
function Empty({children}:{children:React.ReactNode}){return <div className="intel-empty">{children}</div>;}
function Section({title,description,children,id,wide=false}:{title:string;description:string;children:React.ReactNode;id:string;wide?:boolean}){
 return <section id={id} className={"pulse-card intel-panel"+(wide?" intel-wide":"")}><div className="pulse-card-head"><div><h2>{title}</h2><p>{description}</p></div></div>{children}</section>;
}
export default function PulseIntelligence({data,intelligence,event,onSelect,marketReads,benchmark,crisis,desk}:{data:PulseData;intelligence:IntelligenceData;event?:PulseEvent;onSelect:(event:PulseEvent)=>void;marketReads:boolean;benchmark:boolean;crisis:string|null;desk:string|null}){
 const [layer,setLayer]=useState("all"),[pathId,setPathId]=useState("");
 const geoProviders=Array.from(new Set(data.events.filter(e=>e.location).map(e=>e.provider)));
 const located=data.events.filter(e=>e.location&&(layer==="all"||e.provider===layer)).slice(0,100),themes=observedThemes(data),themeMax=Math.max(1,...themes.map(t=>Math.max(t.current,t.prior)));
 const oldId=event?.id.startsWith("official-events|")?event.id.split("|").slice(2).join("|"):null;
 const paths=event?oldId?intelligence.paths.filter(p=>p.originId==="event:"+oldId):[]:intelligence.paths;
 const cases=relatedCases(event,intelligence.cases),notices=eventNotices(data);
 const branches=event?scenarioBranches(event):[],hypothesis=event?eventHypothesis(event):null;
 const ready=data.rows.filter(r=>r.status==="READY"),earlyHits=intelligence.early.filter(r=>r.eligible&&r.status==="INVESTIGATE_OBSERVED_ACTIVITY");
 const v=intelligence.validationCounts;
 return <div className="intel-grid">
   <Section id="global-impact" title="Global Event Impact Map" description="Natural Earth land outlines • captured provider coordinates" wide>
     <label className="intel-map-layer">Event layer <select value={layer} onChange={e=>setLayer(e.target.value)}><option value="all">All mapped providers</option>{geoProviders.map(p=><option key={p}>{p}</option>)}</select></label>
     <div className="intel-map" role="group" aria-label="Global longitude and latitude event plot">
       <span className="intel-map-n">90° N</span><span className="intel-map-s">90° S</span><span className="intel-map-w">180° W</span><span className="intel-map-e">180° E</span><span className="intel-equator">Equator</span>
       {located.map(e=><button key={e.id} className="intel-pin" data-provider={e.provider} type="button" title={e.title} aria-label={"Select event: "+e.title} aria-pressed={event?.id===e.id} style={{left:(e.location![0]+180)/360*100+"%",top:(90-e.location![1])/180*100+"%"}} onClick={()=>onSelect(e)} />)}
       {!located.length&&<div className="intel-map-empty"><strong>No geolocated observations</strong><span>Captured provider coordinates will appear here.</span></div>}
     </div>
     <div className="intel-map-meta"><span>Natural Earth public-domain 1:110m land</span><span>{located.length} mapped • {data.events.filter(e=>!e.location).length} without coordinates in returned archive</span><span>Markers indicate locations, not damage extent or financial impact.</span></div>
     {located.length>0&&<div className="intel-map-list">{located.slice(0,8).map(e=><button type="button" key={e.id} onClick={()=>onSelect(e)} aria-pressed={event?.id===e.id}>{e.title} <small>{e.provider}</small></button>)}</div>}
   </Section>
   <Section id="causal-network" title="Dynamic Causal Network" description="Source-linked candidate paths • proof gates remain open" wide>
     {paths.length?<div className="intel-paths">{paths.slice(0,8).map(p=><article key={p.id} className="intel-network"><button className="intel-path-toggle" type="button" aria-expanded={pathId===p.id} onClick={()=>setPathId(pathId===p.id?"":p.id)}>Inspect candidate {p.id.slice(0,8)}</button><div><small>Origin observation</small><strong>{p.origin}</strong></div><span aria-hidden="true">→</span><div><small>Candidate facility</small><strong>{p.site||"Not identified"}</strong></div><span aria-hidden="true">→</span><div><small>Issuer relationship</small><strong>{p.issuer||"No captured link"}</strong></div><p>{p.method.replaceAll("_"," ")} · {p.linkStatus.replaceAll("_"," ")}</p>{pathId===p.id&&<p>{p.description}</p>}<p className="intel-proof">{p.openGates.length} open proof gates{p.openGates.length?": "+p.openGates.join(", ").replaceAll("_"," "):""}</p></article>)}</div>:<Empty>{intelligence.graphAvailable?(event?"No captured path for the selected event in the returned graph.":"No candidate exposure paths available."):"Exposure graph unavailable."}</Empty>}
     <p className="pulse-disclaimer">{intelligence.graphPartial?"Graph projection is truncated; further paths may exist. ":""}Paths are search leads, not verified causation, ownership, damage, materiality, or a return forecast.</p>
   </Section>
   <Section id="heatmaps" title="Market & Sector Heatmaps" description="Split-adjusted price changes between available completed IEX daily bars" wide>
     <div className="intel-heatmap">{intelligence.heatmap.map(r=><div key={r.symbol} className="intel-heat" data-state={r.change===null?"missing":r.change>0?"up":r.change<0?"down":"flat"} style={{"--strength":r.change===null?0:Math.min(Math.abs(r.change)/3,1)} as React.CSSProperties}><strong>{r.symbol}</strong><span>{r.label}</span><b>{r.change===null?"—":(r.change>0?"+":"")+r.change.toFixed(2)+"%"}</b><small>{r.change===null?"Unavailable":r.asOf}</small></div>)}</div>
     <p className="pulse-disclaimer">{marketReads?"ETF proxies plus a fixed eight-company sample; not full constituent coverage or verified exposure. Missing and truncated bars are not filled.":"Enable licensed market reads on the local workstation to retrieve completed bars."}</p>
   </Section>
   <Section id="trends" title="Emerging Trend Radar" description="Returned archive observations • by qualitative research theme">
     {themes.length?<div className="intel-themes">{themes.map(t=><article key={t.theme}><strong>{t.theme}</strong><small>{t.providers} distinct source labels</small><div><span>Last 7 days</span><i style={{width:100*t.current/themeMax+"%"}}/><b>{t.current}</b></div><div><span>Prior 7 days</span><i className="prior" style={{width:100*t.prior/themeMax+"%"}}/><b>{t.prior}</b></div></article>)}</div>:<Empty>No eligible captured observations in the two windows.</Empty>}
     <p className="pulse-disclaimer">Counts are not rates, trend predictions or independent corroboration; archive and sampling coverage may differ.</p>
   </Section>
   <Section id="precursors" title="Precursor & Early-Warning Monitor" description="Source activity heuristic with coverage-based abstention">
     {intelligence.early.length?<div className="intel-stack">{intelligence.early.map(r=><article key={r.source}><div><strong>{r.source}</strong><b className="pulse-chip">{r.status.replaceAll("_"," ")}</b></div><p>{r.interpretation}</p><small>{r.windowEnd?time(r.windowEnd):"No eligible window"} · {r.count??"—"} eligible observations</small></article>)}</div>:<Empty>Precursor source analysis unavailable.</Empty>}
     <p className="pulse-disclaimer">Five complete six-hour periods with adequate polling required. Threshold hits are not forecasts.</p>
   </Section>
   <Section id="scenarios" title="Forward Scenario Engine" description="Competing conditional hypotheses • no numerical probability" wide>
     {event?<div className="intel-scenarios">{branches.map((b,i)=><article key={b.label} data-scenario={i}><h3>{b.label}</h3><p><b>Check:</b> {b.condition}</p><p><b>Mechanism:</b> {b.mechanism}</p><p><b>Exposure:</b> {b.exposure}</p></article>)}</div>:<Empty>Select a captured event to explore conditional outcomes.</Empty>}
   </Section>
   <Section id="analogues" title="Historical Analogue Visualizer" description="Curated crisis atlas • thematic comparisons, not statistical matches">
     {cases.length?<ol className="intel-timeline">{cases.map(c=><li key={c.id}><span>{c.date??"Scenario template"}</span><strong>{c.title}</strong><small>{c.kind.replaceAll("_"," ")} · {c.sectors.join(", ")}</small></li>)}</ol>:<Empty>{intelligence.atlasAvailable?"No thematic case match in the returned atlas.":"Historical atlas unavailable."}</Empty>}
     {crisis&&<a className="intel-link" href={crisis}>Open historical evidence dossiers →</a>}
     <p className="pulse-disclaimer">No measured similarity score or future-price inference; scenario templates are not historical events.</p>
   </Section>
   <Section id="briefing" title="Market Briefing" description="Deterministic evidence digest • AI Research Desk for additional review">
     <div className="intel-briefing"><p><b>Coverage:</b> {data.eventStatus==="available"?data.events.length+" returned archive observations":"Event archive unavailable"}; {data.evaluationStatus==="available"?ready.length+" ready symbol evaluations":"Market evaluations unavailable"}.</p><p><b>What to watch:</b> {event?event.title:"No selected source observation."}</p>{event&&<><p><b>Candidate mechanism:</b> {hypothesis?.mechanism}</p><p><b>Next evidence:</b> {hypothesis?.next}</p>{event.url&&<a className="intel-link" href={event.url} rel="noreferrer" target="_blank">Original source ↗</a>}</>}<p><b>Activity checks:</b> {intelligence.precursorAvailable?earlyHits.length+" eligible activity concentrations":"Unavailable"}.</p></div>
     {desk&&<a className="intel-link" href={desk}>Open AI Research Desk / Anti-Agent →</a>}
     <p className="pulse-disclaimer">This digest does not invoke an LLM, certify evidence, or issue a buy/sell recommendation.</p>
   </Section>
   <Section id="accuracy" title="Prediction Accuracy Tracker" description="Outcome review counts and exploratory next 1–5 candle benchmark" wide>
      <div className="intel-metrics">{[["Registered",v?.registered],["Awaiting reviewers",v?.awaiting],["Disputed",v?.disputed],["Agreed, unverified",v?.agreed],["Validated accuracy",null]].map(([label,value])=><div key={String(label)}><small>{label}</small><strong>{value??"—"}</strong></div>)}</div>
      <div className="intel-benchmark"><div><h3>SPY · 1-minute bars · horizons 1–5</h3><p>Exploratory chronological folds relative to unconditional Brier baseline. Not independent production validation.</p></div>{marketReads&&<form method="GET"><button type="submit" name="benchmark" value="1">Run benchmark</button></form>}</div>
      <div className="intel-horizons">{[1,2,3,4,5].map(n=>{const h=intelligence.horizons.find(x=>x.horizon===n);return <article key={n}><small>{n} candle{n===1?"":"s"}</small><strong>{h?.skill!=null?(h.skill*100).toFixed(1)+"%":"—"}</strong><small>{h?.scored??"—"} scored samples</small></article>;})}</div>
      <p className="pulse-disclaimer">{benchmark?(intelligence.benchmarkAvailable?"Exploratory benchmark result; no production qualification.":"Benchmark unavailable, incomplete or unverified."):"Benchmark not requested."} Brier skill is not directional accuracy or profitability. Reviewer agreement is not verified accuracy.</p>
   </Section>
   <Section id="alerts" title="Event-Driven Alerts" description="Local captured changes and separate descriptive market signal history" wide>
     <div className="intel-alert-grid"><div><h3>Event observations & revisions</h3>{notices.length?<div className="intel-stack">{notices.slice(0,8).map(n=><article key={n.id}><div><strong>{n.type}</strong><small>{n.provider}</small></div><p>{n.title}</p><small>{time(n.time)}</small></article>)}</div>:<Empty>No captured event notices.</Empty>}</div><div><h3>Market signal changes</h3>{intelligence.alerts.length?<div className="intel-stack">{intelligence.alerts.slice(0,8).map(n=><article key={n.id}><div><strong>{n.symbol}</strong><small>{n.type.replaceAll("_"," ")}</small></div><p>{n.signals.join(", ")||"Observed revision / transition"}</p><small>{time(n.observed)}</small></article>)}</div>:<Empty>{intelligence.signalAvailable?"No recorded market signal changes.":"Signal history unavailable."}</Empty>}</div></div>
     <p className="pulse-disclaimer">Archive-derived inbox, not push notifications or verified warning delivery. History status: {intelligence.signalStatus||"unavailable"}. Events and signals are not asserted to be causally related.</p>
   </Section>
 </div>;
}
