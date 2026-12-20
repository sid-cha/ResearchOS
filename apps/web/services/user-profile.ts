import { createHash } from "node:crypto";
import pg from "pg";

export type VerifiedPrincipal = { issuer: string; subject: string };
export type UserProfile = { userId: string; role: "member"; createdAt: Date; lastLoginAt: Date };
export function profileIdentity(principal: VerifiedPrincipal) {
    if (!principal.issuer || principal.issuer.length > 512 || !principal.subject || principal.subject.length > 255) throw Error("Invalid verified principal");
    return createHash("sha256").update(JSON.stringify([principal.issuer, principal.subject])).digest("hex");
}
export async function provisionProfile(db: Pick<pg.Pool, "query">, principal: VerifiedPrincipal): Promise<UserProfile> {
    const key = profileIdentity(principal);
    // Only the server-verified issuer/subject enters here. No email or client-provided roles.
    const result = await db.query(
        `INSERT INTO researchos_user_profiles (user_id) VALUES ($1)
         ON CONFLICT (user_id) DO UPDATE SET last_login_at=now()
         RETURNING user_id, role, created_at, last_login_at`, [key]);
    const row = result.rows[0];
    if (!row || row.user_id !== key || row.role !== "member") throw Error("Invalid profile");
    return { userId: row.user_id, role: row.role, createdAt: row.created_at, lastLoginAt: row.last_login_at };
}
let pool: pg.Pool | undefined;
export async function provisionConfiguredProfile(principal: VerifiedPrincipal) {
    const connectionString = process.env.TRADESCOPE_PROFILE_DATABASE_URL;
    if (!connectionString) {
        if (process.env.TRADESCOPE_PROFILE_REQUIRED === "1") throw Error("Profile persistence unavailable");
        return null;
    }
    pool ??= new pg.Pool({ connectionString, max: 3, connectionTimeoutMillis: 4000, statement_timeout: 4000, idleTimeoutMillis: 10000 });
    return provisionProfile(pool, principal);
}
