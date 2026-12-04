# Competitor integration preflights

These probes execute actual dependencies, not simulated competitors. They intentionally do not produce comparative benchmarks or pass the M0 gate.

- Durably: run a two-step job using the documented SQLocal/OPFS backend on a cross-origin-isolated localhost origin. Reopen the completed job in the same persistent Chromium profile and verify output. This is graceful restart, not a fault or terrain workload.
- Icechunk: commit and reopen a tiny integer array using the native local filesystem binding. This is only a package/API smoke test; the browser's custom persistent backend and its transactional conditional writes remain unimplemented.
- Dependency versions are selected by the registry during preflight and captured in the generated lockfile and npm list. Freeze exact compatible versions before comparative testing. Keep these experimental dependencies separate from the raw baseline.

Sources: https://coji.github.io/durably/guide/spa-mode.html and https://icechunk.io/en/latest/reference/icechunk-js/. Ordinary GitHub Pages cannot configure the required COOP/COEP response headers for Durably; use a separately qualified HTTPS origin with those headers. Do not assume an injected service worker or an alternate native backend is equivalent.

Next after dossier reconciliation: use the same deterministic terrain workload and equivalent transactional publication, budget, fault schedule and verification; measure application-owned orchestration. Do not count these tests as the approved Durably/Icechunk comparisons.

## Provisional real workload integrations

The separate terrain workflow runs both with the same compiled fixture, six levels, independent oracle and 8 MiB application reservation policy. Durably uses actual named durable steps and immutable SQLocal BLOBs, storing only keys in step results. An interruption after payload commit but before step acknowledgement must reuse the payload; an interruption before write must replay only that work. Publication is a single SQL statement; the job is limited to two deterministic generations. The harness closes a persistent Chromium context and relaunches online, measures lease wait as part of resume elapsed time, and verifies the prior root during edit. It does not establish physical offline launch, SQLocal internal memory bounds, or fully equivalent writer fencing.

Icechunk uses native local storage, fixed Zarr arrays, SHA-256 per tile, and one committed snapshot spanning tile data and frontier. A logical root is stored in the same array metadata state. The separate child processes exercise interruption before/after commit and verify the complete old and new roots. Native memory, filesystem durability and browser custom storage remain distinct, so timings must not be ranked against browser results. Both integrations are initial references, not optimized or preregistered comparisons. Exact package versions are pinned to the successful dependency preflight; transitive lockfiles are captured by CI.

References: https://coji.github.io/durably/api/create-durably.html ; https://sqlocal.dev/api/sql ; https://icechunk.io/en/latest/reference/icechunk-js/ . No application orchestration reduction is claimed until code counting rules and equivalent durability are established.
