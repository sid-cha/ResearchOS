import { currentIdentity } from "@/services/current-identity";
import { openPrivateResearch } from "@/services/private-research";

export const dynamic = "force-dynamic";
export const metadata = { title: "Evidence | ResearchOS" };

type Evidence = {
    caseId: string; caseRevision: number; caseTitle: string; ordinal: number;
    availableAt: string; symbol: string; fingerprint: string;
    item: { label: string; source: string; archive?: { revisionId: string; contentHash: string } };
};

export default async function EvidencePage({ searchParams: pendingSearchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const searchParams = await pendingSearchParams;
    const fields = ["asOf", "symbol", "source", "eventId", "caseFilter"] as const;
    const query = new URLSearchParams();
    for (const field of fields) {
        const value = searchParams[field];
        if (typeof value === "string" && value.trim()) query.set(field, value.trim());
    }
    const caseFilter = query.get("caseFilter");
    const access = await openPrivateResearch(await currentIdentity(), "investigation-evidence");
    const attempted = query.has("asOf");
    const result = attempted && access.status === "ok" ? await access.request(query) : access;
    const data = "body" in result ? result.body as { evidence?: Evidence[]; truncated?: boolean } : undefined;
    const rows = Array.isArray(data?.evidence) ? data.evidence : [];
    const message = access.status === "sign-in" ? "Sign in through your research workspace to search evidence." :
        access.status === "forbidden" ? "Your account has no evidence workspace." :
        result.status !== "ok" ? "Evidence search is unavailable. Check the cutoff and try again." :
        attempted && !rows.length ? "No evidence matches this cutoff." : "";
    return <main className="mx-auto min-h-screen max-w-4xl px-6 py-12">
        {caseFilter && <a className="text-sm underline" href={"/investigations?" + new URLSearchParams({ id: caseFilter })}>Back to investigation</a>}
        <h1 className="my-5 text-3xl font-semibold tracking-tight">Evidence archive</h1>
        {access.status === "ok" && <form className="mb-6 grid gap-3 sm:grid-cols-2" action="/evidence">
            {caseFilter && <input type="hidden" name="caseFilter" value={caseFilter} />}
            {([
                ["asOf", "As of (UTC)", "2026-12-08T14:30:00Z"],
                ["symbol", "Instrument symbol", "AAPL"],
                ["source", "Source", "SEC_EDGAR"],
                ["eventId", "Event ID", ""],
            ] as const).map(([field, label, placeholder]) => <label key={field} className="grid gap-1 text-sm">
                {label}
                <input className="rounded border border-gray-500 bg-transparent p-2" name={field}
                    required={field === "asOf"} maxLength={160} placeholder={placeholder}
                    defaultValue={query.get(field) ?? ""} />
            </label>)}
            <button className="justify-self-start rounded border border-current px-4 py-2 text-sm">Search evidence</button>
        </form>}
        {message && <p role="status">{message}</p>}
        {data?.truncated && <p className="mb-4 text-sm">Showing the first 50 matches. Narrow the filters to see others.</p>}
        <ul className="divide-y divide-gray-500">
            {rows.map(row => <li key={row.fingerprint + ":" + row.ordinal} className="space-y-1 py-4">
                <h2 className="font-semibold">{row.item.label}</h2>
                <p className="text-sm">{row.symbol} · {row.item.source} · Available {row.availableAt}</p>
                <a className="text-sm underline" href={"/investigations?" + new URLSearchParams({
                    id: row.caseId, revision: String(row.caseRevision),
                })}>{row.caseTitle} · Revision {row.caseRevision}</a>
                {row.item.archive && <p className="break-all text-sm">Source revision {row.item.archive.revisionId} · {row.item.archive.contentHash}</p>}
            </li>)}
        </ul>
    </main>;
}
