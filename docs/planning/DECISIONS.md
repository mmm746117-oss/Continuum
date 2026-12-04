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

- D-local-10: Test real competitor terrain integrations incrementally. Durably uses SQLite BLOB payloads and named step checkpoints, with idempotent handling of the payload/ack gap. Icechunk first uses the already validated native filesystem backend to isolate tensor and snapshot semantics from the unvalidated browser custom storage backend. No cross-host performance ranking or equivalence claim. Pin direct versions from actual preflight logs; capture lockfiles for later reproducibility. Preserve raw baseline and all original gates.

- D-local-11: Both competitor terrain jobs have passing preliminary evidence; prioritize browser Icechunk custom backend rather than creating a new product. Strict IndexedDB object CAS and immutable payloads are provisional backend choices. Native and browser timings cannot establish a speed ranking. No M0 gate change.

- D-local-12: Do not rewrite the validated native terrain runner until Icechunk WASM custom persistent storage passes. Isolate failure using built-in memory, custom volatile callback, and instrumented strict IDB controls. Add source inventory without inventing Astra's formal counting rules. Keep any diagnostic failure visible; no volatile fallback as a durable competitor.

- D-local-13: Cap Icechunk browser debugging after reproducible custom callback failure independent of IndexedDB. Use same-runner exploratory timing of available browser references; do not claim equivalent durability or use incomplete source counts to pass investment gate. Remove unreliable standalone scanner token metric. No scope expansion.

- D-local-14: Exercise an actual Chromium quota override rather than claiming disk-full behavior from simulated error text. Keep the old-root and restart oracle assertions. Document reusable reference recipe and neutral pilot questions; no outreach or evidence claimed. Avoid redundant competitor test triggers. No architecture or gate change.

- D-local-15: Record all paired trials, separate exploratory speed ratios from the formal acceptance threshold. CDP quota metadata alone is insufficient evidence of enforcement; require observed IDB rejection with bounded filler and preserve failed/inconclusive results. No gate change.

- D-local-16: Bound quota fault investigation to two failed diagnostics. Retain manual execution and honest failure evidence. A separate transaction-rejection and publication-abort test checks rollback without pretending disk exhaustion. Hold at M0; stop speculative scope expansion until external gate inputs exist.

- D-local-17: Record passing transaction rejection/publication rollback evidence. End bounded engineering follow-up; retain HOLD because external gate inputs are absent. No quota success, formal M0 passage or M1 approval claimed.

- D-local-18: Complete original dossier obtained. Preserve preliminary fixture and traces; create distinct uint16/256²/three-level M0 protocol fixture and independent Python oracle. Seed/mixer/edit/stream header explicit implementation choices. Reconcile actual gate instead of retroactively qualifying provisional results. HOLD, no M1.

- D-local-19: Corrected kernel and Python oracle passed CI. Separate corrected raw store and browser lab preserve prior namespace; verify golden per-tile hashes before publication and observe canonical stream via independent external reader. Track reservations with event trace; full instrumentation and physical parity pending. No SDK or flagship work.

- D-local-20: Physical guided and batch WK evidence revalidated against independently generated direct-window outputs and replay arithmetic. End unchanged repeat testing. Retain original M0 HOLD; close out reference engineering and document usable recipe. Reopen investment only on actual missing evidence or explicit revised scope, not generic test success. See M0_CLOSEOUT.md.
