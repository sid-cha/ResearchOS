# TradeScope free-first data (web only)

No subscriptions were purchased. This is a local personal-research gateway, not a commercial data service. The existing IEX market stream, evaluation, capture and ITCH parser remain separate. Do not change the production or public-display boundary.

## Provider matrix and setup

| Source | Setup | Coverage / gate |
|---|---|---|
| [Alpaca](https://app.alpaca.markets/) | Create free paper account; select Paper Trading, generate paper API key and secret. `APCA_API_KEY_ID` and `APCA_API_SECRET_KEY`. | Free IEX single-venue; existing stream and new daily bars. Not consolidated SIP. Confirm account entitlements. |
| [Finnhub](https://finnhub.io/pricing) | Start Free, sign in, copy dashboard token into `FINNHUB_API_KEY`. | Quote snapshots; advertised free personal use, 60 requests/minute; actual permission, coverage and lag unverified. |
| [Massive](https://massive.com/pricing) | Stocks Basic $0, create account, copy dashboard API key into `MASSIVE_API_KEY`. | Advertised 5 calls/min, two years historical, EOD; not free live consolidated streaming. |
| [Yahoo/yfinance](https://github.com/ranaroussi/yfinance) | No API key for local export adapter. Review Yahoo terms and obtain permission for automated access and storage before running optional script. | Personal research only; unofficial library. Not automatically interchangeable with raw historical feeds. |
| [Nasdaq sample](https://emi.nasdaq.com/ITCH/Nasdaq%20ITCH/) | Operator obtains permitted sample; verify its source and checksum; existing private binary ingestion. | Sample is historical and not a freely licensed live exchange feed. |
| [NYSE market data](https://www.nyse.com/market-data) | Investigate delayed products, agreements, fees, machine access and redistribution. | No verified zero-cost direct exchange API; no scraper or live claim. |
| [BLS](https://www.bls.gov/developers/) and [Treasury](https://fiscaldata.treasury.gov/api-documentation/) | Bounded public requests need no key. | CPI and federal debt, not intraday market quotes. |
| [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) | Existing SEC integration uses declared `SEC_USER_AGENT` with contact email. | Filings and fundamentals, not real-time prices. |

Existing FRED macros optionally require `FRED_API_KEY` from https://fred.stlouisfed.org/docs/api/api_key.html.

## Local verification

From `apps/tradescope`, use Node 22.16+; copy .env.example into .env locally. Do not commit the file. Replace example placeholders. Set `FREE_DATA_PRIVATE_RESEARCH_ENABLED=1` only for an authorized local workstation. In `FREE_DATA_RIGHTS_JSON`, enter a JSON mapping keyed by provider ID (alpaca, massive, finnhub, yahoo, nasdaq, bls, treasury), with a short operator verified agreement reference and explicit `research: true`; set `capture: true` only if storage rights are confirmed. A flag is an operator attestation, not a license. Government probes require the local opt-in but no key. Keep `HOST=127.0.0.1`. Start the app:

```sh
npm ci
npm start
# Separately:
node --env-file=.env scripts/free-data.mjs catalog
node --env-file=.env scripts/free-data.mjs probe alpaca
node --env-file=.env scripts/free-data.mjs probe finnhub
node --env-file=.env scripts/free-data.mjs probe massive
node --env-file=.env scripts/free-data.mjs probe bls
node --env-file=.env scripts/free-data.mjs probe treasury
node --env-file=.env scripts/alpaca-entitlements.mjs
```

Data Operations > Free-first research gateway shows coverage, credential presence, usage-control state and explicit connectivity probes. History returns observed completed daily bars with one source per response and attempt trace. Optional fallback changes the provider dataset and coverage without splicing sources. Current-day bars are rejected. Neither calendar coverage nor adjustment equivalence is certified. No automatic polling/intraday fallback or predictive acceptance is implied. Local versioned POST routes: /api/v1/local/free-data/{probe,history,quote}, with JSON and X-TradeScope-Local-Workflow: 1; GET catalog. Outputs are no-store and reject non-loopback access or hosted mode.

## Private archive and offline sources
Create owner-only directories outside the checkout (e.g. `mkdir -m 700 ~/tradescope-private-market`). Use absolute `FREE_DATA_WAREHOUSE_ROOT`; capture explicitly with:
```sh
node --env-file=.env scripts/free-data.mjs capture massive NVDA 2026-11-01 2026-11-30
```
Content-addressed JSON captures are immutable and bounded; no public read endpoint. This is not a database, encrypted backup, point-in-time revision ledger or an automatically scheduled ingestion system. Set storage rights before capture.

For Yahoo, set `FREE_DATA_YAHOO_ROOT` to a separate absolute private directory. The local adapter reads SYMBOL.json containing symbol, start, end, exportedAt, adjustment="auto_adjust_false", and ordered daily bars (date/open/high/low/close/volume). Automated yfinance export is optional, separately gated by research, capture AND automatedAccess flags in verified rights JSON. Only after verifying those rights, install yfinance in an isolated local Python environment, supply those env vars through a private environment mechanism and run `python scripts/yahoo-research-export.py NVDA 2026-11-01 2026-11-30`. It never overwrites existing files. Vendor auto_adjust=False is not a guarantee of exchange-raw data.

For Nasdaq, review official sample terms; do not download the whole large archive into Git. Download an authorized sample locally, decompress outside the checkout, use existing `private-itch.mjs --prefix SOURCE FRAME_COUNT OUTPUT` to extract a bounded prefix, verify the resulting SHA-256 and prepare metadata (datasetId, instrumentId, symbol, dayStartUtc, capturedAt, rightsReference). Run `node --env-file=.env scripts/nasdaq-sample-acceptance.mjs CAPTURE METADATA SHA256`. Output reports book event count and whether the message day is complete; checksum proves byte identity only. No sample was obtained or parsed in this sprint.

## Vercel and secrets
For a protected preview project, Settings > Environment Variables > Add, type each server-only credential name above, paste value, select Preview (branch-specific if available), mark sensitive and save. Redeploy protected Preview. Do not use NEXT_PUBLIC_ prefixes, browser JS, GitHub plaintext, chat, or logs. Never share paper secrets. Rotate any exposed keys. These keys in Vercel alone do NOT enable this gateway: VERCEL and hosted mode fail closed. Persistent streams and rights-restricted personal data stay on a local workstation/private backend with secrets in its own runtime, not an unauthenticated public Vercel endpoint. Existing hosted API authentication and data rights must be accepted before allowing any protected remote access, much less public distribution. No public deployment.

## Acceptance
Keyless probes executed December 20, 2026: BLS November 2026 CPI, Treasury December 17, 2026 debt, both returned validated source responses. No keys supplied for Alpaca/Finnhub/Massive; no actual yfinance export or ITCH sample imported; no real market-hours streaming or model acceptance performed. Sunday is not a US equity regular market session. No commercial rights established. Provider pricing and terms can change; verify plan and agreement before using or retaining data.
