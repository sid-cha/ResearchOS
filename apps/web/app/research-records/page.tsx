import Link from "next/link";
import { headers } from "next/headers";
import { openPrivateResearch } from "@/services/private-research";

export const dynamic = "force-dynamic";
export const metadata = { title: "Research records | ResearchOS" };

const tabs = ["watchlists", "screens", "alerts"] as const;
type Row = { id: string; name?: string; ruleName?: string; status?: string; symbol?: string; symbols?: string[]; revision: number };

export default async function ResearchRecordsPage({ searchParams: pendingSearchParams }: { searchParams: Promise<{ type?: string | string[] }> }) {
    const searchParams = await pendingSearchParams;
    const type = tabs.find(value => value === searchParams.type) ?? "watchlists";
    const access = await openPrivateResearch((await headers()).get("x-researchos-identity"), "research-records");
    const result = access.status === "ok" ? await access.request(new URLSearchParams({ type })) : access;
    const rows = result.status === "ok" && "body" in result ? (result.body as { rows?: Row[] }).rows : undefined;
    const error = result.status === "sign-in" ? "Sign in through your research workspace." :
        result.status === "forbidden" ? "Your account has no access to these research records." :
        result.status === "missing" ? "This research journal has not been staged." : "Research records are currently unavailable.";
    return <main className="mx-auto min-h-screen max-w-4xl px-6 py-12">
        <Link className="text-sm underline" href="/">ResearchOS</Link>
        <h1 className="my-5 text-3xl font-semibold tracking-tight">Research records</h1>
        <nav className="mb-5 flex flex-wrap gap-4" aria-label="Record type">
            {tabs.map(tab => <a key={tab} className="capitalize underline" aria-current={tab === type ? "page" : undefined}
                href={"/research-records?" + new URLSearchParams({ type: tab })}>{tab}</a>)}
        </nav>
        {Array.isArray(rows) ? rows.length ? <ul className="divide-y divide-gray-500">
            {rows.map(row => <li key={row.id} className="py-3">
                <h2 className="font-medium">{row.name ?? row.ruleName ?? row.id}</h2>
                <p className="text-sm">{[row.symbol ?? row.symbols?.join(", "), row.status, "Revision " + row.revision].filter(Boolean).join(" · ")}</p>
            </li>)}
        </ul> : <p>No {type} saved.</p> : <p role="status">{error}</p>}
    </main>;
}
