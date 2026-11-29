# TradeScope v0.28 — Global Event Intelligence / Aviation Ground Stop Case

**Branch:** feature/tradescope-v018-unified-development · **PR:** #19 (draft, not merged) · **Status:** local engineering pilot, no live-provider acceptance or release authorization.

## Product decision
One **Global Event Intelligence** portal at \`/event-portal.html\`, not one portal per incident or a market "theme" with identical outcomes. The existing surveillance "EVENT INTELLIGENCE" view remains a separately scoped event/stock research workspace; the new portal is the cross-domain entry point. Aviation is the first specific live-source case.

The portal combines **8 event families** (aviation, climate, energy, geopolitics, industrial/supply chain, macro, cyber, health) and **13 catalog pathways**: twelve existing v0.23 transmission registry scenarios plus the FAA ground-stop case. Existing v0.23 registry semantics are unchanged and its 12-case tests remain valid. Opening a non-aviation scenario routes to the existing Transmission Lab, explicitly not a fake live case.

## Delivered
1. Typed cross-domain event taxonomy and centralized searchable catalog.
2. FAA nationwide-ground-stop **retrospective case**, with original AP reporting link and event-time label; the live FAA feed is *not* the historic national notice.
3. Historical **as-of knowledge checkpoints** at full UTC timestamps, excluding the incident and post-event investment hypotheses from pre-event views.
4. Conservative dated warning leads (2024/2026 GAO systems, communications/cyber resilience, November 10 FAA SMART release) with original links and explicit missing first-seen history.
5. Three historical analogues with causal-mechanism comparability rather than popularity/rareness ranking.
6. Six aviation economic transmission pathways with evidence contracts and industry/issuer candidates, **zero** verified loss/causal claims.
7. Six deterministic adversarial challenge types, including wrong causal attribution, baseline contamination, 9/11 analogue mismatch, issuer exposure and publication-time lookahead.
8. Fixed-host FAA live source connector: \`https://nasstatus.faa.gov/api/airport-events\`, strict bounded JSON, 5.5-second timeout, provider failure abstention.
9. Typed airport-level status counts and original FAA source provenance, **not** automatic "nationwide ground stop" classification.
10. Responsive visual workbench with filters, investigation cutoffs, citations, impact evidence gaps, a read-only refresh control and a separate explicit local-capture action.
11. Read-only query contracts plus same-origin loopback-only POST capture; no client-chosen upstream URLs.
12. Server/static allowlist, navigation and regression coverage.
13. An opt-in canonical event schema v1 in the durable archive: source ID, family/subtype, region, source-scaled severity, uncertainty basis, occurred/released/provider-reported first-seen clocks, source hashes, correction links and incident grouping. Existing local `firstObservedAt` and revision `capturedAt` remain the system-knowledge clocks; older archived records remain readable.
14. Explicit FAA event capture into that shared durable archive. Capture is limited to 200 events per atomic batch, idempotent on unchanged normalized content, and reports created/revised/observed counts. Empty normalized responses are not persisted. The SHA-256 reference identifies the bounded FAA response bytes; those raw bytes are not retained, and changed snapshots can produce revisions for events in the response.

The canonical fields are retained only when an event supplies the schema. They do not infer missing severity, uncertainty, source timing or causal relationships. SHA-256 values are format-checked by the archive; the FAA adapter computes the digest from the exact bounded response bytes before capture. The archive retains the digest but not the raw FAA response. This is a local archive and on-demand capture foundation, not a scheduled multi-source ingest pipeline.

An event can include this optional shape inside `event.canonical`:

\`\`\`json
{
  "schemaVersion": 1,
  "family": "aviation",
  "subtype": "airport_ground_stop",
  "region": { "code": "US", "name": "United States", "level": "country" },
  "severity": { "value": "severe", "scale": "source_reported" },
  "uncertainty": { "level": "unverified", "basis": "Awaiting an authoritative notice." },
  "clocks": {
    "occurredAt": "2026-11-13T20:54:00Z",
    "releasedAt": "2026-11-13T20:55:00Z",
    "firstSeenAt": "2026-11-13T20:56:00Z"
  },
  "sourceHashes": ["0000000000000000000000000000000000000000000000000000000000000000"],
  "correction": null,
  "incidentGroupId": "faa:incident-example"
}
\`\`\`

The archive derives `sourceId` from the namespaced event ID. The revision's `capturedAt` and event's `firstObservedAt` are local archive clocks, distinct from provider-reported times.

### Local use
\`\`\`bash
cd apps/tradescope
npm test
npm run build:static
npm start
\`\`\`
Open \`http://127.0.0.1:8000/event-portal.html\` (or your configured port). No API key is required to request the public FAA status source; internet access is required. Use **Refresh live FAA source** to view the current feed without writing it. Use **Capture FAA snapshot to local archive** only when you want to persist normalized current event records; that POST is restricted to same-origin loopback requests. An empty normalized response is not persisted. The demo displays a sourced retrospective case even when a live request fails, but does not pretend it has a current FAA status snapshot.

### API
- GET \`/api/event-intelligence/catalog\`
- GET \`/api/event-intelligence/case?id=faa-national-ground-stop-2026-11-13\`
- GET \`/api/event-intelligence/case?id=faa-national-ground-stop-2026-11-13&asOf=2026-11-13T20%3A53%3A00Z\`
- GET \`/api/event-intelligence/faa-live\`
- POST \`/api/event-intelligence/faa-capture\` (no body or query parameters; same-origin loopback only)

Only current FAA **airport** programs are normalized; absence/presence does not verify national orders, historical source clocks or individual cancellations. The current snapshot is on-demand; this is not a 24/7 unattended event collector or alert delivery mechanism. Capturing it does not preserve the provider's raw response bytes or guarantee access to later corrections.

## Precursor rigor
The GAO evidence was published ahead of the event but the **true first-seen clock is not archived here**. We cannot prove the software *would have* flagged it. The UI calls it a *document-date rehearsal*, not a measured prediction. FAA November 10 SMART deployment is a research lead, **not** a causal explanation for November 13 failure. Cyberattack speculation is not an established incident cause. Event date is drawn from contemporaneous reporting and publicly circulated FAA notice times; the original notice is not independently archived and verified by this pilot.

## Unfinished / next acceptance gates
- EVT-002/003/004 collector, corroboration and clustering modules are standalone foundations, not yet wired into server routes or an unattended schedule; provider adapters and cross-module integration remain pending.
- Upstream provider schema and rights verification with live FAA calls; raw source artifact retention, original first-seen clocks and correction history.
- Real-time nationally scoped ATCSCC advisories, exact issue and rescission clocks; on-call collection and incident deduplication.
- Historical 2001, 2023, 2026 incident-cause/duration/outcome datasets, matched controls, falsifiable calibrated escalation warnings and false-positive measurement.
- Airline/airport flight schedules and exposure joins, cancelled vs delayed baseline, airline recovery, cargo, hotel and energy economics with licensed sources.
- Real market benchmarks, publication-time event study with after-hours coverage and adjustment; no automatic share-price recommendation.
- Proper model-driven independent Research Challenger with source retrieval, rebuttal and arbiter; current challenger is **deterministic open research questions only**.
- Multi-tenant authentication, durable backed-up archival service, source contracts, rate limits and hosted deployment. No autonomous trades.

The goal is **discoverable precursor risk**, not a post-hoc claim that the system predicted a one-off failure. An actionable prospective warning requires stronger evidence than thematic proximity or shared event categories.

**Cutoff contract:** The `asOf` API only supports timestamps strictly before 2026-11-13T20:54:00Z; post-event investigation must use the current retrospective mode. This prevents mislabeling after-event information as pre-event evidence.
