import { cookies, headers } from "next/headers";
import { identityConfig, readSession, sessionCookie } from "./oidc";
export async function currentIdentity() {
    try {
        const assertion = await readSession((await cookies()).get(sessionCookie)?.value, identityConfig());
        if (assertion) return assertion;
    } catch { /* No configured browser session. */ }
    // Only opt into gateway assertions when a trusted proxy strips client-supplied identity headers.
    return process.env.TRADESCOPE_TRUST_IDENTITY_HEADER === "1" ? (await headers()).get("x-researchos-identity") : null;
}
