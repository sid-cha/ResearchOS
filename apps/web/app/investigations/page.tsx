import Link from "next/link";
import { editInvestigation } from "./actions";
import { openPrivateResearch } from "@/services/private-research";
import { headers } from "next/headers";
import { readInvestigations, statuses } from "@/services/investigations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Investigations | ResearchOS" };

const messages = {
    conflict: "The record changed. Reopen the latest revision.",
    invalid: "The request was invalid.",
    "sign-in": "Sign in through your research workspace to view investigations.",
    forbidden: "Your account does not have access to this investigation workspace.",
    missing: "This investigation or revision is unavailable in your workspace.",
    unavailable: "Investigations are currently unavailable.",
};
const label = (value: string) => value.toLowerCase().replaceAll("_", " ");
const caseLink = (id: string, revision?: number) =>
    "/investigations?" + new URLSearchParams(revision ? { id, revision: String(revision) } : { id });
const sourceLink = (value?: string) => {
    try {
        const url = new URL(value ?? "");
        return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
    } catch { return undefined; }
};

export default async function InvestigationsPage({ searchParams: pendingSearchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const searchParams = await pendingSearchParams;
    const { id, revision, compareFrom, status = "ALL", search = "" } = searchParams;
    const result = typeof status !== "string" || typeof search !== "string" ||
        Array.isArray(id) || Array.isArray(revision) || Array.isArray(compareFrom) ? { status: "missing" as const } :
        await readInvestigations((await headers()).get("x-researchos-identity"), { id, revision, status, search, compareFrom });
    const document = result.status === "ok" && result.view === "detail" ? result.document : undefined;

    const editable = document && !revision &&
        (await openPrivateResearch((await headers()).get("x-researchos-identity"), "investigation-edit")).status === "ok";
    const editStatus = typeof searchParams.edit === "string" ? searchParams.edit : "";
    const fieldClass = "rounded border border-gray-500 bg-transparent p-2";
    const editKeys = document && <>
        <input type="hidden" name="id" value={document.id} />
        <input type="hidden" name="expectedRevision" value={document.revision} />
    </>;

    return <main className="mx-auto min-h-screen max-w-4xl px-6 py-12">
        <nav aria-label="Research navigation" className="mb-6 flex gap-4 text-sm underline underline-offset-4">
            <Link href="/">ResearchOS</Link>
            {id && <a href="/investigations">All investigations</a>}
            {typeof searchParams.alert === "string" && /^ALERT-[a-f0-9-]{36}$/.test(searchParams.alert) &&
                <a href={"/alerts?" + new URLSearchParams({ id: searchParams.alert })}>Back to alert</a>}
        </nav>
        <h1 className="mb-5 text-3xl font-semibold tracking-tight">{document?.title ?? "Investigations"}</h1>
        {result.status !== "ok" ? <p>{messages[result.status]}</p> : result.view === "list" ? (
            <>
                <form className="mb-5 flex flex-wrap items-end gap-3">
                    <label className="flex flex-col text-sm">Search
                        <input className="rounded border border-gray-500 bg-transparent p-2" name="search"
                            maxLength={100} defaultValue={typeof search === "string" ? search : ""} />
                    </label>
                    <label className="flex flex-col text-sm">Status
                        <select className="rounded border border-gray-500 bg-transparent p-2" name="status"
                            defaultValue={typeof status === "string" ? status : "ALL"}>
                            <option value="ALL">All statuses</option>
                            {statuses.map(value => <option value={value} key={value}>{label(value)}</option>)}
                        </select>
                    </label>
                    <button className="rounded border border-current px-4 py-2 text-sm">Apply filters</button>
                </form>
                {result.rows.length ? <ul className="divide-y divide-gray-500">
                    {result.rows.map(row => <li key={row.id} className="py-3">
                        <a className="font-medium underline underline-offset-4" href={caseLink(row.id)}>{row.title}</a>
                        <p className="mt-1 text-sm">{row.symbol} · {label(row.status)} · {row.source}</p>
                    </li>)}
                </ul> : <p>No matching investigations.</p>}
            </>
        ) : (
            <article className="space-y-6">
                <div>
                    <p>{result.document.symbol} · {label(result.document.status)} · Revision {result.document.revision}</p>
                    <p className="text-sm">{result.document.event.source} · {result.document.event.headline}</p>
                    {result.sha256 && <p className="break-all text-sm">SHA-256 {result.sha256}</p>}
                    {revision && <a className="underline" href={caseLink(result.document.id)}>Current revision</a>}
                </div>
                {editStatus === "ok" && <p role="status">Investigation saved.</p>}
                {editStatus in messages && Object.hasOwn(messages, editStatus) &&
                    <p role="status">{messages[editStatus as keyof typeof messages]}</p>}
                {editable && document && <details className="rounded border border-gray-500 p-4">
                    <summary className="cursor-pointer font-medium">Edit investigation</summary>
                    <div className="mt-4 space-y-6">
                        <form action={editInvestigation} className="grid gap-3">
                            {editKeys}
                            <input type="hidden" name="operation" value="update" />
                            <label className="grid gap-1">Status
                                <select className={fieldClass} name="status" defaultValue={document.status}>
                                    {statuses.map(value => <option value={value} key={value}>{label(value)}</option>)}
                                </select>
                            </label>
                            <label className="grid gap-1">Priority
                                <select className={fieldClass} name="priority" defaultValue={document.priority}>
                                    {["LOW", "MEDIUM", "HIGH"].map(value => <option value={value} key={value}>{label(value)}</option>)}
                                </select>
                            </label>
                            <label className="grid gap-1">Assessment
                                <textarea className={fieldClass} name="summary" maxLength={4000} defaultValue={document.summary} />
                            </label>
                            <button className="justify-self-start rounded border border-current px-3 py-2" type="submit">Save assessment</button>
                        </form>
                        <form action={editInvestigation} className="grid gap-3">
                            {editKeys}
                            <input type="hidden" name="operation" value="note" />
                            <label className="grid gap-1">Analyst note
                                <textarea className={fieldClass} name="body" maxLength={5000} required />
                            </label>
                            <button className="justify-self-start rounded border border-current px-3 py-2" type="submit">Add note</button>
                        </form>
                        <form action={editInvestigation} className="grid gap-3">
                            {editKeys}
                            <input type="hidden" name="operation" value="evidence" />
                            <label className="grid gap-1">Evidence label
                                <input className={fieldClass} name="label" maxLength={220} required />
                            </label>
                            <label className="grid gap-1">Source URL
                                <input className={fieldClass} name="url" type="url" maxLength={2048} required />
                            </label>
                            <button className="justify-self-start rounded border border-current px-3 py-2" type="submit">Attach evidence</button>
                        </form>
                    </div>
                </details>}
                <div className="flex flex-wrap gap-4 text-sm underline">
                    <a href={"/evidence?" + new URLSearchParams({
                        caseFilter: result.document.id, asOf: result.document.updatedAt,
                    })}>Find this case’s evidence</a>
                    <a href={"/research-runs?" + new URLSearchParams({ caseFilter: result.document.id })}>Related research runs</a>
                </div>
                {result.document.summary && <p className="whitespace-pre-wrap">{result.document.summary}</p>}
                <section>
                    <h2 className="mb-2 text-xl font-semibold">Evidence</h2>
                    {result.document.evidence.length ? <ul className="space-y-3">
                        {result.document.evidence.map(item => {
                            const href = sourceLink(item.url);
                            return <li key={item.id}>
                                {href ? <a className="underline" href={href} rel="noreferrer">{item.label}</a> : item.label}
                                <p className="text-sm">{item.source}</p>
                                {item.archive && <p className="break-all text-sm">{item.archive.revisionId} · {item.archive.contentHash}</p>}
                            </li>;
                        })}
                    </ul> : <p>No evidence attached.</p>}
                </section>
                <section>
                    <h2 className="mb-2 text-xl font-semibold">Analyst notes</h2>
                    {result.document.notes.length ? <ul className="space-y-3">
                        {result.document.notes.map(note => <li key={note.id} className="whitespace-pre-wrap">
                            <strong>{note.author}</strong><p>{note.body}</p>
                        </li>)}
                    </ul> : <p>No analyst notes.</p>}
                </section>
                {result.history.some(item => item.revision < result.document.revision) && <section>
                    <h2 className="mb-2 text-xl font-semibold">Compare revisions</h2>
                    <form className="flex flex-wrap items-end gap-3">
                        <input type="hidden" name="id" value={result.document.id} />
                        <input type="hidden" name="revision" value={result.document.revision} />
                        <label className="flex flex-col text-sm">Earlier revision
                            <select name="compareFrom" defaultValue={typeof compareFrom === "string" ? compareFrom : undefined}
                                className="rounded border border-gray-500 bg-transparent p-2">
                                {result.history.filter(item => item.revision < result.document.revision).map(item =>
                                    <option key={item.revision} value={item.revision}>Revision {item.revision}</option>)}
                            </select>
                        </label>
                        <button className="rounded border border-current px-4 py-2 text-sm">Compare</button>
                    </form>
                    {result.comparison && <div className="mt-3 space-y-1 text-sm">
                        <p>Revision {result.comparison.from} to {result.comparison.to}</p>
                        <p>Changed fields: {result.comparison.changedFields.map(label).join(", ") || "None"}</p>
                        <p>Evidence added: {result.comparison.evidenceAdded.length}</p>
                    </div>}
                </section>}
                <section>
                    <h2 className="mb-2 text-xl font-semibold">Revision history</h2>
                    <ul className="space-y-2">
                        {result.history.map(item => <li key={item.revision} className="break-all text-sm">
                            <a className="mr-2 underline" href={caseLink(result.document.id, item.revision)}>Revision {item.revision}</a>
                            {item.sha256}
                        </li>)}
                    </ul>
                </section>
            </article>
        )}
    </main>;
}
