# Continuum | Research and investment decision

4 December 2026 · Planning milestone · No implementation or benchmark results

## Executive decision

**Narrow. Do not fund a general-purpose browser processing runtime. Fund at most one eight-day feasibility experiment, with two days of contingency, before considering an implementation.** The remaining product hypothesis is a small library for developers who need to build large, derived binary artifacts from local inputs, resume after a lost browser context and expose a complete result under a declared working-memory budget. The case for a separate package depends on comparative evidence from the M1 iPad Air 5.

Three findings drive the decision. Mediabunny already has a draft recoverable converter and a maintainer-proposed append-only alternative. Durably already resumes browser jobs with a SQLite/OPFS backend. Cubed already plans chunk work against memory limits, while Icechunk's JS implementation provides transactional array snapshots. An application can also commit bytes and a cursor together in one IndexedDB transaction. A generic scheduler, browser checkpoint engine or second media pipeline would compete with these capabilities immediately. [Mediabunny draft](https://github.com/Vanilagy/mediabunny/pull/561) · [Maintainer discussion](https://github.com/Vanilagy/mediabunny/issues/560) · [Durably SPA](https://coji.github.io/durably/guide/spa-mode.html) · [Cubed](https://cubed-dev.github.io/cubed/computation.html) · [Icechunk JS](https://icechunk.io/en/latest/reference/icechunk-js/) · [IndexedDB](https://www.w3.org/TR/IndexedDB/)

The first buyer of the idea should be an engineer who currently maintains separate buffer, checkpoint, version and output-publication logic. The proposed contribution is a **testable adapter contract**: declare a bounded deterministic unit, reserve its entire working set, commit its bytes and recovery frontier together, and make only complete artifact generations visible. Test whether this removes at least half the workload-side orchestration while staying within 25% of the fastest equivalent durable baseline on cold completion time and meeting absolute correctness and working-set requirements. This is a product and integration hypothesis. Research found substantial algorithmic prior art.

## Reading map

| Planning question | Deliverable |
|---|---|
| What already exists, which problems are documented, who is active, what can be reused, and what are the licenses? | [Competitive evidence and status by project](RESEARCH.md) |
| How did the initial architectural decision weigh the closest alternatives? | [Astra decision review](ASTRA-REVIEW.md) |
| How do memory ownership, transactions, schema, security, cancellation and recovery work? What does integration look like? | [Architecture, API and three integration examples](ARCHITECTURE.md) |
| Which flagship, controls, fault schedule, datasets, instrumentation and thresholds would decide the question? | [Benchmark preregistration](BENCHMARKS.md) |
| What is the first ticket, who does it, how much could it cost, and how would CI, real-device validation and a release work? | [Prioritized implementation and release roadmap](ROADMAP.md) |
| Where can another developer resume? | [Project status](PROJECT_STATUS.md) · [Decisions](DECISIONS.md) · [Known issues](KNOWN_ISSUES.md) · [Agent guide](AGENTS.md) · [Changelog](CHANGELOG.md) |

## Market and adoption assessment

The best early users are maintainers of offline terrain or imagery editors, scientific instruments and local creative tools with **mutable, private input and expensive rebuilds**. A session can end while a user is away, and replaying everything may cost them minutes. A customer who only views static maps can serve prebuilt overviews. A customer executing named business steps should try Durably. A columnar analytics app should first try DuckDB-Wasm. A media exporter should first try Mediabunny's streaming targets and the recovery proposal. For cheap one-pass file transforms, repeating a streaming pass may cost less than persisting hundreds of MiB. [GeoTIFF.js](https://geotiffjs.github.io/geotiff.js/) · [Durably](https://coji.github.io/durably/guide/spa-mode.html) · [DuckDB-Wasm](https://duckdb.org/docs/stable/clients/wasm/troubleshoot) · [Mediabunny output](https://mediabunny.dev/guide/writing-media-files)

Public evidence shows actual failures and interest in reducing I/O; it does not give a market size or demonstrate willingness to adopt. Before M1, ask two independent maintainers for an interrupted local job, current workaround, source sizes, time lost, acceptable recovery latency, storage headroom and the code that coordinates these concerns. Record rejection reasons as well as positive interest. Seek permission before collecting datasets. Demand confirmation requires two willing pilot users and a second independent workload/integrator before general release. No outreach was conducted.

Open source adoption depends on portability, inspectable failure behavior, a small dependency footprint and an integration that can be removed easily. Publish the fault harness and baseline even if the standalone product fails. For existing-library maintainers an upstream storage adapter or device qualification suite may have higher value than a new runtime.

## Novelty and exclusions

| Candidate idea | Feasibility, prior art and decision |
|---|---|
| Managed memory and buffer lifetimes | Feasible for cooperative, runtime-owned byte buffers. Dask separates managed/unmanaged memory; Cubed estimates per-task memory. Experiment with an auditable all-at-once reservation covering input, output, scratch, verification and write handoff. Total browser memory lies outside that contract. |
| Persistent graph, incremental recompute, content-addressed data | Salsa, Adapton, D2TS, Cubed and Icechunk cover substantial territory. Test immutable, versioned work keys and six fixed dependency levels. A general dynamic DAG, global CAS/dedup service and persistent scheduler add unjustified complexity. |
| Checkpointing, replay, atomic publication | Feasible at adapter-declared semantic boundaries with local transactions. Durably, Flink, Icechunk and media PR 561 establish precedent. Test one-transaction logical publication, input identity and bounded redo. Arbitrary JS stacks, process state and external side effects cannot be snapshotted generically. |
| Adaptive chunking/concurrency | Chunk boundaries affect identity and restart. Keep fixed shapes and one worker for determinism, mobile thermals and a calculable replay bound. Consider a measured controller only if fixed settings fail a real second workload. |
| Spilling and zero-copy | Read immutable chunks on demand and release them after commit. Compare OPFS if required. Structured transfer can avoid one JS-level copy; encoding, storage and browser internals can allocate copies. CPU/GPU memory migration and generic mid-kernel spilling are excluded. |
| Capability negotiation and backend selection | Probe required behavior up front. Disable unavailable optional adapters, give typed storage errors and never silently claim resumability in volatile mode. Defer adaptive CPU/GPU/Wasm selection and GPU resource replay until profiling demonstrates a benefit. |
| Portable manifests, device migration and distribution | Use a versioned local schema and deterministic encoding. A full export/import format must handle dataset rights, missing inputs, storage identity, codecs and operator compatibility. Cross-device migration, distributed scheduling and native hosts have no MVP justification. |
| Transactional media output | Credible need with particularly close prior art. Examine existing draft, append-only file recovery and disk-backed remuxers. Codec state, time bases and codec/driver variability are significant confounders for the first test. |

