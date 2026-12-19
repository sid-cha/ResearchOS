import {loadCompanyWorkspace,safeSourceLink,Section,searchCompanyIssuers,loadCompanyIntraday} from "@/services/company-workspace";
import {workstationLink} from "@/services/market-lab";
type Bar={date:string;close:number};
type Price={values?:Record<string,{bars?:Bar[];last?:Bar}>;source?:string;adjustment?:string;hasMore?:boolean};
type Fact={value:number|null;fiscalEnd?:string;filed?:string};
type Financial={company?:string;metrics?:{id:string;label:string;unit:string}[];series?:Record<string,Fact[]>};
type EventItem={headline?:string;sourceUrl?:string;publishedAt?:string;filingDate?:string;summary?:string;id?:string;source?:string};
function Source({section}:{section:Section}){
    return <p className="text-sm opacity-80 mt-2">{section.status.replaceAll("_"," ")}{section.source?" · "+section.source:""}{section.fetchedAt?" · retrieved "+section.fetchedAt:""}</p>;
}
function PriceChart({bars,label="Completed daily closing prices"}:{bars:Bar[];label?:string}){
    const valid=bars.filter(b=>typeof b.date==="string"&&Number.isFinite(b.close)&&b.close>0);
    if(valid.length<2)return <p>No completed price series available.</p>;
    const lo=Math.min(...valid.map(b=>b.close)),hi=Math.max(...valid.map(b=>b.close));
    const points=valid.map((b,i)=>(16+i*568/(valid.length-1)).toFixed(1)+","+(hi===lo?100:180-(b.close-lo)*160/(hi-lo)).toFixed(1)).join(" ");
    return <figure><svg viewBox="0 0 600 200" className="w-full" role="img" aria-label={label+" from "+valid[0].date+" to "+valid.at(-1)!.date}>
        <path d="M16 20H584 M16 100H584 M16 180H584" stroke="currentColor" opacity=".18" fill="none"/>
        <polyline points={points} stroke="#0ea5e9" strokeWidth="2.5" fill="none"/>
    </svg><figcaption className="flex justify-between text-xs">{valid[0].date} · ${lo.toFixed(2)} min <span>{valid.at(-1)!.date} · ${hi.toFixed(2)} max</span></figcaption></figure>;
}
function EventList({items}:{items:EventItem[]}){
    return items.length?<ul className="divide-y divide-gray-500/40">{items.map((item,i)=>{
        const href=safeSourceLink(item.sourceUrl);
        return <li className="py-3" key={item.id??i}><p className="font-medium">{href?<a className="underline" href={href} target="_blank" rel="noopener noreferrer">{item.headline||"Source document"}</a>:item.headline||"Source document"}</p>
        <p className="text-xs opacity-80">{item.source} · {item.publishedAt||item.filingDate||"Date unavailable"}</p>{item.summary&&<p className="text-sm mt-1">{item.summary}</p>}</li>;
    })}</ul>:<p>No sourced records available.</p>;
}
export default async function CompanyPage({params,searchParams}:{params:Promise<{ticker:string}>;searchParams:Promise<{range?:string;q?:string;interval?:string}>}){
    const {ticker}=await params;const symbol=ticker.toUpperCase();
    const options=await searchParams;const requested=options.range;
    const query=typeof options.q==="string"?options.q.slice(0,80):"";
    const interval=typeof options.interval==="string"&&["1Min","5Min","15Min","1Hour"].includes(options.interval)?options.interval:"";
    const range=requested&&["1M","3M","1Y","3Y"].includes(requested)?requested:"1Y";
    const [report,issuers,intraday]=await Promise.all([loadCompanyWorkspace(symbol,range),query?searchCompanyIssuers(query):null,interval?loadCompanyIntraday(symbol,interval):null]);
    const discovery=workstationLink("/#research/discovery");
    const data=report?.sections;
    const price=data?.price.data as Price|null|undefined,financial=data?.financials.data as Financial|null|undefined;
    const bars=price?.values?.[symbol]?.bars??[],last=bars.at(-1);
    const native=workstationLink("/market-hub.html?"+new URLSearchParams({symbol})+"#dashboard");
    return <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm opacity-80">Company Explorer</p><h1 className="text-3xl font-semibold">{financial?.company||symbol}</h1></div>
      <nav aria-label="Company selection" className="flex flex-wrap gap-3 text-sm">{["AAPL","NVDA","MSFT","TSLA","AMZN","META","AMD","PLTR"].map(s=><a className="underline" href={"/company/"+s} key={s}>{s}</a>)}</nav></div>
      <section className="workspace-card mt-5">
        <form className="flex flex-wrap gap-2 items-end" method="GET"><label className="flex-1">Issuer search<input className="block w-full rounded border bg-transparent p-2" name="q" maxLength={80} defaultValue={query} placeholder="Company name or ticker"/></label><button type="submit" className="rounded border px-4 py-2">Search</button></form>
        {query&&<div className="mt-3">{issuers?<><p className="text-sm">{issuers.source}{issuers.directoryUnavailable?" · Directory unavailable; local matches only":""}</p><ul className="divide-y divide-gray-500/30">{issuers.results.map(i=><li key={i.symbol} className="py-2 flex justify-between gap-2"><span>{i.symbol} · {i.name}</span>{i.registered?<a className="underline" href={"/company/"+i.symbol}>Open</a>:discovery?<a className="underline" href={discovery}>Register in workstation</a>:<span>Registration required</span>}</li>)}</ul>{!issuers.results.length&&<p>No eligible issuer matches.</p>}</>:<p>Issuer search unavailable.</p>}</div>}
      </section>
      {!data?<section className="workspace-card mt-5"><h2 className="font-semibold">Company data unavailable</h2><p>Configure and run the TradeScope workstation. No values are estimated.</p>{native&&<a className="underline" href={native}>Open workstation</a>}</section>:
      <div className="workspace-overview">
        <section className="workspace-card col-span-full"><h2 className="text-xl font-semibold">Completed daily price · {symbol}</h2><Source section={data.price}/>
          <nav className="flex gap-4 my-3" aria-label="Chart range">{["1M","3M","1Y","3Y"].map(r=><a className="underline" aria-current={r===range?"page":undefined} key={r} href={"?range="+r}>{r}</a>)}</nav>
          {last&&<p className="text-2xl font-semibold tabular-nums">${last.close.toFixed(2)} <small className="text-sm font-normal">{last.date}</small></p>}
          <PriceChart bars={bars}/><p className="text-sm mt-2">{price?.adjustment||"No sourced adjustment"}{price?.hasMore?" · Provider response truncated":""}</p></section>
        <section className="workspace-card col-span-full"><h2 className="text-xl font-semibold">Completed intraday chart</h2>
          <nav className="flex flex-wrap gap-4 my-3" aria-label="Intraday interval">{["1Min","5Min","15Min","1Hour"].map(i=><a className="underline" key={i} aria-current={i===interval?"page":undefined} href={"?"+new URLSearchParams({range,interval:i})}>{i}</a>)}</nav>
          {!interval?<p>Choose an interval to request historical IEX bars for a supported pilot symbol.</p>:intraday?<><PriceChart label="Completed intraday closing prices" bars={intraday.bars.map(b=>({date:b.time,close:b.close}))}/><p className="text-sm">Single-venue IEX · Historical completed bars only{intraday.partial?" · Source history truncated":""}. Gaps are not filled.</p></>:<p>Intraday history unavailable for this symbol or provider configuration.</p>}</section>
        <section className="workspace-card col-span-full"><h2 className="text-xl font-semibold">Reported annual financials</h2><Source section={data.financials}/>
          {financial?.metrics?.length?<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Metric</th><th>Latest reported value</th><th>Fiscal end</th></tr></thead><tbody>
          {financial.metrics.map(m=>{const last=financial.series?.[m.id]?.at(-1);return <tr className="border-t border-gray-500/40" key={m.id}><td className="py-2">{m.label}</td><td>{Number.isFinite(last?.value)?last!.value!.toLocaleString("en-US",{maximumFractionDigits:2})+" "+m.unit:"—"}</td><td>{last?.fiscalEnd??"—"}</td></tr>;})}</tbody></table></div>:<p>No reported financial observations available.</p>}</section>
        <section className="workspace-card"><h2 className="text-xl font-semibold">SEC filings</h2><Source section={data.filings}/><EventList items={(data.filings.data as {filings?:EventItem[]}|null)?.filings??[]}/></section>
        <section className="workspace-card"><h2 className="text-xl font-semibold">Company news</h2><Source section={data.news}/><EventList items={(data.news.data as {events?:EventItem[]}|null)?.events??[]}/></section>
      </div>}
      {report&&<p className="text-sm opacity-80 mt-5">{report.note}</p>}
    </main>;
}
