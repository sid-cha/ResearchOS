# DataCore private MBO import increment

Status is in development under PR #25 and canonical Jira issues KAN-100, KAN-102, KAN-103 and KAN-104.

The new local CLI imports an already normalized historical single-instrument, single-venue session into an operator-owned directory outside the repository. No HTTP endpoint, frontend route, vendor download, licensed sample, or provider credential is added. The public synthetic replay contract is unchanged.

## Usage

From apps/tradescope with Node 22.16+:

```sh
mkdir -m 700 "$HOME/researchos-private-mbo"
node scripts/private-mbo.mjs import "$HOME/researchos-private-mbo" /path/to/normalized.json
node scripts/private-mbo.mjs catalog "$HOME/researchos-private-mbo"
node --test tests/private-mbo-store.test.mjs
```

On Windows use a directory secured with the operator's filesystem ACLs. Do not publish the catalog, rights references, data or command output. Keep it out of static builds, backups without rights and Git. Files use a 4 MiB cap and the existing 4096-event cap; the catalog is bounded to 256 JSON files. Use a dedicated directory, not a general downloads folder.

## Input version 2

Top level: schemaVersion (2), datasetId (lowercase slug), source, instrument, session, events. Instrument, session and events use the existing v1 MBO validation contract (leading reset, explicit bounded sequence and nanosecond string, fixed integer ticks, no chronology regression). Do not infer venue sequence semantics or repair gaps by renumbering. A venue-specific adapter must supply a valid normalized stream, including snapshot/reset semantics.

Source fields (all required):
- kind: operator-import
- provider and dataset: operator-supplied bounded identifiers
- sourceSha256 is the lower-case SHA-256 of the original provider material. Pass the original file as the optional third import argument to verify the digest before publication.
- capturedAt: UTC ISO timestamp with milliseconds, at or after session close
- rightsReference: local entitlement reference, not a credential or confidential agreement text
- permittedUse: private-offline-research
- redistribution: false

The importer reuses event validation; the persisted source retains operator-import identity and is explicitly operator-declared-unverified. The synthetic public fixture is not relabeled. The importer records event checksum, complete canonical dataset checksum, identity, session, gap ranges and rights declaration. The full hash includes metadata; same ID and content is idempotent, a conflicting ID is rejected. Catalog/read recomputes and checks the manifest. Private files are exclusively published via same-directory hard link; the directory and ACLs remain the operator's responsibility. No cryptographic signature or hostile-local-user security is claimed.

## Receive-clock evidence in input version 3

Version 3 adds a `receiveClock` record with an operator-supplied `id` and a `timestampsNs` array aligned to the ordered event rows. Each entry is a positive UTC nanosecond string or explicit `null` for missing evidence. The importer checks precision and capture bounds. It counts receipts that precede venue event times and regressions in venue sequence order. Clock synchronization remains unverified, so these timestamps do not establish exchange-to-receiver latency. The full dataset digest includes the receive clock and its values. The event digest and event reconstruction still use the original event contract.

```sh
node scripts/private-mbo.mjs import /absolute/private/store /path/to/normalized.json /path/to/original.raw
node scripts/private-mbo.mjs source /absolute/private/store DATASET_ID /path/to/original.raw
node scripts/private-mbo.mjs quality /absolute/private/store DATASET_ID
node scripts/private-mbo.mjs quality-batch /absolute/private/store DATASET_ID OTHER_DATASET_ID
node scripts/private-mbo.mjs observe /absolute/private/store DATASET_ID SEQUENCE DEPTH_LEVELS
node scripts/private-mbo.mjs received /absolute/private/store DATASET_ID VENUE INSTRUMENT_ID RECEIVE_NS
```

Version 3 archives write a nullable integer receive-time column with Parquet archive version 2. Existing version 2 JSON and version 1 Parquet files retain their original schema and digests. The `received` query requires an archived version 3 dataset and counts only recorded receipts at or before the inclusive cutoff. Its output includes missing-clock coverage and does not reconstruct an order book. Sequence queries continue to use venue sequence.

Use `quality-batch` to check up to eight verified datasets in one MarketCore process. Each dataset keeps its own book and sequence. The report identifies the first invalid event within each failed partition and continues auditing the rest. Older engines use the individual-check fallback with its more limited diagnostics.

