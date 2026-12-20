"use client";
import {useRef,useState} from "react";
import type {Issuer,StockReport} from "@/services/stock-research";

export default function StockResearch(){
 const [query,setQuery]=useState(""),[report,setReport]=useState<StockReport|null>(null),[matches,setMatches]=useState<Issuer[]>([]),[notice,setNotice]=useState(""),[pending,setPending]=useState(false);
 const request=useRef<AbortController|null>(null);
 function clear(){request.current?.abort();setPending(false);setReport(null);setMatches([]);setNotice("");}
 async function search(value:string){
  if(!value.trim())return;
  clear();const controller=new AbortController();request.current=controller;setPending(true);setQuery(value);
  try{
   const response=await fetch("/api/stock-research",{method:"POST",headers:{"Content-Type":"application/json","x-stock-research":"1"},body:JSON.stringify({query:value}),signal:controller.signal});
   const data=await response.json();
   if(controller.signal.aborted)return;
   if(!response.ok){setNotice(data.error||"Stock research unavailable.");return;}
   setReport(data.report??null);setMatches(data.report?[]:data.matches??[]);
   if(!data.workstationEnabled)setNotice("Local research workstation is not connected. No live observations or forecasts are available.");
   else if(!data.report&&!data.matches?.length)setNotice(data.directoryAvailable?"No matching issuer. Try an exact ticker.":"Issuer directory unavailable. Try a supported ticker.");
  }catch{if(!controller.signal.aborted)setNotice("Research request unavailable. Try again.");}
  finally{if(!controller.signal.aborted)setPending(false);}
 }
 return <section className="pulse-card stock-search" aria-label="Stock research">
  <form role="search" onSubmit={e=>{e.preventDefault();void search(query);}}>
   <label htmlFor="stock-query">Research a company</label>
   <div className="stock-search-field"><span aria-hidden="true">⌕</span><input id="stock-query" type="search" value={query} maxLength={80} placeholder="Ticker or company name, e.g. NVIDIA or NVDA" onChange={e=>{clear();setQuery(e.target.value);}} required/><button disabled={pending||!query.trim()} type="submit">{pending?"Researching…":"Run research"}</button></div>
  </form>
  {pending&&<p className="stock-status" role="status">Retrieving issuer-specific observations and evaluating available research engines…</p>}
  {notice&&<p className="stock-status" role="status">{notice}</p>}
  {!!matches.length&&<div className="stock-matches"><p>Select an issuer</p>{matches.map(m=><div key={m.symbol}><span><strong>{m.symbol}</strong> · {m.name}</span>{m.registered?<button onClick={()=>void search(m.symbol)}>Run research</button>:<small>Register in Company Explorer first</small>}</div>)}</div>}
  {report&&<div className="stock-report" role="region" aria-label="Company research results">
   <div className="stock-report-head"><div><p className="pulse-kicker">ISSUER RESEARCH</p><h2>{report.name} <span>{report.symbol}</span></h2><p>Checked {new Date(report.checkedAt).toLocaleString()} · {report.sections.filter(s=>s.status==="AVAILABLE").length} of {report.sections.length} sections returned records</p></div><div><a href={"/company/"+report.symbol}>Company Explorer ↗</a><button onClick={()=>{clear();setQuery("");}}>Clear research</button></div></div>
   <div className="stock-charts">{[{label:"Daily closing prices",bars:report.bars},{label:"5-minute closing prices",bars:report.intraday}].map(({label,bars})=>{
    if(bars.length<2)return null;
    const lo=Math.min(...bars.map(b=>b.close)),hi=Math.max(...bars.map(b=>b.close));
    const points=bars.map((b,i)=>`${16+i*568/(bars.length-1)},${hi===lo?100:180-(b.close-lo)*160/(hi-lo)}`).join(" ");
    return <figure key={label} className="stock-chart"><strong>{label}</strong><svg viewBox="0 0 600 200" role="img" aria-label={report.symbol+" "+label}><path d="M16 20H584 M16 100H584 M16 180H584" stroke="currentColor" opacity=".18" fill="none"/><polyline points={points} stroke="#6de3c2" strokeWidth="2.5" fill="none"/></svg><figcaption>{bars[0].date} – {bars.at(-1)?.date} · completed IEX closes</figcaption></figure>;
   })}</div>
   <div className="stock-sections">{report.sections.map(s=><details key={s.id} className="stock-section" open={["price","events"].includes(s.id)||undefined}><summary><strong>{s.title}</strong><span data-status={s.status}>{s.status.replaceAll("_"," ")}</span></summary><p>{s.note}</p>{s.rows.length?<dl>{s.rows.map((r,i)=><div key={i}><dt>{r.url?<a href={r.url} target="_blank" rel="noreferrer">{r.label} ↗</a>:r.label}</dt><dd>{r.value}{r.detail&&<small>{r.detail}</small>}</dd></div>)}</dl>:<p>No eligible observations returned.</p>}</details>)}</div>
  </div>}
 </section>;
}
