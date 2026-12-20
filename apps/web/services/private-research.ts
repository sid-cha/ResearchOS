import { createRemoteJWKSet, jwtVerify } from "jose";

export type Failure = { status: "sign-in" | "forbidden" | "missing" | "unavailable" | "conflict" | "invalid" };

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export async function openPrivateResearch(
    assertion: string | null,
    resource: "saved-studies" | "investigations" | "investigation-edit" | "investigation-evidence" | "research-records" | "research-runs" | "research-operations" | "portfolio" | "pulse-alerts",
    write = false,
): Promise<Failure | { status: "ok"; request: (params: URLSearchParams, edit?: Record<string, unknown>) => Promise<Failure | { status: "ok"; body: unknown }> }> {
    const { STUDY_IDENTITY_ISSUER, STUDY_IDENTITY_AUDIENCE, STUDY_IDENTITY_JWKS_URL,
        STUDY_API_ORIGIN } = process.env;
    const mapping = resource === "pulse-alerts" ? (write ? process.env.PULSE_ALERT_WRITE_SUBJECT_CREDENTIALS : process.env.PULSE_ALERT_READ_SUBJECT_CREDENTIALS) : resource === "portfolio" ? (write ? process.env.PORTFOLIO_WRITE_SUBJECT_CREDENTIALS : process.env.PORTFOLIO_READ_SUBJECT_CREDENTIALS) : resource === "saved-studies" ? process.env.STUDY_SUBJECT_CREDENTIALS :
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
        // A bearer credential shared by distinct subjects defeats owner isolation.
        // Fail closed before calling any private data API.
        if (!credentials || Array.isArray(credentials) || typeof credentials !== "object" ||
            Object.values(credentials).some(value => typeof value !== "string" || !/^[A-Za-z0-9_-]{43,128}$/.test(value)) ||
            new Set(Object.values(credentials)).size !== Object.keys(credentials).length)
            return { status: "unavailable" };
        const credential = credentials && Object.hasOwn(credentials, subject) ? credentials[subject] : null;
        const assigned = new Map<string, string>();
        for (const name of ["STUDY_SUBJECT_CREDENTIALS", "INVESTIGATION_SUBJECT_CREDENTIALS",
            "INVESTIGATION_EDIT_SUBJECT_CREDENTIALS", "RESEARCH_RECORDS_SUBJECT_CREDENTIALS", "RESEARCH_OPERATIONS_SUBJECT_CREDENTIALS", "PORTFOLIO_READ_SUBJECT_CREDENTIALS", "PORTFOLIO_WRITE_SUBJECT_CREDENTIALS", "PULSE_ALERT_READ_SUBJECT_CREDENTIALS", "PULSE_ALERT_WRITE_SUBJECT_CREDENTIALS"]) {
            const raw = process.env[name];
            if (!raw) continue;
            const map = JSON.parse(raw);
            if (!map || Array.isArray(map) || typeof map !== "object") return { status: "unavailable" };
            for (const [owner, token] of Object.entries(map)) {
                if (!owner || typeof token !== "string" || !/^[A-Za-z0-9_-]{43,128}$/.test(token) ||
                    (assigned.has(token) && assigned.get(token) !== owner)) return { status: "unavailable" };
                assigned.set(token, owner);
            }
        }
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