The `observe` report offers a top-of-book quote and aggregated market-by-price snapshot at one observed sequence. Both are explicitly derived from MBO and preserve the source digest, instrument and engine version. A gap withholds the book until a reset. Quote and aggregated levels omit order IDs and queue priority. These views neither imply a separate MBP provider feed nor infer orders from aggregates.

## Remaining gates

- KAN-100: canonical cross-asset instrument and venue identity, source-specific event contracts.
- KAN-102 needs an entitled provider decoder and reconciliation against documented venue sequence and snapshot rules.
- KAN-103 needs large-scale partitioning and analytical load qualification.
- KAN-104: authenticated dataset catalog and entitlement controls before server exposure.
- KAN-110/111/113: bounded historical event-clock simulation, order lifecycle and cash/position ledger.
- KAN-172/173: actual licensed market data and native reconstruction validation.

Licensed ingestion and redistribution require authorized data and provider-specific validation. Fixture checks cover atomic import, byte attestation, receive-clock coverage, and legacy and current Parquet reads.

## Private import-to-report workflow

Use the CLI to verify and import a normalized dataset, check reconstruction, archive it, and save an immutable hypothetical scenario. The optional raw source argument checks the original bytes against the manifest. Repeating a successful run reuses the same dataset, archive and report ID. If a later step fails, completed immutable artifacts remain available for a retry.

```sh
umask 077
node scripts/private-mbo.mjs catalog-status /absolute/private/store
node scripts/private-mbo.mjs research /absolute/private/store /path/to/normalized.json \
  /path/to/scenario.json /absolute/private/runs /path/to/original.raw \
  > /absolute/private/runs/research-report.json
```

Use **Open a private research report** in Quant Lab’s Order Book Replay to open the resulting JSON. The tab checks both the report digest and its saved scenario ID before showing costs, coverage and provenance. The checks detect changes to the export. Entitlement remains operator-declared. The browser reads the selected file locally and can clear the report from the page.

Redirect `catalog-status` to a private JSON file to inspect it in the same panel. The optional dataset ID returns an explicit missing state if the selected catalog has no such dataset. Sequence gaps and missing receipt timestamps are reported separately. File checksums detect changes to these exports and provide no independent proof of source rights.

### Reference checkpoints

Supply independently sourced checkpoints in the [reference format](../../contracts/market-data/mbo-reference-checkpoints.schema.json) and run `node scripts/private-mbo.mjs reconcile ROOT DATASET_ID REFERENCE_JSON`. Use increasing observed sequences, best-first sides and the comparison depth declared in the file. The result binds the dataset and exact reference bytes and lists mismatched sides or statuses per checkpoint. A mismatch exits with code 1. This checks the supplied aggregated snapshots. Venue sequencing, order priority and reference authenticity still require validation against the authorized feed.

Reference version 2 adds `orders` to each level. Supply exact order references and quantities in expected queue order. The validator reconciles each queue to its displayed level and reports priority mismatches even when the aggregated depth matches. Reference version 1 continues to support aggregate-only checkpoints.

For ITCH captures, version 2 can declare `sourceAxis` as `file-frame-ordinal` or `moldudp64-message-sequence` and use a decimal-string `sourceCutoff` instead of `sequence` in each checkpoint. The report keeps the original cutoff and shows the projected book sequence alongside it. Cutoffs after frames that do not change the selected book reuse the last complete state. Replace messages are compared after both internal steps.

### Private Alpaca observations

Historical IEX and SIP trade, top-of-book quote and bar captures use the [Alpaca observation envelope](../../contracts/market-data/private-alpaca-capture.schema.json). Run `node scripts/private-market-observations.mjs CAPTURE_JSON` against a file in a private operator directory. The output binds the capture bytes, preserves reported exchanges and exact clock order, and lists rejected row numbers without including raw messages. It labels SIP as a consolidated feed and leaves continuity unverified. Observations are distinct from MBO order events, and the decoder does not create any new network subscription or redistribution path.

### Nasdaq TotalView-ITCH payload decoding

