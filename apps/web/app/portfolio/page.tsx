import { randomUUID } from "node:crypto";
import { currentIdentity } from "@/services/current-identity";
import { openPrivateResearch } from "@/services/private-research";
import { recordPortfolio } from "./actions";
type Journal = {revision:number;cashCents:number;realizedPLCents:number;positions:{symbol:string;shares:number;costBasisCents:number}[]};
const usd=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
export default async function PortfolioPage({searchParams}:{searchParams:Promise<{outcome?:string}>}) {
    const assertion=await currentIdentity(),access=await openPrivateResearch(assertion,"portfolio");
    const result=access.status==="ok"?await access.request(new URLSearchParams()):access;
    const journal=result.status==="ok"?result.body as Journal:null;
    const valid=journal&&Number.isSafeInteger(journal.revision)&&Number.isSafeInteger(journal.cashCents)&&Number.isSafeInteger(journal.realizedPLCents)&&Array.isArray(journal.positions);
    const write=valid&&(await openPrivateResearch(assertion,"portfolio",true)).status==="ok";
    const outcome=(await searchParams).outcome;
    return <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-3xl font-semibold">Portfolio</h1>
        {!valid ? <p className="my-4">Portfolio unavailable. <a className="underline" href="/account">Sign in</a> and request workspace access.</p>:<>
            <div className="my-4 grid gap-3 sm:grid-cols-2"><div className="rounded border p-4">Cash balance <strong className="block text-xl">{usd(journal.cashCents)}</strong></div><div className="rounded border p-4">FIFO realized P/L <strong className="block text-xl">{usd(journal.realizedPLCents)}</strong></div></div>
            <h2 className="text-xl font-semibold">Open positions</h2>
            <ul className="my-4">{journal.positions.map(p=><li key={p.symbol}>{p.symbol} · {p.shares} shares · {usd(p.costBasisCents)} basis</li>)}</ul>
            {!journal.positions.length&&<p>No positions recorded.</p>}
            <p className="my-3 text-sm">USD whole shares only. Manual research ledger, not a brokerage account or live market valuation.</p>
            {outcome&&<p role="status">{outcome==="ok"?"Transaction recorded.":"Transaction not recorded; check permissions, fields or refresh ledger."}</p>}
            {write&&<form action={recordPortfolio} className="my-4 grid gap-3 rounded border p-4 sm:grid-cols-2">
                <input type="hidden" name="id" value={randomUUID()}/><input type="hidden" name="revision" value={journal.revision}/>
                <label>Transaction<select className="block w-full border p-2" name="type"><option>DEPOSIT</option><option>WITHDRAW</option><option>BUY</option><option>SELL</option></select></label>
                <label>Date<input className="block w-full border p-2" type="date" name="date" required/></label>
                {["amountCents","symbol","shares","priceCents","feeCents"].map(field=><label key={field}>{({amountCents:"Cash amount (cents)",symbol:"Ticker",shares:"Whole shares",priceCents:"Price (cents)",feeCents:"Fee (cents)"} as Record<string,string>)[field]}<input className="block w-full border p-2" name={field} type={field==="symbol"?"text":"number"} min="0" step="1"/></label>)}
                <button className="rounded border p-2" type="submit">Record transaction</button>
            </form>}
        </>}
    </main>;
}
