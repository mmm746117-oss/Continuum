# Experimental Core roadmap (separate from original M0 gate)

Owner accepted proceeding with personal experimental product development in the conversation after M0 closeout. This is a deliberate scope revision, not a formal M0 pass or authorization under the original investment criteria. Retain the original reference and reports; no public readiness/adoption or flagship claims.

## E1: reusable local binary DAG (first slice)
- TypeScript library with declarations, caller-supplied fixed-size byte sources and deterministic operators, explicit version/config and topologically ordered dependencies.
- IndexedDB strict transaction commits payload + frontier; epoch fencing; pin old published root until full verification; resume same plan; reject wrong source; reuse nodes by deterministic dependency fingerprints.
- Cooperative per-unit buffer reservation; serial execution, caller-declared scratch, cancellation; visit published outputs one chunk at a time. Metadata and callback allocations not included; no global process RAM guarantee.
- Real browser tests with independent arithmetic expectations, changed node counts, version invalidation, cancellation, concurrent writers, pending-plan discard, corruption, pinned readers and second small transform. CI must pass before promotion.

## E2: scale and integration
Choose a real workload, implement chunked file ingress/export, bounded metadata and streaming digest, storage retention/GC, worker integration and crash/abort tests. Test large inputs incrementally; target the original 512 MiB / 8 MiB challenge only when accounting covers the claimed boundaries. Compare against conventional streaming. No new device tests until a useful integrated batch exists.

## E3: distributable experimental SDK
Package API, examples, compatibility matrix, docs, reproducible release tests; independent integration/adoption evidence before public stability claims. Keep original qualification gaps visible.

Current E1 limitations: 1024 nodes, topological caller order, maximum 64 dependencies/node, 64 MiB/node or scratch declaration, serialized builds with stale writers fenced, full manifest state updated on every commit, no GC (abandoned and historic payloads retained), no arbitrary file importer, no untrusted callbacks, no general scheduler, no external oracle for arbitrary compute outputs (stored digest detects accidental corruption, not coordinated replacement of metadata and bytes). Source identity verified against caller's digest. Purity and operator version discipline are caller responsibilities. This is not the validated fixed-terrain worker; original demo is untouched.

## E2 first implementation
E1 CI run 47437152936 passed all 11 tests and original reference regression 47437152828 passed. Added same-size Blob transforms with bounded slice scanning and per-chunk fingerprints, incremental actual stream SHA-256, backpressured output sink, key-only paged cleanup and transactional durable reader pins. Tests add 32 MiB+17-byte workload with independent WebCrypto/full byte oracle, one-chunk edit, warm repeat, actual worker termination at a paused committed frontier, cleanup with concurrent pinned reads and pending writes, abort/error paths, and hash boundary vectors. This is a synthetic file integration, not an independent real-world adopter or 512 MiB flagship. Metadata still bounded at 1024 nodes, manifest rewrite per commit remains; no automatic pin expiry/cleanup policy. CI pending.

## E2 asset integration and initial E3 packaging
E2 first CI 47460956417 passed all 19 report rows (18 test cases plus one metrics row); original regression 47460956314 passed. Verified 32 MiB+17 bytes, 65 chunks, 2,101,248 scan reservation peak, 4,198,400 build reservation peak, one edited chunk transformed, zero repeat compute. Actual worker termination test passed (not OS process death).
Added deterministic standard stored ZIP32 asset pack plan with safe paths, CRC32 and stable chunk identity, incremental source reuse and streamed SHA-256. Added independent Python zipfile checks, interrupted edit / old root / resumed archive and local private SDK tarball install/typecheck. CI pending. No external project changed; no public release/license selection, no 512 MiB claim. This is a practical integration example, not independent adoption.

## Studio application and larger automated scale exercise
Asset integration / private SDK run 47461283115 passed browser tests, independent Python ZIP checks and local consumer install/typecheck; original reference regression 47461283110 passed. Added `demo/core-lab/` standalone browser application with real file selection, worker build/resume/cancel, inspected root/frontier, explicit discard/cleanup, streamed save or capped Blob download and one-tap isolated five-case self-test with actual worker termination. Added UI/ZIP download verification and 128 MiB synthetic transform with independent Python digests, checkpoint resume, one-chunk edit and zero-compute repeat. CI and Pages deployment pending; no external app repository modified, original host untouched, no 512 MiB claim or general release.

## Scale checkpoint
Core Studio UI, 128 MiB scale and SDK package tests passed run 47461638923; provisional regression 47461638780 and Pages deploy 47461638768 passed. 128 MiB took 30977.8 ms for the entire multi-phase test; independent Python digests agreed, one edited chunk, zero repeat kernels, 4198400 peak declared build buffer bytes. Core Studio live at `/Continuum/core-lab/`. Raised shared graph cap to 2048 and added separate 512 MiB synthetic XOR workload (683 chunks, maximum 768 KiB, 8 MiB buffer budget). Pending CI. No original terrain flagship or total process RAM claim; metadata remains bounded but full manifest rewrites remain. Physical Core testing and public licensing/adoption are outstanding.

## Local alpha acceptance
Defined a bounded completion checklist in `ALPHA_ACCEPTANCE.md`. Added Firefox/WebKit Core and Studio regression workflow, alpha.2 tarball checksum/build metadata and real browser test from the unpacked package. Original M0 HOLD and public-readiness constraints remain. No registry publish, license grant or new physical test performed. 512 MiB result pending at review.
