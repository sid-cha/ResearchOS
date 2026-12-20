# Market Pulse — Event-to-Market Intelligence

The web home integrates ten intelligence panels into the existing seven-workspace vertical navigation. Event selection synchronizes the coordinate plot, captured exposure candidates, scenarios, historical themes and briefing. No mock values are emitted.

## Workstation use
Start the local TradeScope backend bound to 127.0.0.1 (e.g. port 8000), then:
```sh
cd apps/web
TRADESCOPE_PULSE_LOCAL_ENABLED=1 RESEARCHOS_TRADESCOPE_ORIGIN=http://127.0.0.1:8000 npm run dev
```
With licensed Alpaca IEX access already securely configured on the backend, optionally set `TRADESCOPE_PULSE_MARKET_READS_ENABLED=1` on the web process. This allows two bounded daily series calls for the fixed ETF proxy universe. A user-initiated benchmark calls the existing SPY 1-minute chronological exploratory evaluation; it is not a validated production model. No credentials are passed to the browser. The local integration is explicitly disabled under Vercel; a protected, authorization-scoped production API is still required.

## Evidence and limitations
- Map: actual captured longitude and latitude where available; a coordinate grid, not a geographic basemap or damage footprint.
- Network: up to 50 existing exposure candidate paths with open proof gates; no inferred ownership, damage or financial materiality.
- Heatmap: 14 fixed market/sector ETF proxies, two available completed split-adjusted IEX bars; does not represent full market constituents or live quotes.
- Trends: counts of returned records within two seven-day windows. Incomplete capture means no prevalence or growth inference.
- Precursors: existing source activity thresholds, abstain on incomplete coverage; no downstream warning accuracy.
- Forward scenarios: conditional, competing explanations without assigned probabilities.
- Analogues: thematic matches against curated cases; not statistical similarity or event study results.
- Market briefing: deterministic digest, original source link and AI Research Desk link; no LLM call.
- Accuracy: outcome registry counts and optional exploratory Brier skill against unconditional baseline; no validated accuracy.
- Alerts: captured initial observations/revisions and separate market signal journal, not a persistent user alert rule or push pipeline.

Production acceptance requires entitled provider credentials and data freshness, protected backend service and data licensing, independent chronological holdout evaluation, verified outcomes, persistent per-user alerts and delivery, source coverage and actual browser CI. iOS is out of scope.
