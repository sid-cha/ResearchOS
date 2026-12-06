# ResearchOS Workbench architecture decisions

**Status: proposed for Sprint 9.** These four records describe the intended architecture and the evidence required for adoption. They are based on `main` at `238ee1dd3441798199adfccb40d9141ae6d3fd1a` and the [master blueprint proposal](https://github.com/sid-cha/ResearchOS/blob/0ce461f844b687774c734cf6e1479f2b4b44df3e/docs/RESEARCHOS_MASTER_BLUEPRINT.md).

## 1. Modular monorepo and application boundaries

**Context.** TradeScope serves the current workstation and provider adapters from its Node application. The repository also contains an optional Java metric snapshot bridge, a separate Next application and Python research code. The integration strategy defines milestones M1–M6 for the eventual shared application. [Repository overview](../../README.md) · [Integration strategy](../RESEARCHOS_INTEGRATION_STRATEGY.md)

**Decision.** Extract shared interfaces and computation from existing applications when a workflow calls for reuse. Keep TradeScope as the workstation entry point during extraction. Node owns browser delivery and provider transport today. Python owns research implementations and evaluation, and C++ is a candidate for measured computation bottlenecks. Move durable workflows to the Java API and PostgreSQL after local and central repository parity is demonstrated. Migrate routes to the Next shell after their data and workflow boundaries stabilize.

**Acceptance.** Verify existing deep links, source and availability labels, theme, and the affected browser workflows when extracting a module. Compare calculation inputs and results across callers. Verify browser and streaming parity before moving a route to the shared gateway.

## 2. Immutable data and point-in-time evidence

**Context.** The local event archive stores immutable revisions using the recorded local capture clock. The local evidence ledger maintains a hash chain. The Java metric snapshot bridge updates records for a matching observation identity. [Event archive](../../apps/tradescope/lib/event-archive.mjs) · [Evidence ledger](../../apps/tradescope/lib/evidence-ledger.mjs) · [Snapshot bridge behavior](../../apps/tradescope/docs/MONITORING_ATLAS_STORAGE.md)

**Decision.** Add versioned dataset manifests and append-only evidence revisions. Keep source identifiers, source-native timestamps and precision, occurrence/publication/observation times, provenance, coverage and availability. Derive historical visibility from the recorded knowledge clock for the declared source and use case. Record a late import at its actual observation time and preserve any provider publication timestamp as a distinct field. Preserve checksums and explicit entitlement and retention metadata with each dataset manifest. An experiment references its exact input manifests, revision IDs, code commit, cutoff, parameters and applicable seed. Instrument references keep provider namespace and effective dates. Preserve current ticker compatibility keys and distinguish issuer IDs from security IDs.

**Acceptance.** Reimport the same fixture twice and compare counts, checksums and observation times. Append a correction and verify that reruns before its recorded knowledge time still use the original revision. Verify that a retrospective import does not alter an earlier local cutoff. Surface unavailable data and applicable retention boundaries in reads and exports.

## 3. Native engine bridge

**Context.** TradeScope's intraday research path calls the QuantCore adapter. The adapter uses the JavaScript reference for the canonical response, optionally invokes the native CLI, merges native results and identifies the selected engine. The current CI workflow requires native parity when the binary is built. [Server wiring](../../apps/tradescope/server.mjs) · [QuantCore adapter](../../apps/tradescope/lib/quant-core-adapter.mjs) · [Parity workflow](../../.github/workflows/tradescope-node.yml)

**Decision.** Keep the CLI boundary for the first native integration. Give new engines versioned inputs and outputs and name the engine implementation in run provenance. A fallback is valid when a reference implementation can calculate the same contract from the same inputs. Return an explicit unavailable result if neither implementation can satisfy the request. Consider a library or worker after profiling the complete request path, including CLI startup and serialization.

**Acceptance.** Require native execution in parity checks. Compare outputs against the reference for representative inputs, boundary cases and abstentions, using documented tolerances where needed. Verify visible engine provenance when a binary is absent or fails. Benchmark both implementations on the same workload before changing the runtime boundary.

## 4. Local and hosted storage

**Context.** TradeScope's local workflow state is stored on disk, and the optional Java bridge persists metric snapshots in PostgreSQL. The static preview packages allowlisted public files. [Local storage and bridge](../../apps/tradescope/docs/MONITORING_ATLAS_STORAGE.md) · [Static preview build](../../apps/tradescope/scripts/build-static.mjs)

**Decision.** Keep local research supported. Design local and hosted repository adapters around a shared domain contract. Use private dataset objects and manifests for bulk data and PostgreSQL for hosted identities, workflow records and transactional metadata. Hosted access requires authenticated workspaces, entitlement checks, audit attribution, backup/restore and durable job execution for background workflows. During a migration, each domain has a single writable repository. Report a failed central write explicitly so it can be retried against the same authority.

**Acceptance.** Stage one domain at a time. Verify repeatable import, preserved IDs and timestamps, checksums, local/central read and write parity, and isolation between two hosted workspaces. Exercise failed transactions, rollback and restore, and reconcile writes made after cutover before reopening the previous repository. Keep provider credentials and private datasets outside public builds and exports that lack the required access rights.
