# Private ITCH partitions

`node apps/tradescope/scripts/private-itch-partitions.mjs ingest STORE CAPTURE METADATA [PARTITION_EVENTS]`

Use a private store and operator-owned ITCH length-prefixed payload file outside the checkout. Metadata uses the same instrument, capture date and rights fields as the bounded ITCH importer. Build MarketCore before ingestion.

The ingest reads the capture in chunks and projects one instrument while maintaining absolute frame and event sequence numbers. Each partition holds at most 4,096 events and a terminal MarketCore checkpoint. Both events of a replacement remain in one partition. Each partition includes the previous file's SHA-256 digest. The manifest binds all partition digests and the exact capture bytes and records whether an end-of-messages marker was observed.

The manifest is published last. Consumers should treat a directory without it as incomplete. An existing dataset directory is left intact. If a process is interrupted and leaves a directory without a manifest, use a fresh dataset ID or remove the abandoned directory after inspecting it.

Use `ingest-moldudp64` for complete downstream datagrams with a two-byte length prefix. The importer checks packet sequence continuity within the supplied capture and records the exact 64-bit message range. Length-prefixed payload captures have unverified transport continuity. Representative performance qualification and integration with Parquet and the multi-session study remain open.

Use `audit STORE ID` to verify every partition digest and reconstruct every terminal checkpoint in order. Use `replay STORE ID SEQUENCE` to obtain a book snapshot at a source-frame boundary from the selected partition and its predecessor. Replay verifies the manifest and the files it opens. Run the full audit to verify the complete chain. A cutoff inside an atomic replacement is rejected.

Use `source-cutoff STORE ID SOURCE_SEQUENCE` for the latest book at or before a source cutoff. Supply an exact decimal MoldUDP64 message sequence for packet captures or a file frame ordinal for payload captures. The response identifies the source axis and the actual last frame applied.

Use `verify-source STORE ID CAPTURE` to stream and compare the original capture's byte count and SHA-256 against the manifest. Use `reconcile STORE ID REFERENCE_JSON` to audit the partition chain and compare independent order queues at exact source cutoffs. A mismatch exits nonzero and identifies the affected side or status. The reference object has `schemaVersion: 1`, `kind: "private-itch-partition-reference"`, `sourceSha256`, `sourceAxis`, `depthLevels`, and `snapshots`. Snapshots use the same source-cutoff, quote-status and ordered bid/ask fields as version 2 bounded references. Reference and output files contain private study evidence.

Use `archive STORE ID` to publish verified Arrow/Parquet files alongside the private JSON partitions. Re-running the command checks existing files and creates only missing ones. Use `archive-query STORE ID SOURCE_SEQUENCE` for DuckDB action totals through an exact source cutoff. The query checks each relevant Parquet file against its partition before returning totals. A missing or damaged file fails the query. Files beyond the requested cutoff are outside its coverage.

Use `sensitivity STORE ID CONFIG_JSON` to run independent hypothetical sweeps on a bounded source window. Supply `fromSource` and `throughSource` as exact decimal strings, one `order` (side, quantity and optional limit, time in force, fee, rebate, or slippage), and 2 to 12 `cases` with unique names, decimal `latencyNs`, and optional `feeBps` and `slippageTicks` overrides. The decision must be an observed book frame. Each case uses the first atomic book update at or after its modeled arrival, within the supplied window. The cases do not share liquidity, and a case arriving after the last eligible update has no hypothetical execution result.

Use `study STORE PLAN_JSON` to run a descriptive paired execution study over three to five chronological datasets from one instrument and venue. The version 1 plan sets `hypothesis`, `holdoutFrom` (the first held-out dataset ID), one fixed `order`, two fixed execution `cases` (baseline, then variant), and `sessions`. Each session supplies `datasetId`, `capture`, `reference`, `fromSource` and `throughSource`. Paths may be relative to the plan directory. Ingest and archive all datasets first.

The study verifies exact original bytes, the end-of-messages marker, independent queue checkpoints, and the archive before running the execution comparison. A cost delta includes price and fees only where both arms fill the full requested quantity. Positive deltas are adverse to the order side. The report gives separate training and holdout totals and withholds a total when any pair is unavailable. Capture paths are excluded. The report records the supplied evidence and describes the two fixed cases without fitting a model or claiming statistical significance.

Open the study JSON in Quant Lab’s private research file viewer to inspect the training and holdout coverage, per-session evidence, and modeled fills locally.

The native CLI supports checkpoints with up to 32,768 open orders while keeping each replay input partition at 4,096 events. Ingest checks the engine capability and stops before publishing a checkpoint the running build cannot restore.

Use `review-study STORE PLAN_JSON EVIDENCE_JSON` to reproduce a previous report and run fixed zero-fee, higher-fee, and post-cutoff controls. The review checks fill parity for fee-only changes and expects abstention when modeled arrival is beyond the cutoff. A changed report or source, incomplete evidence, or failed control exits nonzero.

Use `benchmark STORE ID` to time a verified replay pass. It records throughput, partition p50/p95/p99 and sampled Node RSS. The elapsed time covers partition reads, digest checks, native process execution and checkpoint comparison. It excludes capture ingestion, archive generation, and the native processes' memory usage.

When the CLI advertises checkpoint-chain support, audit runs continuously in one native process and compares its snapshots with stored terminal checkpoints. Older compatible CLIs fall back to replay from the preceding checkpoint. This provides a check that independently replaying a partition from its stored state produces the same book as sequential replay.

Use `observe STORE ID CONFIG_JSON` to sample published quote and depth features. The configuration has a `depthLevels` count from 1 to 20 and up to 32 increasing `sourceCutoffs` as exact decimal strings. The report includes spread, top-of-book and depth imbalance, and depth levels at the last observed book event through each requested cutoff. Unavailable quote metrics stay null. Depth rows exclude order IDs.

Use `identity STORE ID REGISTRY_JSON` to check the session against the point-in-time instrument identity registry. A study plan can also provide `identityRegistry`. The study then checks that one registry entry covers each session and was known at its start, and binds the registry fingerprints to the evidence.

For gzip-compressed captures use `ingest-gzip` or `ingest-moldudp64-gzip`. Decompression streams into the same frame validation path. The manifest source hash and byte count refer to the original compressed file, so use that file for source verification and independent reference binding.
