# DataCore private MBO import increment

Status: development, validation pending. Canonical Jira issues KAN-100, KAN-102, KAN-103 and KAN-104; cumulative PR #25.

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
- sourceSha256: lower-case SHA-256 of original provider material, supplied by the operator (not independently verified here)
- capturedAt: UTC ISO timestamp with milliseconds, at or after session close
- rightsReference: local entitlement reference, not a credential or confidential agreement text
- permittedUse: private-offline-research
- redistribution: false

The importer reuses event validation; the persisted source retains operator-import identity and is explicitly operator-declared-unverified. The synthetic public fixture is not relabeled. The importer records event checksum, complete canonical dataset checksum, identity, session, gap ranges and rights declaration. The full hash includes metadata; same ID and content is idempotent, a conflicting ID is rejected. Catalog/read recomputes and checks the manifest. Private files are exclusively published via same-directory hard link; the directory and ACLs remain the operator's responsibility. No cryptographic signature or hostile-local-user security is claimed.

## Remaining gates

- KAN-100: canonical cross-asset instrument and venue identity, source-specific event contracts.
- KAN-102: entitled provider decoder, original source checksum verification and venue sequence/snapshot reconciliation.
- KAN-103: append-only Parquet/Arrow archive, scalable storage and analytical query service.
- KAN-104: authenticated dataset catalog and entitlement controls before server exposure.
- KAN-110/111/113: bounded historical event-clock simulation, order lifecycle and cash/position ledger.
- KAN-172/173: actual licensed market data and native reconstruction validation.

This local storage increment is not full DataCore acceptance. All licensed data, redistribution, provider-specific semantics and real-market validation remain gated. The three unit tests are added for CI; no claim of executed tests is made in this document.

## Local Parquet and analytical queries

With the existing private store populated, install the worker dependencies into a Python virtual environment using `apps/ml/requirements-private-mbo.txt`. Set `PRIVATE_MBO_PYTHON` to that environment's Python executable if it differs from `python3`.

```sh
node scripts/private-mbo.mjs archive /absolute/private/store DATASET_ID
node scripts/private-mbo.mjs query /absolute/private/store DATASET_ID VENUE INSTRUMENT_ID SEQUENCE
```

The archive command verifies the JSON store, writes an Arrow table with the full manifest in Parquet metadata, and publishes the checked result under a content-addressed filename in the private directory. Repeating the command verifies the existing archive. Query requires the matching venue and instrument and returns action counts through the inclusive sequence cutoff. The worker verifies schema, manifest, exact ordered events and nanosecond precision before running parameterized DuckDB SQL with external access disabled. Output includes a Parquet byte checksum. Query still requires the original normalized JSON for verification. Keep both files private.
