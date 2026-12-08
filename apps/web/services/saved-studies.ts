import { openPrivateResearch, type Failure } from "./private-research.ts";

export const isStudyId = (id: string) =>
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id);

export type StudyMode = "strategy" | "stress";
export type StudySummary = {
    id: string;
    mode: StudyMode;
    name: string;
    savedAt: string;
    source?: string;
    hash?: string;
    result?: number;
};
export type SavedStudy = StudySummary & { report: Record<string, unknown> };
export async function readSavedStudies(
    assertion: string | null,
    selection: { mode: StudyMode; id?: string; compare?: [string, string] },
): Promise<Failure | { status: "ok"; runs?: StudySummary[]; study?: SavedStudy; comparison?: [SavedStudy, SavedStudy] }> {
    const access = await openPrivateResearch(assertion, "saved-studies");
    if (access.status !== "ok") return access;
    const request = async (id?: string) => {
        const response = await access.request(new URLSearchParams(id ? { id } : { mode: selection.mode }));
        if (response.status !== "ok") return response;
        const body = response.body as { study?: SavedStudy; runs?: StudySummary[] };
        if (id && body.study?.id === id && body.study.report) return { status: "ok" as const, study: body.study };
        if (!id && Array.isArray(body.runs)) return { status: "ok" as const, runs: body.runs };
        return { status: "unavailable" as const };
    };
    if (selection.compare) {
        const [left, right] = await Promise.all(selection.compare.map(id => request(id)));
        if (left.status !== "ok") return left;
        if (right.status !== "ok") return right;
        if (left.study?.mode !== selection.mode || right.study?.mode !== selection.mode) {
            return { status: "missing" };
        }
        return { status: "ok", comparison: [left.study, right.study] };
    }
    return await request(selection.id);
}
