import { workstationLink } from "./market-lab";

export type Section = {status: string; source: string | null; fetchedAt: string | null; data: unknown};
export type CompanyWorkspace = {schemaVersion: 1; symbol: string; range:string; asOf:string; sections: Record<"price"|"financials"|"filings"|"news",Section>; note:string};
export async function loadCompanyWorkspace(symbol: string, range="1Y"): Promise<CompanyWorkspace|null> {
    if (!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)||!["1M","3M","1Y","3Y"].includes(range)) return null;
    const endpoint=workstationLink("/api/v1/company/explorer?"+new URLSearchParams({symbol,range}));
    if(!endpoint) return null;
    try {
        const response=await fetch(endpoint,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)});
        if(!response.ok)return null;
        const body=await response.json();
        if(body?.schemaVersion!==1||body.symbol!==symbol||body.range!==range||!["price","financials","filings","news"].every(k=>typeof body.sections?.[k]?.status==="string"))return null;
        return body;
    } catch { return null; }
}
export function safeSourceLink(input:unknown):string|null {
    if(typeof input!=="string")return null;
    try {const url=new URL(input);return url.protocol==="https:"&&!url.username&&!url.password?url.href:null;} catch{return null;}
}

type Issuer = {symbol:string;name:string;registered:boolean};
async function workstationJson(path:string):Promise<unknown>{
    const url=workstationLink(path);if(!url)return null;
    try{const response=await fetch(url,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
        return response.ok?await response.json():null;
    }catch{return null;}
}
export async function searchCompanyIssuers(query:string):Promise<{results:Issuer[];source:string;directoryUnavailable:boolean}|null>{
    if(!query.trim()||query.length>80||/[\x00-\x1f]/.test(query))return null;
    const [result,registered]=await Promise.all([
        workstationJson("/api/v1/company/search?"+new URLSearchParams({q:query,limit:"15"})),
        workstationJson("/api/v1/company/instruments")
    ]) as [{results?:{symbol:string;name:string}[];source?:string;errors?:unknown[]}|null,{instruments?:{symbol:string}[]}|null];
    if(!Array.isArray(result?.results))return null;
    const known=new Set(registered?.instruments?.map(i=>i.symbol)||[]);
    return {source:result.source||"Unknown source",directoryUnavailable:!!result.errors?.length,
        results:result.results.filter(i=>/^[A-Z][A-Z0-9.-]{0,11}$/.test(i.symbol)&&typeof i.name==="string").slice(0,15)
        .map(i=>({symbol:i.symbol,name:i.name,registered:known.has(i.symbol)}))};
}
export async function loadCompanyIntraday(symbol:string,interval:string):Promise<{bars:{time:string;close:number}[];source:string;partial:boolean}|null>{
    if(!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)||!["1Min","5Min","15Min","1Hour"].includes(interval))return null;
    const body=await workstationJson("/api/v1/company/intraday?"+new URLSearchParams({symbol,interval})) as {schemaVersion?:number;symbol?:string;interval?:string;source?:string;bars?:{time:string;close:number}[];quality?:{partialHistory?:boolean}}|null;
    if(body?.schemaVersion!==1||body.symbol!==symbol||body.interval!==interval||body.source!=="ALPACA_IEX"||!Array.isArray(body.bars))return null;
    return {source:body.source,bars:body.bars.slice(-400).filter(b=>typeof b.time==="string"&&Number.isFinite(b.close)&&b.close>0),partial:!!body.quality?.partialHistory};
}
