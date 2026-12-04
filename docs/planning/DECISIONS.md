# DECISIONS — local supplement, not Astra's original file

- D-local-01: No change to original scope or investment gates. Work is restricted to the first small reference baseline under `bench/`; no production package or `src/`.
- D-local-02: Provisional fixture constants (128² tiles, signed i16 little-endian, fixed coordinate function, one source tile at x=3/y=5) selected to match the accessible plan's 2048² / six-level shape and size arithmetic. Exact preregistration absent; these are not authorized replacements for it. The edited tile is filled with -32768 and is intentionally a deterministic test case.
- D-local-03: Use TypeScript + static module worker + IndexedDB strict durability and transactional frontier, as directed by the master plan. Fence every transaction using an epoch; no attempt at general concurrent scheduling. Use immutable generation-specific keys and a single logical root. These are reference implementation choices, not a finalized public API.
- D-local-04: Browser tests and competitor package installation blocked by the environment. Do not change the baseline, fabricate results, or downgrade durability to pass. Supply reproducible tests and retain gate as HOLD.
- D-local-05: Keep qualification host, competitor adapters, large trial and production library pending. The exact WKWebView protocol must come from the original dossier. Existing plan remains authoritative.

- D-local-06: CI runner compatibility fix: initial run 47405450466 failed at Playwright Chromium installation on Ubuntu 26.04. Pin Ubuntu 24.04, retain Playwright 1.57.0 and the full browser suite; use the managed browser by default for reproducibility. No benchmark or product architecture change.
- D-local-07: Move internal planning and handoff documents to `docs/planning/` while keeping the original master plan bytes and history. Keep the root README focused on use and testing.

- D-local-08: Provisional qualification host uses WKWebsiteDataStore.default(), fixed deployed HTTPS origin, app-bound domain and no alternate cache/data fallback. This is a device test host only, not a production runtime. A host build is not proof of persistence; use actual cold relaunch tests. Original dossier may require reconciliation.
- D-local-09: Preserve the existing reference qualification workflow. Competitor dependency probes are separate and explicitly not equal-durability or performance comparisons. Durably documents cross-origin isolation; Icechunk browser custom storage must honor conditional writes. No M0 gate change.
