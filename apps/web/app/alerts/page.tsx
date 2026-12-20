import { currentIdentity } from "@/services/current-identity";
import { openPrivateResearch } from "@/services/private-research";
import { changePulseAlert } from "./pulse-actions";
import { changeOperation } from "../monitoring/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Alerts | ResearchOS" };

type Alert = {
    id: string; ruleName: string; symbol: string; status: string; revision: number; lastTriggeredAt: string;
    evidence: { metricId: string; value: number | boolean | null; threshold: number | boolean | null;
        source: string | null; availableAt: string | null; message: string | null }[];
};

const outcomes: Record<string, string> = {
    ok: "Alert updated.", conflict: "The alert changed. Review its latest evidence before retrying.",
    forbidden: "This account cannot change alerts.", missing: "The alert or investigation is unavailable.",
    invalid: "The alert update was invalid.", unavailable: "The alert update is unavailable.",
};

export default async function AlertsPage({ searchParams: pendingSearchParams }: { searchParams: Promise<{ id?: string; outcome?: string; pulse?:string }> }) {
    const searchParams = await pendingSearchParams;
    const assertion = await currentIdentity();
    const [access, writer,pulseAccess,pulseWriter] = await Promise.all([
        openPrivateResearch(assertion, "research-records"),
        openPrivateResearch(assertion, "research-operations", true),
        openPrivateResearch(assertion,"pulse-alerts"),openPrivateResearch(assertion,"pulse-alerts",true),
    ]);
    const pulse=pulseAccess.status==="ok"?await pulseAccess.request(new URLSearchParams()):pulseAccess;
    const pulseRows=pulse.status==="ok"?pulse.body as {rules:{id:string;source:string;kind:string;channel:string;disabled_at:string|null}[];notifications:{id:string;source:string;title:string;captured_at:string;channel:string;delivery_state:string;acknowledged_at:string|null}[]}:null;
    const result = access.status === "ok" ? await access.request(new URLSearchParams({ type: "alerts" })) : access;
    const rows = result.status === "ok" ? (result.body as { rows: Alert[] }).rows : undefined;
    const selected = rows?.find(row => row.id === searchParams.id);
    const outcome = searchParams.outcome ?? "";

    return <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Alerts</h1>
        <section className="mt-5 rounded border border-gray-500 p-4" aria-label="Event alert rules">
         <h2 className="text-xl font-semibold">Event-driven alerts</h2>
         <p className="text-sm mt-2">Your private rules and notifications. Delivery acceptance does not confirm receipt.</p>
         {searchParams.pulse&&<p role="status" className="mt-2">{outcomes[searchParams.pulse]??"Alert update unavailable."}</p>}
         {!pulseRows?<p className="mt-3">Private event alerts unavailable. Sign in to a configured workspace.</p>:<>
          {pulseWriter.status==="ok"&&<form action={changePulseAlert} className="my-4 flex flex-wrap gap-3 items-end">
            <input type="hidden" name="action" value="create"/>
            <label>Source<select className="block border rounded p-2" name="source">{["ALL","USGS","NASA_EONET","FAA_NAS_STATUS"].map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Trigger<select className="block border rounded p-2" name="kind">{["ANY","FIRST_CAPTURE","REVISION"].map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Delivery<select className="block border rounded p-2" name="channel"><option value="inbox">Inbox only</option><option value="email">Email (opt in)</option><option value="push">Push (opt in)</option></select></label>
            <button className="rounded border px-3 py-2">Create rule</button>
          </form>}
          <p className="text-sm">Email and push require an operator-verified subscription. Messages contain no event or market details; sign in to view evidence.</p>
          <ul className="divide-y divide-gray-500">{pulseRows.rules.filter(r=>!r.disabled_at).map(r=><li key={r.id} className="py-3 flex flex-wrap items-center gap-3"><span>{r.source} · {r.kind} · {r.channel}</span>{pulseWriter.status==="ok"&&<form action={changePulseAlert}><input type="hidden" name="action" value="disable"/><input type="hidden" name="id" value={r.id}/><button className="border rounded px-3 py-1">Disable</button></form>}</li>)}</ul>
          <h3 className="mt-4 font-medium">Notification inbox</h3>
          {pulseRows.notifications.length?<ul className="divide-y divide-gray-500">{pulseRows.notifications.map(n=><li key={n.id} className="py-3 break-words"><b>{n.title}</b><p className="text-sm">{n.source} · {n.captured_at} · {n.channel}: {n.delivery_state}</p>{!n.acknowledged_at&&pulseWriter.status==="ok"&&<form action={changePulseAlert}><input type="hidden" name="action" value="acknowledge"/><input type="hidden" name="id" value={n.id}/><button className="border rounded px-3 py-1">Acknowledge</button></form>}</li>)}</ul>:<p>No matching event notifications.</p>}
        </>}
        </section>
        {Object.hasOwn(outcomes, outcome) && <p className="mt-3" role="status">{outcomes[outcome]}</p>}
        {!rows ? <p className="mt-4">{access.status === "sign-in" ? "Sign in to review alerts." : "Alerts are unavailable for this workspace."}</p> :
            <div className="mt-5 grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <section aria-label="Alert list">
                    {rows.length ? <ul className="divide-y divide-gray-500">
                        {rows.map(row => <li className="py-3" key={row.id}>
                            <a className="font-medium underline" aria-current={row.id === selected?.id ? "page" : undefined}
                                href={"/alerts?" + new URLSearchParams({ id: row.id })}>{row.ruleName}</a>
                            <p className="text-sm">{row.symbol} · {row.status}</p>
                        </li>)}
                    </ul> : <p>No alerts recorded.</p>}
                </section>
                {selected && <section className="order-first min-w-0 rounded border border-gray-500 p-4 md:order-none">
                    <h2 className="text-xl font-semibold">{selected.ruleName}</h2>
                    <p className="my-2 text-sm">{selected.symbol} · {selected.status} · {selected.lastTriggeredAt}</p>
                    <h3 className="mt-4 font-semibold">Trigger evidence</h3>
                    <ul className="divide-y divide-gray-500">
                        {selected.evidence.map((row, index) => <li key={row.metricId + index} className="break-words py-3 text-sm">
                            <p>{row.metricId} · Observed {String(row.value ?? "unavailable")} · Threshold {String(row.threshold ?? "unavailable")}</p>
                            <p>{row.source ?? "Source unavailable"} · {row.availableAt ?? "Availability unknown"}</p>
                            {row.message && <p>{row.message}</p>}
                        </li>)}
                    </ul>
                    {writer.status === "ok" && <div className="mt-4 flex flex-wrap gap-2">
                        {([
                            ...(selected.status === "active" ? [["acknowledge", "Acknowledge"]] : []),
                            ...(selected.status !== "resolved" ? [["resolve", "Resolve"]] : []),
                            ["open-case", "Open investigation"],
                        ]).map(([operation, label]) => <form key={operation} action={changeOperation}>
                            <input type="hidden" name="operation" value={operation} />
                            <input type="hidden" name="id" value={selected.id} />
                            <input type="hidden" name="revision" value={selected.revision} />
                            <button className="rounded border border-current px-3 py-2 text-sm">{label}</button>
                        </form>)}
                    </div>}
                </section>}
            </div>}
    </main>;
}
