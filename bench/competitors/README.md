# Competitor integration preflights

These probes execute actual dependencies, not simulated competitors. They intentionally do not produce comparative benchmarks or pass the M0 gate.

- Durably: run a two-step job using the documented SQLocal/OPFS backend on a cross-origin-isolated localhost origin. Reopen the completed job in the same persistent Chromium profile and verify output. This is graceful restart, not a fault or terrain workload.
- Icechunk: commit and reopen a tiny integer array using the native local filesystem binding. This is only a package/API smoke test; the browser's custom persistent backend and its transactional conditional writes remain unimplemented.
- Dependency versions are selected by the registry during preflight and captured in the generated lockfile and npm list. Freeze exact compatible versions before comparative testing. Keep these experimental dependencies separate from the raw baseline.

Sources: https://coji.github.io/durably/guide/spa-mode.html and https://icechunk.io/en/latest/reference/icechunk-js/. Ordinary GitHub Pages cannot configure the required COOP/COEP response headers for Durably; use a separately qualified HTTPS origin with those headers. Do not assume an injected service worker or an alternate native backend is equivalent.

Next after dossier reconciliation: use the same deterministic terrain workload and equivalent transactional publication, budget, fault schedule and verification; measure application-owned orchestration. Do not count these tests as the approved Durably/Icechunk comparisons.
