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
