import {normalizePulse,eventHypothesis} from "./pulse-model.ts";
import {normalizeIntelligence} from "./intelligence-model.ts";
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x&&typeof x==="object"&&!Array.isArray(x)?x as Obj:{};
const arr=(x:unknown):unknown[]=>Array.isArray(x)?x:[];
const str=(x:unknown,n=240)=>typeof x==="string"?x.slice(0,n):"";
const num=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)?x:null;
const format=(x:unknown)=>num(x)!==null?Number(x).toLocaleString("en-US",{maximumFractionDigits:3}):typeof x==="boolean"?String(x):"—";
const link=(x:unknown)=>{try{const u=new URL(String(x));return u.protocol==="https:"&&!u.username&&!u.password?u.href:undefined;}catch{return undefined;}};
export const stockSymbol=/^[A-Z][A-Z0-9.-]{0,11}$/;
const pilot=[["NVDA","NVIDIA"],["AAPL","Apple"],["MSFT","Microsoft"],["AMZN","Amazon"],["AMD","Advanced Micro Devices"],["TSLA","Tesla"],["META","Meta Platforms"],["PLTR","Palantir"],["SPY","SPDR S&P 500 ETF"],["QQQ","Invesco QQQ ETF"]];
export type Issuer={symbol:string;name:string;registered:boolean};
export type ResearchRow={label:string;value:string;detail?:string;url?:string};
export type ResearchSection={id:string;title:string;status:string;note:string;rows:ResearchRow[]};
export type StockReport={symbol:string;name:string;checkedAt:string;sections:ResearchSection[];bars:{date:string;close:number}[];intraday:{date:string;close:number}[]};
type Get=(path:string)=>Promise<unknown>;
export function validStockQuery(x:unknown):x is string{return typeof x==="string"&&x.trim().length>0&&x.length<=80&&!/[\x00-\x1f\x7f]/.test(x);}
export async function resolveStock(q:string,get:Get):Promise<{matches:Issuer[];exact:Issuer|null;directoryAvailable:boolean}>{
 if(!validStockQuery(q))return {matches:[],exact:null,directoryAvailable:false};
 const normalized=q.trim().toUpperCase();
 const known=pilot.find(([s,n])=>normalized===s||normalized===n.toUpperCase()||(s==="NVDA"&&normalized==="NVIDEA"));
 if(known){const exact={symbol:known[0],name:known[1],registered:true};return {matches:[exact],exact,directoryAvailable:false};}
 const [directory,registered]=await Promise.all([get("/api/v1/company/search?"+new URLSearchParams({q:q.trim(),limit:"10"})),get("/api/v1/company/instruments")]);
 const reg=new Set(arr(obj(registered).instruments).map(r=>obj(r).symbol));
 const matches=arr(obj(directory).results).slice(0,10).flatMap(raw=>{const r=obj(raw),symbol=str(r.symbol,12),name=str(r.name);return stockSymbol.test(symbol)&&name?[{symbol,name,registered:reg.has(symbol)}]:[];});
 const exact=matches.find(r=>r.symbol===normalized||r.name.toUpperCase()===normalized)??null;
 return {matches,exact,directoryAvailable:Array.isArray(obj(directory).results)};
}
export async function runStockResearch(issuer:Issuer,get:Get,marketReads:boolean):Promise<StockReport>{
 const {symbol,name}=issuer;if(!issuer.registered||!stockSymbol.test(symbol))throw Error("Registered issuer required");
 const query=(path:string,extra:Record<string,string>={})=>path+"?"+new URLSearchParams({symbol,...extra});
 const safe=async(path:string)=>{try{return obj(await get(path));}catch{return {};}};
 const market=(path:string)=>marketReads?safe(path):Promise.resolve({});
 const [workspace,financial,filing,technical,conditions,live,alerts,radar,graph,model,intraday]=await Promise.all([
 market(query("/api/v1/company/explorer",{range:"1Y"})),
 safe(query("/api/market-hub/financials")),safe(query("/api/discovery/filings")),
 market(query("/api/research/company")),market(query("/api/research/conditions")),
 market("/api/v1/market/evaluations"),market("/api/v1/market/alerts"),
 safe("/api/v1/local/intelligence/radar"),safe(query("/api/v1/local/intelligence/exposure")),
 market(query("/api/v1/research/predictive",{interval:"5Min"})),market(query("/api/v1/company/intraday",{interval:"5Min"}))
 ]);
 const sections:ResearchSection[]=[];
 const add=(id:string,title:string,rows:ResearchRow[],available:boolean,note:string,licensed=false)=>sections.push({id,title,rows,status:rows.length?"AVAILABLE":licensed&&!marketReads?"DISABLED":available?"NO MATCHING EVIDENCE":"UNAVAILABLE",note});
 const w=obj(workspace),parts=w.symbol===symbol?obj(w.sections):{};
 const price=obj(obj(parts.price).data),v=obj(obj(price.values)[symbol]);
 const bars=price.source==="ALPACA_IEX"?arr(v.bars).slice(-260).flatMap(raw=>{const b=obj(raw),close=num(b.close),date=str(b.date,30);return close!==null&&close>0&&date&&Number.isFinite(Date.parse(date))?[{date,close}]:[];}):[];
 const intr=obj(intraday),ib=intr.symbol===symbol&&intr.source==="ALPACA_IEX"?arr(intr.bars):[];
 const intradayBars=ib.slice(-400).flatMap(raw=>{const b=obj(raw),close=num(b.close),date=str(b.time,40);return close!==null&&close>0&&date&&Number.isFinite(Date.parse(date))?[{date,close}]:[];});
 const last=bars.at(-1);
 add("price","Price & intraday charts",[...(last?[{label:"Completed daily close",value:"$"+format(last.close),detail:last.date}]:[]),...(intradayBars.length?[{label:"Completed 5-minute bars",value:String(intradayBars.length),detail:"Alpaca IEX · "+(obj(intr.quality).partialHistory?"partial history":"returned sample")}]:[])],Object.keys(parts).length>0,"IEX single-venue historical observations; not consolidated live quotes."+(price.hasMore===true?" Daily history truncated.":""),true);
 const f=obj(financial);const fin=f.symbol===symbol?arr(f.metrics).slice(0,18).flatMap(raw=>{const m=obj(raw),latest=obj(arr(obj(f.series)[str(m.id)]).at(-1));return num(latest.value)!==null?[{label:str(m.label),value:format(latest.value)+" "+str(m.unit,30),detail:str(latest.fiscalEnd,40)+" · SEC reported"}]:[];}):[];
 add("financials","Financial fundamentals",fin,Array.isArray(f.metrics),"Reported SEC facts; not estimates.");
 const list=(x:unknown)=>arr(x).slice(0,8).flatMap(raw=>{const r=obj(raw),label=str(r.headline)||str(r.form)||str(r.title);return label?[{label,value:str(r.source,70)||"Source document",detail:str(r.publishedAt||r.filingDate,40),url:link(r.sourceUrl||r.url)}]:[];});
 add("filings","SEC filings",list(obj(filing).filings),Array.isArray(obj(filing).filings),"Source-linked filing metadata.");
 const news=obj(obj(parts.news).data);
 add("news","Company news",list(news.events),Array.isArray(news.events),"Provider-supplied company news; not verified economic impact.",true);
 const t=obj(technical);
 const metrics=t.symbol===symbol?arr(t.observations).filter(r=>str(obj(r).id).startsWith("technical.")&&obj(r).status==="available").slice(0,35).map(raw=>{const m=obj(raw);return {label:str(m.id).replace("technical.",""),value:format(m.value)+" "+str(m.unit,30),detail:str(m.asOf,40)+" · "+str(m.source,50)};}):[];
 add("technical","Daily technical research",metrics,Array.isArray(t.observations),"RSI, EMA, MACD, volatility, returns, volume and other existing completed-bar metrics.",true);
 const c=obj(conditions);add("conditions","Screener & research conditions",c.symbol===symbol?arr(c.results).slice(0,30).map(raw=>{const r=obj(raw);return {label:str(r.name),value:str(r.status,80),detail:arr(r.reasons).map(x=>str(x,160)).join(" ").slice(0,350)};}):[],Array.isArray(c.results),"Built-in research rules evaluated read-only; no alert saved.",true);
 const l=obj(live),lr=arr(l.rows).map(obj).find(r=>r.symbol===symbol);const ready=lr?.status==="READY";
 const liveRows=ready?["rsi14","ema12","ema26","macd","macdSignal","returnZScore","relativeVolume"].flatMap(k=>num(lr?.[k])!==null?[{label:k,value:format(lr?.[k]),detail:str(lr?.lastBarStart,40)}]:[]):[];
 add("live","Real-time evaluation & alerts",[...liveRows,...(ready?arr(lr?.signals).map(x=>({label:"Current signal",value:str(x)})):[]),...normalizeIntelligence({signals:alerts}).alerts.filter(a=>a.symbol===symbol).slice(0,8).map(a=>({label:a.type,value:a.signals.join(", ")||"Recorded revision",detail:a.observed}))],Array.isArray(l.rows),"Live row: "+(str(lr?.status)||"not in current feed")+" · Historical alert records are not current signals.",true);
 const p=normalizePulse(radar,null),events=p.events.filter(e=>e.symbol===symbol).slice(0,10);
 add("events","Event-to-market intelligence",events.map(e=>({label:e.title,value:e.provider,detail:e.observed+" · "+e.status,url:e.url??undefined})),p.eventStatus==="available","Only explicitly issuer-tagged observations are included; unlinked global events are not attributable.");
 const g=obj(graph),paths=g.symbol===symbol?normalizeIntelligence({graph:g}).paths:[];
 add("exposure","Exposure & causal network",paths.map(r=>({label:r.origin+" → "+r.site,value:r.linkStatus||"Candidate",detail:r.openGates.join(" · ").slice(0,400)})),g.symbol===symbol&&Array.isArray(g.paths),"Explicit SEC ticker-linked candidate paths only; ownership, supply-chain impact and loss remain unverified.");
 add("scenarios","Forward scenarios & Anti-Agent",events.slice(0,3).flatMap(e=>{const h=eventHypothesis(e);return [{label:"Candidate mechanism",value:h.mechanism,detail:h.next},{label:"Counter-scenario",value:h.alternative,detail:"Hypothesis only; not independent agent execution."}];}),p.eventStatus==="available","Deterministic evidence prompts; no LLM claim or calibrated probability. Event-specific studies need a separately verified event anchor.");
 const m=obj(model),bench=normalizeIntelligence({benchmark:m});
 add("prediction","Next 1–5 candle research",m.symbol===symbol?bench.horizons.map(h=>({label:"T+"+h.horizon,value:h.skill===null?"Abstain":format(h.skill*100)+"% relative Brier skill",detail:String(h.scored??0)+" scored · exploratory chronological folds"})):[],bench.benchmarkAvailable,"5-minute IEX baseline, exploratory only; no production-qualified prediction or trading recommendation.",true);
 return {symbol,name,checkedAt:new Date().toISOString(),sections,bars,intraday:intradayBars};
}
