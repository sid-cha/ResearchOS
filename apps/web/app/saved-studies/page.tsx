import { headers } from "next/headers";
import { isStudyId, readSavedStudies } from "@/services/saved-studies";

export const dynamic = "force-dynamic";
export const metadata = { title: "Saved studies | ResearchOS" };

const messages = {
    "sign-in": "Sign in through your research workspace to view saved studies.",
    forbidden: "Your account does not have access to this study workspace.",
    missing: "This study is unavailable in your workspace.",
    unavailable: "Saved studies are currently unavailable.",
};

export default async function SavedStudiesPage({
    searchParams,
}: { searchParams: { mode?: string | string[]; id?: string | string[] } }) {
    const mode = searchParams.mode === "stress" ? "stress" : "strategy";
    const id = searchParams.id;
    const result = id !== undefined && (typeof id !== "string" || !isStudyId(id))
        ? { status: "missing" as const }
        : await readSavedStudies(headers().get("x-researchos-identity"), { mode, id });
    const activeLink = "border-b-2 border-current pb-1 font-semibold";
    const study = result.status === "ok" ? result.study : undefined;

    return (
        <main className="mx-auto min-h-screen max-w-4xl px-6 py-12">
            <a href="/" className="text-sm underline underline-offset-4">ResearchOS</a>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight">Saved studies</h1>
            <nav aria-label="Study type" className="my-6 flex gap-6 border-b border-gray-500 pb-2">
                <a href="/saved-studies?mode=strategy" aria-current={mode === "strategy" ? "page" : undefined}
                    className={mode === "strategy" ? activeLink : ""}>Strategy</a>
                <a href="/saved-studies?mode=stress" aria-current={mode === "stress" ? "page" : undefined}
                    className={mode === "stress" ? activeLink : ""}>Stress</a>
            </nav>
            {result.status !== "ok" ? <p>{messages[result.status]}</p> : study ? (
                <article className="space-y-4">
                    <a href={`/saved-studies?mode=${mode}`} className="text-sm underline">Back to studies</a>
                    <h2 className="text-xl font-semibold">{study.name}</h2>
                    <time dateTime={study.savedAt}>{new Date(study.savedAt).toUTCString()}</time>
                    <details className="rounded border border-gray-500 p-4">
                        <summary className="cursor-pointer">Full research report</summary>
                        <pre className="mt-4 overflow-auto whitespace-pre-wrap break-all text-xs">
                            {JSON.stringify(study.report, null, 2)}
                        </pre>
                    </details>
                </article>
            ) : result.runs?.length ? (
                <ul className="divide-y divide-gray-500">
                    {result.runs.map(run => (
                        <li key={run.id} className="flex flex-wrap items-baseline justify-between gap-2 py-4">
                            <div>
                                <a className="font-medium underline underline-offset-4"
                                    href={`/saved-studies?mode=${mode}&id=${encodeURIComponent(run.id)}`}>{run.name}</a>
                                {run.source && <p className="mt-1 text-sm">{run.source}</p>}
                            </div>
                            <time className="text-sm" dateTime={run.savedAt}>{new Date(run.savedAt).toUTCString()}</time>
                        </li>
                    ))}
                </ul>
            ) : <p>No saved {mode} studies.</p>}
        </main>
    );
}