## Minimum viable library, if the experiment passes

One ESM package, a static dedicated worker, one serial namespace writer, immutable chunk inputs and a typed operator registry. Provide bounded staging, reservation-based backpressure, committed progress, pause/cancel/resume, cold discovery, read-only inspection, versioned outputs, a streaming reader and explicit cleanup. The first supported host pair would be verified iPad Safari and one named persistent WKWebView. The default budget is a documented policy in bytes. Operation correctness covers context termination while the origin, supported operator and immutable source survive.

Use TypeScript for orchestration, storage and small integer kernels because the host APIs are JS-native, buffers are explicit and the same worker can execute the baselines. Start with IndexedDB for a short single-database commit spanning bytes and metadata. A split OPFS store increases the number of failure windows and should earn its complexity in measured sustained I/O. Skip SharedArrayBuffer, Rust, WebGPU, WebCodecs and framework dependencies in core. Benchmark each as an optional leaf only if it helps a measured workload. Exclude React bindings, transactionally updating external user files and opaque third-party state from the MVP.

## Flagship and proof of value

An offline terrain editor builds six levels of exact min/max summaries of a **512 MiB** elevation raster with a **32 MiB** managed budget. Interrupt, relaunch, discover the interrupted build and recover a verifiable output. Edit one source tile and rebuild exactly its six ancestors. At this size the output is **341.25 MiB**. Staging already requires **853.25 MiB of payload capacity** for input plus one complete output before metadata, old versions or export copies. That cost alone can disqualify the design on a nearly full iPad. Use a 2048² fixture first. Physical quota measurements and whole-file ingress/egress timings are part of the decision.

The integer reduction gives a byte-exact oracle and a known minimum invalidation set. It exercises ownership, durable intermediate data, generations and selective repair without dependence on a codec. It also gives the skeptical baseline every opportunity to win: an experienced engineer can implement the same operation with a single Worker and a small database. The stronger alternative for a Zarr user may be Icechunk with a local store. The complete system wins only if users have materially less integration work after accounting for dependencies, source staging and device limitations.

## Main risks and response

| Risk | Consequence | Mitigation and kill criterion |
|---|---|---|
| Existing stack already satisfies the contract | Months spent duplicating a cheap adapter | Build the raw and packaged references first. If an existing small integration satisfies the physical tests and adoption needs, publish the recipe or contribute upstream. |
| Input identity or a lost acknowledgement is mishandled | Plausible but wrong output | Sealed manifests, versioned work keys, epochs and transactional publication. One stale/mixed root blocks release. |
| Actual storage exceeds quota, writes amplify, host is nonpersistent | Lost input or impossible local build | Measure storage floor, support explicit space failure, keep prior root, test actual host and note eviction. Stop if target workflow cannot afford storage. |
| Budget changes the counter but not the user's experience | A tidy ledger masks native allocations or jank | Charge all known copies, stress simultaneous claims and slow writers, measure process/host behavior where available, test 8 MiB and 32 MiB. Never advertise an OS-level guarantee. |
| Replay or durability overhead dominates useful work | Slow or unnecessary library | Compare optimal streaming, equal-durability and real interrupted wall times. Reject excessive overhead or negligible observed redo savings. |
| iPad/WK testing unavailable or synthetic workload has no adopter | Attractive desktop graphs with little product value | Hold at M0 for physical evidence; require independent integration and actual workload. Review targeting before further spend. |

## Repository shape and handoff

This directory currently contains planning documents only. After M0 authorization put the fixture/oracle, baselines, fault harness, shared traces schema and reproducible runner under `bench/`; use `demo/` for the offline test page and `device/wk-host/` only for the qualification host. Create `src/` for a product **after** M0, with worker/transport, store, execution and public API modules where responsibilities first exist. Keep small golden fixtures under `fixtures/`, sanitized measured data under versioned `bench/results/`, docs under `docs/` and release jobs under `.github/workflows/`. Avoid separate packages until an independently usable module emerges.

## Decision after each gate

1. **Now: Narrow.** The evidence supports one feasibility ticket. There is no performance, correctness, platform-support or product-market-fit claim for Continuum.
2. **After M0: use existing / stop / test a candidate.** Advance only with demonstrated physical recovery in both primary contexts, evidence of application-owned complexity after trying existing alternatives, and a plausible user with a recurrent cost. A blocked device test leaves this decision open. Spending limit is ten engineering days.
3. **After M1: package, upstream or stop.** Require every integrity, memory, replay, speed and integration gate. In particular, publish the actual comparison showing ≥50% less application-side orchestration against the best equivalent baseline. A comparable existing adapter wins the investment decision. Independently replicate before a public library claim. [Acceptance criteria](BENCHMARKS.md)
