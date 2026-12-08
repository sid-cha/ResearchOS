import { createRemoteJWKSet, jwtVerify } from "jose";

export type Failure = { status: "sign-in" | "forbidden" | "missing" | "unavailable" | "conflict" | "invalid" };

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export async function openPrivateResearch(
    assertion: string | null,
    resource: "saved-studies" | "investigations" | "investigation-edit" | "investigation-evidence" | "research-records" | "research-runs" | "research-operations",
    write = false,
): Promise<Failure | { status: "ok"; request: (params: URLSearchParams, edit?: Record<string, unknown>) => Promise<Failure | { status: "ok"; body: unknown }> }> {
    const { STUDY_IDENTITY_ISSUER, STUDY_IDENTITY_AUDIENCE, STUDY_IDENTITY_JWKS_URL,
        STUDY_API_ORIGIN } = process.env;
    const mapping = resource === "saved-studies" ? process.env.STUDY_SUBJECT_CREDENTIALS :
        resource === "research-operations" && write ? process.env.RESEARCH_OPERATIONS_SUBJECT_CREDENTIALS :
        resource === "investigation-edit" ? process.env.INVESTIGATION_EDIT_SUBJECT_CREDENTIALS :
            (resource === "research-records" || resource === "research-runs" || resource === "research-operations") ? process.env.RESEARCH_RECORDS_SUBJECT_CREDENTIALS :
                process.env.INVESTIGATION_SUBJECT_CREDENTIALS;
    if (!STUDY_IDENTITY_ISSUER || !STUDY_IDENTITY_AUDIENCE || !STUDY_IDENTITY_JWKS_URL ||
        !mapping || !STUDY_API_ORIGIN) {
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

        const credentials = JSON.parse(mapping);
        const credential = credentials && Object.hasOwn(credentials, subject) ? credentials[subject] : null;
        if (typeof credential !== "string" || !/^[A-Za-z0-9_-]{43,128}$/.test(credential)) {
            return { status: "forbidden" };
        }
        return { status: "ok", request: async (params, edit) => {
            try {
                const url = new URL("/api/private-research/" + resource, origin);
                url.search = params.toString();
                const response = await fetch(url, {
                    headers: { authorization: "Bearer " + credential, ...(edit ? { "Content-Type": "application/json" } : {}) },
                    ...(edit ? { method: "POST", body: JSON.stringify(edit) } : {}),
                    cache: "no-store",
                    redirect: "error",
                    signal: AbortSignal.timeout(7000),
                });
                if (response.status === 404) return { status: "missing" };
                if (response.status === 401 || response.status === 403) return { status: "forbidden" };
                if (edit && response.status === 409) return { status: "conflict" };
                if (edit && [400, 413, 415, 422].includes(response.status)) return { status: "invalid" };
                if (!response.ok) return { status: "unavailable" };
                const body = await response.json();
                return body?.schemaVersion === 1 ? { status: "ok", body } : { status: "unavailable" };
            } catch {
                return { status: "unavailable" };
            }
        } };
    } catch {
        return { status: "unavailable" };
    }
}
