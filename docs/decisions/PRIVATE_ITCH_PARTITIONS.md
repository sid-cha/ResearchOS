# Private ITCH partitions

`node apps/tradescope/scripts/private-itch-partitions.mjs ingest STORE CAPTURE METADATA [PARTITION_EVENTS]`

Use a private store and operator-owned ITCH length-prefixed payload file outside the checkout. Metadata uses the same instrument, capture date and rights fields as the bounded ITCH importer. Build MarketCore before ingestion.

The ingest reads the capture in chunks and projects one instrument while maintaining absolute frame and event sequence numbers. Each partition holds at most 4,096 events and a terminal MarketCore checkpoint. Both events of a replacement remain in one partition. Each partition includes the previous file's SHA-256 digest. The manifest binds all partition digests and the exact capture bytes and records whether an end-of-messages marker was observed.

The manifest is published last. Consumers should treat a directory without it as incomplete. An existing dataset directory is left intact. If a process is interrupted and leaves a directory without a manifest, use a fresh dataset ID or remove the abandoned directory after inspecting it.

This path accepts length-prefixed payload files. Transport continuity is unverified. Packet-stream ingestion, representative performance qualification, and integration with Parquet and the multi-session study remain open.

Use `audit STORE ID` to verify every partition digest and reconstruct every terminal checkpoint in order. Use `replay STORE ID SEQUENCE` to obtain a book snapshot at a source-frame boundary from the selected partition and its predecessor. Replay verifies the manifest and the files it opens. Run the full audit to verify the complete chain. A cutoff inside an atomic replacement is rejected.
