import { createRemoteJWKSet, jwtVerify } from "jose";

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
type Failure = { status: "sign-in" | "forbidden" | "missing" | "unavailable" };

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export async function readSavedStudies(
    assertion: string | null,
    selection: { mode: StudyMode; id?: string; compare?: [string, string] },
): Promise<Failure | { status: "ok"; runs?: StudySummary[]; study?: SavedStudy; comparison?: [SavedStudy, SavedStudy] }> {
    const { STUDY_IDENTITY_ISSUER, STUDY_IDENTITY_AUDIENCE, STUDY_IDENTITY_JWKS_URL,
        STUDY_SUBJECT_CREDENTIALS, STUDY_API_ORIGIN } = process.env;
    if (!STUDY_IDENTITY_ISSUER || !STUDY_IDENTITY_AUDIENCE || !STUDY_IDENTITY_JWKS_URL ||
        !STUDY_SUBJECT_CREDENTIALS || !STUDY_API_ORIGIN) {
        return { status: "unavailable" };
    }
    if (!assertion || assertion.length > 8192) return { status: "sign-in" };

    try {
        const keys = new URL(STUDY_IDENTITY_JWKS_URL);
        const origin = new URL(STUDY_API_ORIGIN);
        if (keys.protocol !== "https:" || keys.username || keys.password ||
            new URL(STUDY_IDENTITY_ISSUER).protocol !== "https:" ||
            !(origin.protocol === "https:" ||
                (origin.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(origin.hostname))) ||
            origin.username || origin.password || new URL("/", origin).href !== origin.href) {
            return { status: "unavailable" };
        }

        jwks ??= createRemoteJWKSet(keys);
        let subject: string;
        try {
            const { payload } = await jwtVerify(assertion, jwks, {
                issuer: STUDY_IDENTITY_ISSUER,
                audience: STUDY_IDENTITY_AUDIENCE,
                algorithms: ["RS256"],
                requiredClaims: ["sub", "exp"],
            });
            if (typeof payload.sub !== "string" || !payload.sub) return { status: "sign-in" };
            subject = payload.sub;
        } catch {
            return { status: "sign-in" };
        }

        const credentials = JSON.parse(STUDY_SUBJECT_CREDENTIALS);
        const credential = credentials && Object.hasOwn(credentials, subject) ? credentials[subject] : null;
        if (typeof credential !== "string" || !/^[A-Za-z0-9_-]{43,128}$/.test(credential)) {
            return { status: "forbidden" };
        }
        const request = async (id?: string) => {
            const url = new URL("/api/private-research/saved-studies", origin);
            if (id) url.searchParams.set("id", id);
            else url.searchParams.set("mode", selection.mode);
            const response = await fetch(url, {
                headers: { authorization: "Bearer " + credential },
                cache: "no-store",
                redirect: "error",
                signal: AbortSignal.timeout(7000),
            });
            if (response.status === 404) return { status: "missing" as const };
            if (response.status === 401 || response.status === 403) return { status: "forbidden" as const };
            if (!response.ok) return { status: "unavailable" as const };
            const body = await response.json();
            if (body?.schemaVersion !== 1) return { status: "unavailable" as const };
            if (id && body.study?.id === id && body.study.report) {
                return { status: "ok" as const, study: body.study as SavedStudy };
            }
            if (!id && Array.isArray(body.runs)) return { status: "ok" as const, runs: body.runs as StudySummary[] };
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
    } catch {
        return { status: "unavailable" };
    }
}