The local decoder supports a length-framed, uncompressed ITCH 5.0 capture beginning with Nasdaq’s Start of Messages. Each record starts with a two-byte big-endian payload length. The input can end at an observed frame boundary, and is limited to 16 MiB and 4,096 projected book events. Metadata supplies `datasetId`, `instrumentId`, `symbol`, `dayStartUtc` (Eastern midnight in UTC with milliseconds), `capturedAt`, and `rightsReference`.

```sh
umask 077
node scripts/private-itch.mjs /private/capture.binary /private/metadata.json > /private/normalized.json
node scripts/private-mbo.mjs import /private/store /private/normalized.json /private/capture.binary
```

The decoder resolves the selected symbol through the Stock Directory and keeps book actions A, F, E, C, X, D and U. A replace removes the old reference and adds a new one at the same source frame, preserving the original side. Replay and archive queries only permit cutoffs after both steps. Printed trade prices, crosses and attribution are outside this book projection. Input version 4 preserves the captured byte hash and source file ordinals, and Parquet archive version 3 retains those ordinals. Capture ordinals differ from exchange transport sequence numbers. The manifest leaves transport continuity unverified even when an End of Messages frame is present.

For a larger uncompressed length-framed file, use `private-itch.mjs --prefix SOURCE FRAME_COUNT OUTPUT` to extract exact leading records into a new private file before decoding. It reads only the bounded prefix and publishes a new file without overwriting an existing capture. The resulting source checksum binds the extracted bytes. This fixture-validated adapter still needs an authorized representative capture and independent venue checkpoints. Message layouts and order behavior follow the Nasdaq specification. [Nasdaq TotalView-ITCH 5.0](https://www.nasdaqtrader.com/content/technicalsupport/specifications/dataproducts/NQTVITCHSpecification.pdf) · [Historical file access guide](https://www.nasdaqtrader.com/content/technicalSupport/specifications/dataproducts/ITCHFTP.pdf)

For a captured MoldUDP64 stream, use `private-itch.mjs --moldudp64 CAPTURE_BINARY METADATA_JSON`. The ResearchOS file envelope prefixes each complete downstream datagram with its two-byte length. The decoder validates a single session, consecutive 64-bit packet sequence, message counts, heartbeat and end-of-session markers. Archive version 4 stores the exact unsigned source message sequence on each projected row. The normal import records what the operator supplied. Use `private-itch.mjs --verify STORE ID CAPTURE_BINARY METADATA_JSON` to re-decode the bytes against the stored manifest and verify continuity within that input. Upstream capture origin and venue behavior still need independent evidence. [Nasdaq MoldUDP64 specification](https://www.nasdaqtrader.com/content/technicalsupport/specifications/dataproducts/moldudp64.pdf)

Use `private-mbo.mjs source-cutoff ROOT ID VENUE INSTRUMENT SOURCE_SEQUENCE` to query a verified archive through an inclusive original frame ordinal or MoldUDP64 sequence. The response identifies the source axis and the last projected book sequence included. A replacement shares one source cutoff across its two internal steps.

Once an operator has the authorized capture, independently obtained version 2 queue checkpoints and a published archive, run `private-itch.mjs --validate STORE ID CAPTURE_BINARY METADATA_JSON REFERENCE_JSON`. The command re-decodes the source, checks order-priority checkpoints, and verifies the archive against the stored dataset before emitting a checksum-bound evidence report. Open the report from a local file in Quant Lab to inspect matching and mismatched checkpoints. Its result covers only the supplied files and checkpoints. Source or priority mismatches return a nonzero status.

### Optional workspace read API

The Node service enables private reads only when `RESEARCHOS_PRIVATE_WORKSPACE_POLICY` names an absolute policy file in an operator-only directory outside Git. Keep the backend on loopback behind an HTTPS proxy when clients connect remotely. Use a distinct, cryptographically random 32-byte base64url bearer token per credential. Store its lowercase SHA-256 digest in the policy and send the token only in the Authorization header.

The [version 1 JSON policy](../../contracts/market-data/private-workspace-policy.schema.json) has a `workspaces` array. Each entry contains `id`, private absolute `dataRoot` and `runRoot` directories, `grants` with exact `datasetId` and `datasetSha256` pairs, and `credentials` with `tokenSha256` and `scopes`. The allowed scopes are `catalog`, `report-summary` and `saved-studies`. The saved-study scope requires a `studyOwnerId` on the credential. A workspace using saved-study credentials exclusively may omit dataset grants by setting `grants` to an empty array. To time-limit a credential, set a `window` with UTC millisecond timestamps `activeFrom` and `expiresAt`. A credential stops working at the expiry instant. Duplicate workspace IDs, dataset grants and token digests are rejected. Publish policy changes atomically so the next request sees the entire new policy.

Authorized clients can request `GET /api/private-research/catalog` and `GET /api/private-research/run-summary?id=RUN_SHA256`. Catalog rows contain verified dataset identity and coverage metadata. Run summaries return selected scenario metrics and fingerprints. Raw events, quotes, full reports and rights references stay on the operator system. Grant access only where the provider agreement permits it. This is an operator-managed service credential boundary. Hosted interactive identity remains separate.

Set `RESEARCHOS_PRIVATE_WORKSPACE_AUDIT` to an absolute private JSONL path to record successful reads before data is returned. The journal stores the workspace, operation, timestamp and optional run ID. Saved-study entries also record the study owner ID. Credentials and payloads stay out of it. Use `node scripts/private-workspace-audit.mjs AUDIT_JSONL [EXPECTED_HEAD_SHA256]` to verify the chain and compare with an independently retained head. Keep one writer process per journal and rotate before its 4,096-record limit. When configured, an unavailable or damaged journal blocks private reads.

### Saved-study reads

Configure `RESEARCHOS_STUDY_READ_DATABASE_URL` with a database role that has SELECT permission on the staged journal table. Stage and verify the journal through the [saved-study migration CLI](../RESEARCHOS_INTEGRATION_STRATEGY.md) using the same workspace and owner IDs as the policy. These IDs use lowercase letters, digits and hyphens, and must start with a letter or digit.

A credential scoped to `saved-studies` can call `GET /api/private-research/saved-studies?mode=strategy` (or `mode=stress`) for a summary list, or `?id=UUID` for a full saved report. The credential supplies both the workspace and owner. The API does not accept either as a query parameter. Keep bearer credentials on a trusted server. Hosted sign-in and the Next.js saved-study screen remain separate steps.

## Local Parquet and analytical queries

With the existing private store populated, install the worker dependencies into a Python virtual environment using `apps/ml/requirements-private-mbo.txt`. Set `PRIVATE_MBO_PYTHON` to that environment's Python executable if it differs from `python3`.

```sh
node scripts/private-mbo.mjs archive /absolute/private/store DATASET_ID
node scripts/private-mbo.mjs query /absolute/private/store DATASET_ID VENUE INSTRUMENT_ID SEQUENCE
```

The archive command verifies the JSON store, writes an Arrow table with the full manifest in Parquet metadata, and publishes the checked result under a content-addressed filename in the private directory. Repeating the command verifies the existing archive. Query requires the matching venue and instrument and returns action counts through the inclusive sequence cutoff. The worker verifies schema, manifest, exact ordered events and nanosecond precision before running parameterized DuckDB SQL with external access disabled. Output includes a Parquet byte checksum. Query still requires the original normalized JSON for verification. Keep both files private.

### Multi-session study evidence

Use `node apps/tradescope/scripts/private-itch.mjs --validate-study STORE STUDY_JSON` to validate three to five archived datasets from one instrument and venue. Place the plan and its inputs in operator-only directories outside the checkout. Paths in the plan may be absolute or relative to the plan, and the command emits evidence to stdout.

The version 1 plan has `schemaVersion: 1`, `holdoutFrom` set to the first held-out dataset ID, and a chronological `sessions` array. Each session supplies `datasetId`, `capture`, `metadata`, and `reference`. Use the same version 2 queue reference format as single-session validation.

The evidence includes the declared training and holdout split, source/checkpoint/archive validation for each dataset, and a SHA-256 digest of the complete report. A failed validation gives the study a nonzero exit status and leaves the other session results visible. For an unavailable session, run single-session validation for detailed diagnostics.

The runner inherits the 16 MiB capture and 4 MiB stored-dataset bounds. It verifies the supplied coverage within those bounds. Full-session ingestion at representative Nasdaq volumes and statistical holdout analysis remain separate work.
