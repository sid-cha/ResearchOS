import { loadReplay, workstationLink } from "@/services/market-lab";

export const dynamic = "force-dynamic";
export const metadata = { title: "MarketLab | ResearchOS" };

type Search = { sequence?: string; side?: string; quantity?: string; fee?: string };

export default async function MarketLab({ searchParams: pendingSearchParams }: { searchParams: Promise<Search> }) {
    const searchParams = await pendingSearchParams;
    const attempted = searchParams.sequence !== undefined;
    const request = { sequence: searchParams.sequence ?? "11", side: searchParams.side ?? "buy",
        quantity: searchParams.quantity ?? "10", fee: searchParams.fee ?? "0" };
    const report = attempted && Object.values(request).every(value => typeof value === "string") ? await loadReplay(request) : null;
    const replay = workstationLink("/quant-lab.html#mbo-replay");
    const strategy = workstationLink("/quant-lab.html#strategy");
    return <main className="mx-auto max-w-4xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">MarketLab</h1>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <section className="rounded border border-gray-500 p-4">
                <h2 className="text-xl font-semibold">Replay and execution</h2>
                <p className="my-3 text-sm">Inspect the book, model hypothetical orders, and export the replay evidence.</p>
                {replay ? <a className="underline" href={replay}>Open Order Book Replay in TradeScope</a> :
                    <p className="text-sm">The TradeScope workstation link is unavailable.</p>}
            </section>
            <section className="rounded border border-gray-500 p-4">
                <h2 className="text-xl font-semibold">Quant Workbench</h2>
                <ul className="mt-3 space-y-3">
                    {strategy && <li><a className="underline" href={strategy}>Run a strategy study in TradeScope</a></li>}
                    <li><a className="underline" href="/saved-studies">Open and compare saved studies</a></li>
                    <li><a className="underline" href="/research-runs">Review registered runs and evidence</a></li>
                </ul>
            </section>
        </div>
        {replay && <section className="mt-6 rounded border border-gray-500 p-4">
            <h2 className="text-xl font-semibold">Synthetic book replay</h2>
            <form className="my-4 flex flex-wrap items-end gap-3">
                <label className="grid gap-1 text-sm">Sequence
                    <input className="w-28 rounded border border-gray-500 bg-transparent p-2" name="sequence"
                        type="number" min="1" max="1000000000" defaultValue={request.sequence} required />
                </label>
                <label className="grid gap-1 text-sm">Side
                    <select className="rounded border border-gray-500 bg-transparent p-2" name="side" defaultValue={request.side}>
                        <option value="buy">Buy</option><option value="sell">Sell</option>
                    </select>
                </label>
                <label className="grid gap-1 text-sm">Shares
                    <input className="w-24 rounded border border-gray-500 bg-transparent p-2" name="quantity"
                        type="number" min="1" max="1000000" defaultValue={request.quantity} required />
                </label>
                <label className="grid gap-1 text-sm">Fee (bps)
                    <input className="w-24 rounded border border-gray-500 bg-transparent p-2" name="fee"
                        type="number" min="0" max="10000" defaultValue={request.fee} required />
                </label>
                <button className="rounded border border-current px-4 py-2 text-sm">Replay</button>
            </form>
            {report ? <div className="space-y-3">
                <p>{report.metrics.quoteStatus} · Spread {report.metrics.spreadTicks ?? "unavailable"} ticks · Sequence {report.book.sequence}</p>
                {report.simulation && <p>Hypothetical shares filled: {report.simulation.filledQuantity} · Fee: {report.simulation.feeTicks} ticks</p>}
                <div className="grid gap-4 sm:grid-cols-2">
                    {(["bids", "asks"] as const).map(side => <section key={side}>
                        <h3 className="font-semibold capitalize">{side}</h3>
                        <ul>{report.book[side].slice(0, 5).map(level =>
                            <li key={level.priceTicks}>{level.priceTicks} ticks · {level.quantity} shares</li>)}</ul>
                    </section>)}
                </div>
                <a className="inline-block underline" download={"synthetic-replay-" + report.book.sequence + ".json"}
                    href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(report))}>Download replay evidence</a>
            </div> : attempted && <p role="status">Replay unavailable. Check the sequence and workstation availability.</p>}
        </section>}
    </main>;
}
