# Market Pulse Phase 2 (web only)

## Local activation — single operator
Run TradeScope backend bound to loopback, with private writable storage and secrets loaded from the operator environment, never Git or the browser:
- GLOBAL_EVENT_COLLECTION_ENABLED=true and GLOBAL_EVENT_AUTO_POLL_ENABLED=true (official USGS, EONET and FAA bounded feeds).
- PULSE_PIPELINE_ENABLED=1 and PULSE_PIPELINE_STORE_PATH=/var/lib/tradescope/pulse-pipeline.json.
- MARKET_CONTINUOUS_STREAM_ENABLED=1 only with MARKET_CAPTURE_RIGHTS_CONFIRMED=true and authorized Alpaca credentials. Existing reconnect/backfill and capture flags are separate.
- PULSE_MARKET_RESEARCH_ENABLED=1 enables explicit market studies and entitlement probes.
- Existing local model configuration enables independent analyst and challenger calls; no model output is accepted as verified fact.
- Bind Next.js explicitly to 127.0.0.1; set RESEARCHOS_TRADESCOPE_ORIGIN=http://127.0.0.1:8001, TRADESCOPE_PULSE_LOCAL_ENABLED=1 and (with valid licenses) TRADESCOPE_PULSE_MARKET_READS_ENABLED=1.

The pipeline stores a single atomically replaced, checksummed journal (0600), with per-event revision cursors, active rules, deduplicated notifications and a bounded latest candidate-exposure checkpoint. It is not a multi-writer database or tamper-proof archive. Failed capacity checks do not advance cursors; rotate/migrate after review. Existing archive authority is unchanged. In-process scheduling is supported by the existing systemd workstation unit, not a serverless function. No SMTP, SMS, web push, broker actions or cross-user delivery are enabled.

## Evidence boundaries
- Map: Natural Earth public-domain 1:110m land, transformed from `geojson/ne_110m_land.geojson` (repository natural-earth-vector; blob 04811d72fff2701ec67587e30ad8942675b511e3). Provider layer controls and event selection use actual point coordinates. No damage footprint is inferred.
- Playback: UTC cutoff; archive, graph and precursor views queried as-of. Current market, validation, alert and retrospective catalogue reads suppressed. Historical archive not equivalent to point-in-time upstream original publication.
- Graph: interactive candidate path inspection and persistent exact official event links with unresolved proof gates; not verified ownership or causality.
- Heatmap: eight sample companies plus existing 14 ETF proxies; completed split-adjusted IEX daily price bars only.
- Agent briefing: explicit original Agent Desk operation, saved evidence, separate analyst/Anti-Agent proposals only if local model configured. No unverified model statements elevated to conclusions.
- Historical study: first locally captured event observation vs company and SPY 1/5/20 completed session returns. USGS retrospective attribute similarity separately supported; no cross-domain statistical matcher.
- Precursor: up to 24 successive fully closed six-hour historical cutoffs; no future labels or inferred precision/recall.
- Scenario probability: gate reads prospective outcome registry; no probabilities until verified outcomes, recorded forecast probabilities and independent holdout evaluation exist.
- Benchmark: existing SPY 1-minute exploratory next 1–5 candle UI and `node scripts/live-acceptance.mjs` across AAPL/SPY 1/5 minute intervals. No fixture accuracy is a live result.
- GDELT: explicit bounded diagnostic; EONET sorted date geometry rather than response array order. Source network repair needs actual successful responses.

## Release gates
Protect all staging with authenticated access; hosted boundary intentionally refuses workstation APIs. This PR does not add public data delivery. Persistent hosted worker and private authenticated gateway require operator provisioning and rights review; configure secret storage directly and verify staging protection before deployment. Browser CI covers desktop/tablet/mobile. Run live acceptance with credentials and permitted network during market hours; require independent outcome verification, multi-user isolation and licensing before enabling external alerts. Defer iOS.
