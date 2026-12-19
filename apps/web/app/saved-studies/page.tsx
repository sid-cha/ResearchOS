import Link from "next/link";
import { headers } from "next/headers";
import { isStudyId, readSavedStudies, type SavedStudy } from "@/services/saved-studies";

export const dynamic = "force-dynamic";
export const metadata = { title: "Saved studies | ResearchOS" };

const messages = {
    conflict: "The record changed. Reopen the latest revision.",
    invalid: "The request was invalid.",
    "sign-in": "Sign in through your research workspace to view saved studies.",
    forbidden: "Your account does not have access to this study workspace.",
    missing: "This study is unavailable in your workspace.",
    unavailable: "Saved studies are currently unavailable.",
};

function studyFacts(study: SavedStudy) {
    const report = study.report;
    const net = report.net as { totalReturn?: number } | undefined;
    const result = study.mode === "stress" ? report.portfolioReturn : net?.totalReturn;
    return [
        ["Saved", new Date(study.savedAt).toUTCString()],
        ["Method", report.methodVersion],
        [study.mode === "stress" ? "Portfolio return" : "Net total return",
            typeof result === "number" && Number.isFinite(result)
                ? new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 }).format(result)
                : null],
        ["Input fingerprint", report.inputSha256],
    ] as const;
}

function StudyFacts({ study }: { study: SavedStudy }) {
    return <dl className="space-y-3">
        {studyFacts(study).map(([label, value]) => (
            <div key={label}>
                <dt className="text-sm font-medium">{label}</dt>
                <dd className="break-all text-sm">{typeof value === "string" ? value : "Unavailable"}</dd>
            </div>
        ))}
    </dl>;
}

export default async function SavedStudiesPage({ searchParams: pendingSearchParams }: { searchParams: Promise<{ mode?: string | string[]; id?: string | string[]; compare?: string | string[] }> }) {
    const searchParams = await pendingSearchParams;
    const mode = searchParams.mode === "stress" ? "stress" : "strategy";
    const id = searchParams.id;
    const selected = searchParams.compare;
    const compare = Array.isArray(selected) && selected.length === 2 &&
        selected.every(isStudyId) && selected[0] !== selected[1] && id === undefined
        ? [selected[0], selected[1]] as [string, string] : undefined;
    const invalidComparison = selected !== undefined && !compare;
    const result = id !== undefined && (typeof id !== "string" || !isStudyId(id))
        ? { status: "missing" as const }
        : invalidComparison ? { status: "missing" as const } :
            await readSavedStudies((await headers()).get("x-researchos-identity"), { mode, id, compare });
    const activeLink = "border-b-2 border-current pb-1 font-semibold";
    const study = result.status === "ok" ? result.study : undefined;

    return (
        <main className="mx-auto min-h-screen max-w-4xl px-6 py-12">
            <Link href="/" className="text-sm underline underline-offset-4">ResearchOS</Link>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight">Saved studies</h1>
            <nav aria-label="Study type" className="my-6 flex gap-6 border-b border-gray-500 pb-2">
                <a href="/saved-studies?mode=strategy" aria-current={mode === "strategy" ? "page" : undefined}
                    className={mode === "strategy" ? activeLink : ""}>Strategy</a>
                <a href="/saved-studies?mode=stress" aria-current={mode === "stress" ? "page" : undefined}
                    className={mode === "stress" ? activeLink : ""}>Stress</a>
            </nav>
            {invalidComparison ? (
                <p>Select two distinct studies. <a href={`/saved-studies?mode=${mode}`} className="underline">Back to studies</a></p>
            ) : result.status !== "ok" ? <p>{messages[result.status]}</p> : result.comparison ? (
                <>
                    <a href={`/saved-studies?mode=${mode}`} className="text-sm underline">Back to studies</a>
                    <h2 className="my-4 text-xl font-semibold">Study comparison</h2>
                    <p className="mb-4 text-sm">Check the method and input fingerprints before comparing results.</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                        {result.comparison.map(run => (
                            <section key={run.id} className="space-y-4 rounded border border-gray-500 p-4">
                                <h3 className="font-semibold">
                                    <a className="underline" href={`/saved-studies?mode=${mode}&id=${run.id}`}>{run.name}</a>
                                </h3>
                                <StudyFacts study={run} />
                            </section>
                        ))}
                    </div>
                </>
            ) : study ? (
                <article className="space-y-4">
                    <a href={`/saved-studies?mode=${mode}`} className="text-sm underline">Back to studies</a>
                    <h2 className="text-xl font-semibold">{study.name}</h2>
                    <StudyFacts study={study} />
                    <details className="rounded border border-gray-500 p-4">
                        <summary className="cursor-pointer">Full research report</summary>
                        <pre className="mt-4 overflow-auto whitespace-pre-wrap break-all text-xs">
                            {JSON.stringify(study.report, null, 2)}
                        </pre>
                    </details>
                </article>
            ) : result.runs?.length ? (
                <form>
                    <input type="hidden" name="mode" value={mode} />
                    {result.runs.length >= 2 && <button className="rounded border border-current px-3 py-2" type="submit">
                        Compare two selected studies
                    </button>}
                    <ul className="divide-y divide-gray-500">
                        {result.runs.map(run => (
                            <li key={run.id} className="flex flex-wrap items-baseline justify-between gap-2 py-4">
                                <div>
                                    {(result.runs?.length ?? 0) >= 2 && <input className="mr-3" type="checkbox" name="compare"
                                        value={run.id} aria-label={`Select ${run.name} for comparison`} />}
                                    <a className="font-medium underline underline-offset-4"
                                        href={`/saved-studies?mode=${mode}&id=${encodeURIComponent(run.id)}`}>{run.name}</a>
                                    {run.source && <p className="mt-1 text-sm">{run.source}</p>}
                                </div>
                                <time className="text-sm" dateTime={run.savedAt}>{new Date(run.savedAt).toUTCString()}</time>
                            </li>
                        ))}
                    </ul>
                </form>
            ) : <p>No saved {mode} studies.</p>}
        </main>
    );
}
