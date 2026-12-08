import { openPrivateResearch, type Failure } from "./private-research.ts";

export const statuses = ["OPEN", "IN_REVIEW", "NEEDS_EVIDENCE", "CLOSED"];
export const isCaseId = (id: string) => /^CASE-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

type Entry = {
    id: string; title: string; symbol: string; status: string; priority: string;
    updatedAt: string; revision: number; source?: string;
};
type Case = Entry & {
    summary?: string;
    event: { headline: string; source: string };
    evidence: { id: string; label: string; url?: string; source: string; archive?: { revisionId: string; contentHash: string } }[];
    notes: { id: string; body: string; author: string }[];
};
type History = { revision: number; sha256: string }[];
type Comparison = { from: number; to: number; changedFields: string[]; evidenceAdded: string[] };
type Query = { status: string; search: string; id?: string; revision?: string; compareFrom?: string };
type Success =
    | { status: "ok"; view: "list"; rows: Entry[] }
    | { status: "ok"; view: "detail"; document: Case; history: History; sha256?: string; comparison?: Comparison };

export async function readInvestigations(assertion: string | null, query: Query): Promise<Success | Failure> {
    const { id, revision, status, search, compareFrom } = query;
    if ((id !== undefined && !isCaseId(id)) || (revision !== undefined && (!id || !/^[1-9][0-9]{0,14}$/.test(revision))) ||
        (compareFrom !== undefined && (!id || !/^[1-9][0-9]{0,14}$/.test(compareFrom))) ||
        (status !== "ALL" && !statuses.includes(status)) || search.length > 100) return { status: "missing" };
    const access = await openPrivateResearch(assertion, "investigations");
    if (access.status !== "ok") return access;
    if (!id) {
        const response = await access.request(new URLSearchParams({ status, search }));
        if (response.status !== "ok") return response;
        const { investigations } = response.body as { investigations?: Entry[] };
        return Array.isArray(investigations)
            ? { status: "ok", view: "list", rows: investigations } : { status: "unavailable" };
    }

    const [detail, revisions] = await Promise.all([
        access.request(new URLSearchParams(revision ? { id, revision } : { id })),
        access.request(new URLSearchParams({ id, history: "1" })),
    ]);
    if (detail.status !== "ok") return detail;
    if (revisions.status !== "ok") return revisions;
    const body = detail.body as { investigation?: Case; document?: Case; sha256?: string };
    const { history } = revisions.body as { history?: History };
    const document = revision ? body.document : body.investigation;
    if (document?.id !== id || (revision && document.revision !== Number(revision)) ||
        !Array.isArray(document.evidence) || !Array.isArray(document.notes) || !Array.isArray(history)) {
        return { status: "unavailable" };
    }
    let comparison: Comparison | undefined;
    if (compareFrom !== undefined) {
        if (Number(compareFrom) >= document.revision) return { status: "missing" };
        const response = await access.request(new URLSearchParams({
            id, from: compareFrom, to: String(document.revision),
        }));
        if (response.status !== "ok") return response;
        comparison = (response.body as { comparison?: Comparison }).comparison;
        if (comparison?.from !== Number(compareFrom) || comparison.to !== document.revision ||
            !Array.isArray(comparison.changedFields) || !Array.isArray(comparison.evidenceAdded)) {
            return { status: "unavailable" };
        }
    }
    return { status: "ok", view: "detail", document, history, sha256: body.sha256, comparison };
}
