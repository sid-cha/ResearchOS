import assert from "node:assert/strict";
import test from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { readSavedStudies } from "../services/saved-studies.ts";

test("saved studies require a signed, mapped identity before calling the private API", async t => {
    const issuer = "https://identity.example";
    const audience = "researchos";
    const credential = "a".repeat(43);
    Object.assign(process.env, {
        STUDY_IDENTITY_ISSUER: issuer,
        STUDY_IDENTITY_AUDIENCE: audience,
        STUDY_IDENTITY_JWKS_URL: issuer + "/keys",
        STUDY_SUBJECT_CREDENTIALS: JSON.stringify({ researcher: credential }),
        STUDY_API_ORIGIN: "http://127.0.0.1:8000",
    });
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...await exportJWK(publicKey), kid: "key", alg: "RS256" };
    const sign = (sub, aud = audience, expiry = "5m") =>
        new SignJWT({}).setProtectedHeader({ alg: "RS256", kid: "key" })
            .setIssuer(issuer).setAudience(aud).setSubject(sub).setExpirationTime(expiry).sign(privateKey);
    const id = "f457d98d-f2b6-444e-9d6e-80d7ce7a76a5";
    const secondId = "f457d98d-f2b6-444e-9d6e-80d7ce7a76a6";
    let apiCalls = 0;
    t.mock.method(globalThis, "fetch", async (input, options) => {
        const url = new URL(input);
        if (url.href === issuer + "/keys") return Response.json({ keys: [jwk] });
        apiCalls++;
        assert.equal(url.origin, "http://127.0.0.1:8000");
        assert.equal(url.pathname, "/api/private-research/saved-studies");
        assert.deepEqual(options.headers, { authorization: "Bearer " + credential });
        assert.equal(options.cache, "no-store");
        assert.equal(options.redirect, "error");
        if (url.search === "?mode=strategy") return Response.json({ schemaVersion: 1, runs: [{ id }] });
        const selected = url.searchParams.get("id");
        assert([id, secondId].includes(selected));
        return Response.json({ schemaVersion: 1, study: { id: selected, mode: "strategy", report: {} } });
    });
    const selection = { mode: "strategy" };
    for (const assertion of [null, "invalid", await sign("researcher", "wrong"), await sign("researcher", audience, 1)]) {
        assert.deepEqual(await readSavedStudies(assertion, selection), { status: "sign-in" });
    }
    assert.deepEqual(await readSavedStudies(await sign("other"), selection), { status: "forbidden" });
    assert.equal(apiCalls, 0);
    const mapped = await sign("researcher");
    assert.deepEqual(await readSavedStudies(mapped, selection), { status: "ok", runs: [{ id }] });
    assert.deepEqual(await readSavedStudies(mapped, { ...selection, id }), { status: "ok", study: { id, mode: "strategy", report: {} } });
    assert.deepEqual(await readSavedStudies(mapped, { ...selection, compare: [id, secondId] }), {
        status: "ok", comparison: [id, secondId].map(id => ({ id, mode: "strategy", report: {} })),
    });
    assert.deepEqual(await readSavedStudies(mapped, { mode: "stress", compare: [id, secondId] }), { status: "missing" });
    assert.equal(apiCalls, 6);
});
