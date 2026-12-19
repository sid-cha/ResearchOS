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
