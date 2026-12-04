# Recoverable local artifact reference recipe

This is a feasibility reference, not a general-purpose SDK. It supports the fixed 2048 × 2048, signed 16-bit terrain fixture and exactly one controlled edit. It does not yet accept arbitrary user files or export a standalone artifact.

## Choose the smallest adequate existing approach

- Raw Worker + IndexedDB: one origin and database, serial units, strict transaction durability requested. Stores tile payload and frontier together, fences stale writers by epoch and publishes a logical generation pointer only after validation. Demonstrated on Chromium and preliminary iPad Safari/WKWebView exercises.
- Durably + SQLocal: named steps and SQLite BLOBs, idempotent payload keys across the payload/ack gap, logical publication row. Passed provisional Chromium recovery. Requires cross-origin isolation for this integration; physical offline recovery and equivalent writer fencing are not established.
- Icechunk: native transactional snapshot integration passed. Browser custom storage callback failed in the tested version; no durable browser support claim.

## Reuse the experiment
Read bench/terrain.ts and bench/oracle.ts for exact deterministic fixture and independent oracle. Read bench/store.ts and bench/worker.ts for raw commit and recovery behavior. The tests/browser_test.py harness exercises transaction abort, before/after commit interruption, offline relaunch, stale writer and integrity failure. See bench/competitors/README.md for the real alternative integrations.

Run npm install --ignore-scripts, npm run build and node --test tests/kernel.test.mjs. Serve dist over localhost or HTTPS. For a clean Chromium test use Python 3.12, Playwright 1.57.0 and its Chromium installation, then python tests/browser_test.py. On a device preserve the same origin and website data.

## Integration invariants
- Bind a real workload to a sealed input identity and operator version before reuse; the fixed fixture only demonstrates a limited identity contract.
- Choose deterministic work units and a conservative all-at-once reservation. Native/browser/library allocations are not covered by the reference ledger.
- Keep immutable versioned payloads and a durable frontier; acknowledge only completed commits.
- Keep a previously published artifact visible until every required new unit has committed and verified.
- Fail explicitly on unsupported storage, lost identity, quota failure and corruption. Do not substitute a volatile store or delete an old root to hide a failure.
- Add cleanup, streamed ingress/egress, independent workload evidence and host-specific tests before making a production claim.

The raw recipe is available for inspection and adaptation. No public package is justified by the current M0 evidence.
