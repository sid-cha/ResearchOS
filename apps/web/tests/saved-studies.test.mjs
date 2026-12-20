import assert from "node:assert/strict";
import test from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { readSavedStudies } from "../services/saved-studies.ts";

import { openPrivateResearch } from "../services/private-research.ts";
import { readInvestigations } from "../services/investigations.ts";

test("private research routes require a signed, mapped identity before calling the private API", async t => {
    const issuer = "https://identity.example";
    const audience = "researchos";
    const credential = "a".repeat(43);
    const investigationCredential = "b".repeat(43);
    const writeCredential = "c".repeat(43);
    const caseId = "CASE-f457d98d-f2b6-444e-9d6e-80d7ce7a76a5";
    Object.assign(process.env, {
        STUDY_IDENTITY_ISSUER: issuer,
        STUDY_IDENTITY_AUDIENCE: audience,
        STUDY_IDENTITY_JWKS_URL: issuer + "/keys",
        STUDY_SUBJECT_CREDENTIALS: JSON.stringify({ researcher: credential }),
        INVESTIGATION_SUBJECT_CREDENTIALS: JSON.stringify({ researcher: investigationCredential }),
        INVESTIGATION_EDIT_SUBJECT_CREDENTIALS: JSON.stringify({ editor: writeCredential }),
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
        if (url.pathname === "/api/private-research/investigation-edit") {
            assert.equal(options.headers.authorization, "Bearer " + writeCredential);
            assert.equal(options.method, "POST");
            assert.equal(url.searchParams.get("id"), caseId);
            assert.deepEqual(JSON.parse(options.body), { action: "note", expectedRevision: 1, body: "Evidence reviewed" });
            return Response.json({ error: "Conflict" }, { status: 409 });
        }
        if (url.pathname === "/api/private-research/investigations") {
            assert.deepEqual(options.headers, { authorization: "Bearer " + investigationCredential });
            assert.equal(options.cache, "no-store");
            if (!url.searchParams.has("id")) {
                assert.equal(url.search, "?status=OPEN&search=AAPL");
                return Response.json({ schemaVersion: 1, investigations: [{ id: caseId }] });
            }
            assert.equal(url.searchParams.get("id"), caseId);
            if (url.searchParams.has("history")) {
                return Response.json({ schemaVersion: 1, history: [{ revision: 2, sha256: "digest" }] });
            }
            if (url.searchParams.has("from")) {
                assert.equal(url.searchParams.get("to"), "2");
                return Response.json({ schemaVersion: 1, comparison: { from: 1, to: 2, changedFields: ["status"], evidenceAdded: [] } });
            }
            assert.equal(url.searchParams.get("revision"), "2");
            return Response.json({ schemaVersion: 1, document: { id: caseId, revision: 2, evidence: [], notes: [] }, sha256: "digest" });
        }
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
    process.env.STUDY_SUBJECT_CREDENTIALS = JSON.stringify({ researcher: credential, other: credential });
    assert.deepEqual(await readSavedStudies(mapped, selection), { status: "unavailable" });
    process.env.STUDY_SUBJECT_CREDENTIALS = JSON.stringify({ researcher: credential });
    process.env.INVESTIGATION_EDIT_SUBJECT_CREDENTIALS = JSON.stringify({ editor: credential });
    assert.deepEqual(await readSavedStudies(mapped, selection), { status: "unavailable" });
    process.env.INVESTIGATION_EDIT_SUBJECT_CREDENTIALS = JSON.stringify({ editor: writeCredential });
    assert.equal(apiCalls, 0);

    assert.deepEqual(await readSavedStudies(mapped, selection), { status: "ok", runs: [{ id }] });
    assert.deepEqual(await readSavedStudies(mapped, { ...selection, id }), { status: "ok", study: { id, mode: "strategy", report: {} } });
    assert.deepEqual(await readSavedStudies(mapped, { ...selection, compare: [id, secondId] }), {
        status: "ok", comparison: [id, secondId].map(id => ({ id, mode: "strategy", report: {} })),
    });
    assert.deepEqual(await readSavedStudies(mapped, { mode: "stress", compare: [id, secondId] }), { status: "missing" });
    assert.equal(apiCalls, 6);
    const lookup = { status: "OPEN", search: "AAPL" };
    assert.deepEqual(await readInvestigations(await sign("other"), lookup), { status: "forbidden" });
    assert.deepEqual(await readInvestigations(mapped, { ...lookup, id: "../outside" }), { status: "missing" });
    assert.equal(apiCalls, 6);
    assert.deepEqual(await readInvestigations(mapped, lookup), {
        status: "ok", view: "list", rows: [{ id: caseId }],
    });
    const detail = await readInvestigations(mapped, { ...lookup, id: caseId, revision: "2", compareFrom: "1" });
    assert.equal(detail.view, "detail");
    assert.equal(detail.document.revision, 2);
    assert.equal(detail.history.length, 1);
    assert.deepEqual(detail.comparison.changedFields, ["status"]);
    assert.equal(apiCalls, 10);
    assert.deepEqual(await openPrivateResearch(mapped, "investigation-edit"), { status: "forbidden" });
    const editor = await openPrivateResearch(await sign("editor"), "investigation-edit");
    assert.equal(editor.status, "ok");
    assert.deepEqual(await editor.request(new URLSearchParams({ id: caseId }), {
        action: "note", expectedRevision: 1, body: "Evidence reviewed",
    }), { status: "conflict" });
    assert.equal(apiCalls, 11);
});
