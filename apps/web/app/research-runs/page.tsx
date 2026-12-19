import Link from "next/link";
import { headers } from "next/headers";
import { openPrivateResearch } from "@/services/private-research";

export const dynamic = "force-dynamic";
export const metadata = { title: "Research runs | ResearchOS" };

type Run = { id: string; name: string; kind: string; asOf: string; methodVersion: string; inputSha256: string;
    evidence: { caseId: string; caseRevision: number; fingerprint: string }[] };
type Detail = { run?: Run; runs?: Run[]; review?: { status: string; reviewId: string;
    checks: { fingerprint: string; integrity: boolean; availableAtCutoff: boolean }[] };
    decisions?: { sha256: string; disposition: string; note: string }[] };

export default async function ResearchRunsPage({ searchParams: pendingSearchParams }: { searchParams: Promise<{ id?: string | string[]; caseFilter?: string }> }) {
    const searchParams = await pendingSearchParams;
    const access = await openPrivateResearch((await headers()).get("x-researchos-identity"), "research-runs");
    const id = searchParams.id;
    const caseFilter = typeof searchParams.caseFilter === "string" && /^CASE-[a-f0-9-]{36}$/.test(searchParams.caseFilter)
        ? searchParams.caseFilter : undefined;
    const result = access.status !== "ok" ? access :
        id === undefined ? await access.request(new URLSearchParams(caseFilter ? { caseFilter } : {})) :
        typeof id === "string" && /^[a-f0-9]{64}$/.test(id)
            ? await access.request(new URLSearchParams({ id })) : { status: "missing" };
    const detail = result.status === "ok" && "body" in result ? result.body as Detail : undefined;

    return <main className="mx-auto min-h-screen max-w-4xl px-6 py-12">
        <nav className="flex gap-4 text-sm underline">
            <Link href="/">ResearchOS</Link>
            {id && <a href={caseFilter ? "/research-runs?" + new URLSearchParams({ caseFilter }) : "/research-runs"}>Back to runs</a>}
            {caseFilter && <a href={"/investigations?" + new URLSearchParams({ id: caseFilter })}>Back to investigation</a>}
        </nav>
        <h1 className="my-5 text-3xl font-semibold tracking-tight">{detail?.run?.name ?? "Research runs"}</h1>
        {detail?.run ? <article className="space-y-6">
            <div>
                <p>{detail.run.kind} · {detail.run.methodVersion} · As of {detail.run.asOf}</p>
                <p className="break-all text-sm">Input fingerprint {detail.run.inputSha256}</p>
            </div>
            <section>
                <h2 className="text-xl font-semibold">Evidence review</h2>
                <p>{detail.review?.status.replaceAll("-", " ")}</p>
                <ul className="mt-3 space-y-2">
                    {detail.run.evidence.map(link => {
                        const check = detail.review?.checks.find(row => row.fingerprint === link.fingerprint);
                        return <li key={link.fingerprint}>
                            <a className="underline" href={"/investigations?" + new URLSearchParams({
                                id: link.caseId, revision: String(link.caseRevision),
                            })}>Case {link.caseId}, revision {link.caseRevision}</a>
                            <p className="text-sm">{!check?.integrity ? "Integrity check unavailable" :
                                check.availableAtCutoff ? "Available at cutoff" : "Evidence arrived after cutoff"}</p>
                        </li>;
                    })}
                </ul>
            </section>
            <section>
                <h2 className="text-xl font-semibold">Human decisions</h2>
                {detail.decisions?.length ? <ul className="mt-2 space-y-2">
                    {detail.decisions.map(row => <li key={row.sha256}>
                        <strong>{row.disposition.replaceAll("-", " ")}</strong>
                        <p className="whitespace-pre-wrap">{row.note}</p>
                    </li>)}
                </ul> : <p>No human decision recorded.</p>}
            </section>
        </article> : detail?.runs?.length ? <ul className="divide-y divide-gray-500">
            {detail.runs.map(run => <li className="py-3" key={run.id}>
                <a className="font-medium underline" href={"/research-runs?" + new URLSearchParams({ id: run.id, ...(caseFilter ? { caseFilter } : {}) })}>{run.name}</a>
                <p className="text-sm">{run.kind} · {run.asOf}</p>
            </li>)}
        </ul> : <p role="status">{detail ? "No registered runs." :
            result.status === "sign-in" ? "Sign in through your research workspace." :
            result.status === "forbidden" ? "Your account has no access to these runs." : "Research runs are unavailable."}</p>}
    </main>;
}
