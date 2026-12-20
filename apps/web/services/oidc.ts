import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify } from "jose";

export const transactionCookie = "__Host-ts-oidc";
export const sessionCookie = "__Host-ts-session";
const base64 = (b: Buffer) => b.toString("base64url");
const nonce = () => base64(randomBytes(32));
const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const https = (value: string | undefined) => {
    const u = new URL(value ?? "");
    if (u.protocol !== "https:" || u.username || u.password || u.hash) throw Error("Invalid identity configuration");
    return u;
};
export function identityConfig(env = process.env) {
    const issuer = https(env.STUDY_IDENTITY_ISSUER);
    const authorization = https(env.TRADESCOPE_OIDC_AUTHORIZATION_URL);
    const token = https(env.TRADESCOPE_OIDC_TOKEN_URL);
    const keys = https(env.STUDY_IDENTITY_JWKS_URL);
    const app = https(env.TRADESCOPE_APP_ORIGIN);
    if (issuer.search || app.href !== new URL("/", app).href ||
        [authorization, token, keys].some(u => u.origin !== issuer.origin) ||
        !env.STUDY_IDENTITY_AUDIENCE || !env.TRADESCOPE_OIDC_CLIENT_SECRET ||
        !/^[A-Za-z0-9_-]{43}$/.test(env.TRADESCOPE_SESSION_KEY ?? "")) throw Error("Identity not configured");
    const registrationMode = env.TRADESCOPE_OIDC_REGISTRATION_MODE ?? "prompt-create";
    if (!["prompt-create", "auth0-screen-hint"].includes(registrationMode)) throw Error("Unsupported registration mode");
    const key = Buffer.from(env.TRADESCOPE_SESSION_KEY!, "base64url");
    if (key.length !== 32) throw Error("Invalid session encryption key");
    return { issuer: env.STUDY_IDENTITY_ISSUER!, authorization, token, keys, app,
        clientId: env.STUDY_IDENTITY_AUDIENCE, secret: env.TRADESCOPE_OIDC_CLIENT_SECRET,
        key, registrationMode, registration: env.TRADESCOPE_OIDC_REGISTRATION_ENABLED === "1" };
}
type Config = ReturnType<typeof identityConfig>;
const seal = (payload: Record<string, unknown>, config: Config, kind: string, seconds: number) =>
    new EncryptJWT(payload).setProtectedHeader({ alg: "dir", enc: "A256GCM" }).setIssuer("tradescope")
        .setAudience(kind).setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000)+seconds).encrypt(config.key);
const unseal = async (value: string, config: Config, kind: string) =>
    (await jwtDecrypt(value, config.key, { issuer: "tradescope", audience: kind, keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"], requiredClaims: ["exp", "iat"] })).payload;
export async function beginIdentity(config: Config, register = false) {
    if (register && !config.registration) throw Error("Registration unavailable");
    const state = nonce(), challengeNonce = nonce(), verifier = nonce();
    const url = new URL(config.authorization);
    url.search = new URLSearchParams({ response_type: "code", client_id: config.clientId, scope: "openid",
        redirect_uri: new URL("/auth/callback", config.app).href, state, nonce: challengeNonce,
        code_challenge: base64(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256",
        ...(register ? config.registrationMode === "auth0-screen-hint" ? { screen_hint: "signup" } : { prompt: "create" } : {}) }).toString();
    return { url, cookie: await seal({ state, nonce: challengeNonce, verifier }, config, "oidc-transaction", 600) };
}
export async function completeIdentity(config: Config, cookie: string, code: string, state: string, fetcher = fetch) {
    if (!cookie || cookie.length > 3800 || !code || code.length > 2048 || !/^[A-Za-z0-9_-]{43}$/.test(state)) throw Error("Invalid callback");
    const tx = await unseal(cookie, config, "oidc-transaction");
    if (typeof tx.state !== "string" || !eq(state, tx.state) || typeof tx.verifier !== "string" || typeof tx.nonce !== "string") throw Error("Invalid callback state");
    const response = await fetcher(config.token, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: tx.verifier,
            client_id: config.clientId, client_secret: config.secret, redirect_uri: new URL("/auth/callback", config.app).href }) });
    if (!response.ok) throw Error("Identity exchange failed");
    const data = await response.json();
    if (typeof data.id_token !== "string" || data.id_token.length > 2600) throw Error("Identity assertion too large or missing");
    const { payload } = await jwtVerify(data.id_token, createRemoteJWKSet(config.keys), {
        issuer: config.issuer, audience: config.clientId, algorithms: ["RS256"],
        requiredClaims: ["sub", "exp", "iat", "nonce"], maxTokenAge: "10m"
    });
    if (typeof payload.sub !== "string" || !payload.sub || payload.nonce !== tx.nonce ||
        (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== config.clientId) ||
        (payload.azp !== undefined && payload.azp !== config.clientId)) throw Error("Invalid identity assertion");
    const seconds = Math.min(1800, Math.floor(payload.exp! - Date.now()/1000));
    if (seconds < 1) throw Error("Expired identity");
    const session = await seal({ assertion: data.id_token }, config, "session", seconds);
    if (session.length > 3800) throw Error("Session too large");
    return { session, seconds, principal: { issuer: config.issuer, subject: payload.sub } };
}
export async function readSession(cookie: string | undefined, config: Config) {
    if (!cookie || cookie.length > 3800) return null;
    try { const payload = await unseal(cookie, config, "session"); return typeof payload.assertion === "string" ? payload.assertion : null; }
    catch { return null; }
}
export const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
