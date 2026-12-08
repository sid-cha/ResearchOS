import assert from "node:assert/strict";
import test from "node:test";
import { loadReplay, workstationLink } from "../services/market-lab.ts";

test("MarketLab validates the workstation origin and requests only bounded synthetic replay", async t => {
    process.env.RESEARCHOS_TRADESCOPE_ORIGIN = "http://example.com";
    assert.equal(workstationLink("/quant-lab.html"), null);
    process.env.RESEARCHOS_TRADESCOPE_ORIGIN = "http://127.0.0.1:8000";
    let requests = 0;
    t.mock.method(globalThis, "fetch", async (input, options) => {
        requests++;
        const url = new URL(input);
        assert.equal(url.origin, "http://127.0.0.1:8000");
        assert.equal(url.pathname, "/api/research/mbo/replay");
        assert.equal(url.search, "?sequence=11&side=buy&quantity=10&feeBps=2");
        assert.equal(options.cache, "no-store");
        assert.equal(options.redirect, "error");
        return Response.json({ schemaVersion: 1, datasetId: "synthetic-mbo-v1", book: { sequence: 11 }, metrics: {} });
    });
    const input = { sequence: "11", side: "buy", quantity: "10", fee: "2" };
    assert.equal(await loadReplay({ ...input, sequence: "11&datasetId=private" }), null);
    assert.equal(await loadReplay({ ...input, quantity: "1000001" }), null);
    assert.equal((await loadReplay(input)).book.sequence, 11);
    assert.equal(requests, 1);
});
