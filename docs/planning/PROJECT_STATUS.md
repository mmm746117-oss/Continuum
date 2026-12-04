# PROJECT_STATUS — local handoff supplement (0.0.1)

Status: **Narrow / M0 incomplete / HOLD.** The original Astra status file was not accessible; this supplement records actual work and must be merged with it. No permission to start M1 or release a package.

## Completed and verified here
- Read the uploaded MASTER_PLAN.md; retained it unchanged.
- TypeScript 5.8.3 compilation and static demo packaging passed.
- Node 22.16.0: 4/4 kernel checks passed (`bench/results/kernel-local.txt`). Whole base and edited artifact are byte-exact against the independent oracle; six output work keys selected. SHA-256 changed on a byte flip. Calculated reservation maximum 1,314,816 bytes; not observed peak.
- Implemented raw IndexedDB store, deterministic serial worker, fault injection controls, offline shell, logical generation publication, browser qualification test script and CI configuration. These runtime behaviors are unverified here.

## Blockers and outstanding work
- The full planning dossier ZIP, ROADMAP, BENCHMARKS, ARCHITECTURE, AGENTS, original DECISIONS, PROJECT_STATUS, KNOWN_ISSUES, RESEARCH and CHANGELOG were not accessible. Search returned only MASTER_PLAN. Do not infer exact preregistered fault schedules, counting rules or API details from this scaffold.
- Browser test launch succeeded but navigation returned ERR_BLOCKED_BY_ADMINISTRATOR. No actual browser timings, IndexedDB fault outcomes, quota results or cold recovery measurements.
- npm registry lookups failed EAI_AGAIN. No Durably/Icechunk packages retrieved or validated. No adapter implementation or claims of equivalence. Do not substitute a fake adapter.
- Physical Safari and persistent WKWebView qualification not performed; no IPA. Named host/origin strategy and exact test steps need the original dossier. No adopter outreach.
- Memory estimate is a cooperative reservation, not observed memory or independent instrumentation of browser internals. No real storage-full test, general input sealing, hard process termination test, real user-file ingress/egress, or orchestration line-count comparison.

## GitHub CI follow-up (2026-12-05)
- Initial GitHub Actions run [47405450466](https://github.com/mmm746117-oss/Continuum/actions/runs/47405450466): TypeScript build and all 4 kernel tests passed on Node 22.23.5. Playwright 1.57.0 installed, but Chromium dependency installation failed because `ubuntu-latest` resolved to Ubuntu 26.04, unsupported by that Playwright release. Browser tests were skipped; no new browser evidence.
- Pin the CI runner to Ubuntu 24.04 and use the Playwright-managed Chromium unless an explicit `CHROMIUM_PATH` is supplied. The new run must pass; no test is skipped or relaxed. Planning documents now live in `docs/planning/` (the master plan is unchanged). M0 remains HOLD.

## Next implementation task (exact)
1. Restore the complete original dossier beside this code, preserving originals and merging this supplement. Reconcile fixture tile sizes/formats, memory reservation and all benchmark details with BENCHMARKS and ROADMAP before collecting formal evidence.
2. Run `npm run build`, `node --test tests/kernel.test.mjs`, and `python tests/browser_test.py` in GitHub Actions or an unrestricted development machine. Fix failures without weakening guarantees. Record machine-readable results.
3. Implement the approved real Durably and Icechunk reference integrations using actual package versions and equivalent guarantees; document compatibility and application-owned orchestration. Establish the preregistered comparison and fault harness.
4. Qualify the small workload on physical M1 iPad Safari and named persistent WKWebView; capture cold offline recovery, quota and failure observations. Collect evidence of recurring user need.
5. Apply the original M0 gate and spending cap. Prefer an existing adapter if it passes with little application code. Do not begin the 512 MiB trial or product code before gate evidence.

## Unchanged gates (from accessible master plan and user's quoted decision)
M0: 8 engineering days + 2 contingency days maximum, physical recovery in both primary contexts, demonstrable integration burden and plausible recurrent user cost. M1: at least 50% less workload-side orchestration against the best equivalent baseline; at most 25% slower cold completion, exact integrity, replay and selective repair, 32 MiB managed working set. The large trial's 853.25 MiB payload storage floor remains an explicit risk. No gate passed on the basis of the partial work here.

## Device and CI follow-up (2026-12-05)
- [CI run 47406077578](https://github.com/mmm746117-oss/Continuum/actions/runs/47406077578) passed build, kernel and Chromium browser test steps. Pages skipped for that push. User subsequently opened the deployed lab on iPad Safari.
- User screenshots verify generation 0 and generation 1 (87 tiles, 5,591,040 bytes each), edit computed exactly 6 tiles, elapsed 127 ms, peak reserved 1,314,816 of 8,388,608 bytes, durability reported strict. Evidence transcription: `bench/results/ipad-safari-2026-12-05.json`. No original JSON traces or full fault sequence supplied; cold offline restart remains partial evidence.
- Provisional persistent WKWebView qualification host added under `device/wk-host/`; uses a fixed HTTPS origin and default persistent data store. Build via separate CI workflow. Not device-verified; original named-host specification still missing.
- Separate competitor preflight planned/added; not equivalent benchmarks. Durably needs COOP/COEP for SQLocal; Icechunk needs a verified local StorageBackend in browser. Do not treat native Icechunk smoke or volatile storage as a competitor passing the M0 gate.
- Next: retrieve the full dossier; inspect CI host and dependency probe results; implement equivalent durable adapters and physical recovery protocol; retain HOLD. No 512 MiB run or product implementation authorized.

## Preliminary WKWebView results (2026-12-05)
- Native host built successfully ([run 47408201081](https://github.com/mmm746117-oss/Continuum/actions/runs/47408201081)) and ran inside LiveContainer on the user's iPad. User-provided fault trace showed cursor 3 and unpublished root; subsequent screenshots show resume from 3, 84 newly computed tiles, generation 0 published in 826 ms and 87 verified tiles. Interrupted edit resumed from cursor 2, computed 4 further tiles, published generation 1 in 113 ms, and independently verified 87 tiles (5,591,040 bytes). Both resumes reserved 1,314,816 of 8,388,608 bytes, with strict durability reported. Evidence: `bench/results/ipad-wk-livecontainer-2026-12-05.json`.
- Preliminary device exercises completed; do not repeat them unnecessarily. Full force-close chronology and old-root visibility during the interrupted edit were not independently instrumented. This is not formal preregistered qualification.
- [Competitor preflight 47408202738](https://github.com/mmm746117-oss/Continuum/actions/runs/47408202738) and [reference regression 47408201545](https://github.com/mmm746117-oss/Continuum/actions/runs/47408201545) concluded success. The competitor preflight is not the equivalent terrain benchmark.
- Next: reconcile the complete dossier and implement equivalent Durably and Icechunk workload integrations, including durability and memory accounting, then compare and apply the original gate. HOLD at M0; no new device testing requested for the existing fixture now.

## Provisional workload comparison implementation
- Pinned package versions verified in preflight logs: Durably 0.17.0, Kysely 0.29.9, SQLocal 0.18.0, Vite 6.4.6, Zod 4.6.7, Icechunk 2.3.1, Zarrita 0.7.7. Added real Durably/SQLocal browser terrain job and native Icechunk/Zarr terrain reference, common fixture/oracle and independent restart harnesses. Separate CI workflow runs the two integrations; results are unverified until CI completes. Not equal-durability or formal timing comparisons yet.
- Durably: payload written idempotently before step acknowledgement; actual job replay and publication tested by harness. Icechunk native: one snapshot per committed unit with frontier, immutable generation data and logical root. Browser local custom StorageBackend, strict equivalent fencing and storage qualification remain outstanding. No new manual tests requested. Full dossier and adopter evidence still missing. HOLD at M0.

## Competitor integration follow-up
- Initial native Icechunk terrain job 145312085195 failed before processing at array creation (`dtype` undefined). Zarrita v0.7 changed `data_type`/`chunk_shape` to `dtype`/`chunkShape`; migrated both native entry points against https://zarrita.dev/migration/v0.7.html. The previous dependency smoke result is historical, not terrain qualification.
- Correct Durably trigger run-ID handling (`runId` for trigger result; `id` for persisted Run) and assert presence before wait. Pin preflight dependency versions and narrow the preflight triggers to avoid unnecessary repeats. All original workload assertions remain. Fresh CI required; no new benchmark claim.

## Competitor terrain evidence and browser storage follow-up
- Durably job 145312084611 (run 47410409372) passed actual base and edit recovery, old-root oracle and unacknowledged payload reuse. Native Icechunk job 145313068624 (run 47410687621) passed after Zarrita fix. Evidence in `bench/results/competitor-terrain-provisional-2026-12-05.json`; timings not comparable. Both existing alternatives are credible. No standalone product justified yet.
- Added provisional Icechunk 2.3.1 strict IndexedDB custom object backend with transactional conditional updates, range reads and metadata-only listing. Separate browser preflight exercises CAS race, range, conditional reads, copy, delete and real WASM snapshot reopen. Must pass CI before adapting terrain runner. Upstream tagged storage.rs and fetch-storage.mjs are authoritative callback references. Browser WASM threading, dependency setup, memory accounting and full workload recovery remain unverified. No new physical tests requested. HOLD M0.

## Browser blocker and targeted diagnostic
- [Icechunk browser run 47411084457](https://github.com/mmm746117-oss/Continuum/actions/runs/47411084457) failed during real WASM repository creation, after the direct IndexedDB operations, with `JS putObject call failed: GenericFailure, Receive value from threadsafe function sender failed` and `unreachable` page errors. This does not establish an upstream bug or an IndexedDB implementation bug. Dependency install succeeded. Do not treat this as a durable browser competitor pass.
- Both terrain jobs in [47410687621](https://github.com/mmm746117-oss/Continuum/actions/runs/47410687621) passed after compatibility fixes. Added targeted built-in memory vs custom volatile callback WASM diagnostic in separate fresh profiles, plus callback entry/return/failure counts in the durable probe. Volatile success cannot qualify durability. Defer browser terrain reuse until persistent snapshot reopen works.
- Added a reproducible preliminary orchestration source inventory using TypeScript's printer and scanner. This is not the absent formal application-side counting protocol and there is no standalone candidate to measure against. No 50% advantage claimed. If browser storage remains blocked, document the limitation and consider upstream report or stop rather than spending unbounded time. HOLD at M0; no further manual testing requested.

## M0 diagnostic decision checkpoint
- Icechunk built-in volatile WASM passed; both custom volatile and strict persistent callbacks failed at repository creation before putObject entry, while canWrite/listObjects callbacks returned normally. See run 47411473447. Pause upstream investigation; no browser terrain claim.
- Inventory run 47411473201 measured raw 199, Durably 139, native Icechunk 140 normalized implementation lines; custom browser storage alone 132. Discard historical scanner token counts because template literals are not lexed correctly by the standalone scanner. Not formal orchestration metric.
- Added paired online Chromium exploratory timing for raw/Durably with same fixture, before-commit schedule, same runner, two order-reversed repetitions and explicit launch-to-verified intervals. Pending CI. Differing durability and publication verification prevent formal gate ranking. See M0_EVALUATION.md. HOLD: no standalone candidate, complete dossier or independent adopter evidence; no new iPad work.

## Bounded follow-up: quota fault and reusable recipe
- Reread preserved MASTER_PLAN.md. Full dossier title search again returned no dossier or original ROADMAP/BENCHMARKS files. Keep formal gate open. The master plan specifically permits publishing the reference recipe rather than building a product.
- Added Chromium CDP quota override exercise: attempt edit with exhausted origin quota, require an explicit quota error, verify old root, clear the override, restart and verify edited root. Test is pending CI; not physical disk-full evidence. No baseline behavior changed.
- Added `docs/REFERENCE_RECIPE.md` documenting reusable existing approaches and limitations, and `docs/planning/PILOT_VALIDATION.md` with a neutral independent-maintainer questionnaire. No outreach conducted and no adopter evidence fabricated. Narrow competitor terrain CI triggers to avoid rerunning unchanged tests on unrelated diagnostics.
- Paired browser timing run 47411890385 was still executing at inspection. Record final results before any further gate discussion. No product candidate, 512 MiB trial or npm publication authorized. HOLD pending evidence and dossier.

## Paired timing results and quota fault correction
- [Paired benchmark 47411890385](https://github.com/mmm746117-oss/Continuum/actions/runs/47411890385) passed all 12 trials. Full trial records and median summaries preserved in `bench/results/matched-browser-2026-12-05.json`. Raw median launch-to-verified 2.711/1.333/0.547 s versus Durably 18.674/16.034/10.493 s for uninterrupted/base resume/edit resume. Different durability, lease and verification behavior; no formal ranking or product performance claim.
- Quota exercise 47412257929 failed because CDP reported quota 1 yet the edit committed normally. Preserve failure in `bench/results/quota-inconclusive-2026-12-05.json`. Require a real QuotaExceededError from a separate bounded 32 MiB strict-IDB control before interpreting target quota recovery, clean filler DB after override cleared. No core code changed. Follow-up CI pending.
- Remaining gate blockers: exact missing preregistration, independent maintainer evidence, full physical/host comparisons and qualified storage failure. HOLD; avoid repeated unbounded exploratory work.

## Feasibility closeout boundary
- Raw regression [47412663412](https://github.com/mmm746117-oss/Continuum/actions/runs/47412663412) passed. Second quota exercise [47412662873](https://github.com/mmm746117-oss/Continuum/actions/runs/47412662873) remained inconclusive; all 32 MiB control writes committed with a reported quota of one byte. Preserve evidence; keep quota diagnostic manual-only. Actual quota recovery remains unverified.
- Added separate real IDB duplicate-key transaction rejection and explicit publication rollback test, including old-root oracle, restart and zero-recomputation publication of completed edit. Pending CI. This is not quota failure evidence; unchanged reference code.
- Updated public README to reflect observed results. Recommend stop further speculative implementation at M0 pending original dossier and actual maintainer validation. No further redundant device testing or 512 MiB experiment authorized.

## Final recorded bounded tests
- Transaction failure exercise 47413192413 and reference qualification 47413192861 both passed. Duplicate-key rejection retained bytes and frontier, aborted publication retained old root, restart published generation 1 from cursor 6 with zero recomputation, independent oracle verified all 87 tiles. Full records in `bench/results/transaction-failure-2026-12-05.json`.
- Bounded feasibility implementation and follow-up tests concluded. HOLD at M0, not formal M0 passage: recover original planning dossier and independently validate a recurrent developer problem before any M1 approval. Preserve reference recipe, diagnostics and benchmark evidence. No repeat device tests or speculative product implementation.

## Original dossier recovered (2026-12-05)
- User provided the complete 11-file planning ZIP. Inspected original BENCHMARKS/ROADMAP/ARCHITECTURE and other planning documents. See `PROTOCOL_RECONCILIATION.md` and `DOSSIER_SHA256.txt`. Earlier missing-dossier blocker resolved for this session; original archive remains in chat, not fully restored in repository. Actual M0 fixture differs materially: 256² unsigned tiles, 3 levels and 21 outputs. Old evidence is preliminary only, not deleted.
- Added separate protocol-aligned TS kernel, Python independent scalar oracle, canonical stream digest and CI kernel comparisons. Pending CI. The original gate stays HOLD pending corrected physical tests, parity and recurrent developer need; LiveContainer is exploratory per original ROADMAP. No product or flagship authorized. Record engineering effort against 8+2 cap before further work.

## Corrected M0 raw browser reference
- [Protocol fixture run 47414625928](https://github.com/mmm746117-oss/Continuum/actions/runs/47414625928) passed all three kernel tests; independent Python stream digests base `bf850ff72260225bc6e4e34e33d784147647d774d9ee509ad2b39c90bc314432`, edited `4c43aac9d5fb18da2becffc4bb82eeefa40456d7f9371495cfef066535482a12`. Old reference regression also passed.
- Added a separate protocol Worker/IDB namespace, per-tile independent golden verification, source identity validation, conservative reservation event traces, offline shell at `/protocol/`, one-tile read action and Python streaming digest validation. Real Chromium cutpoint, old-root, repeat, stale epoch and offline restart tests pending. Stream digest is observed by the external Python harness, not a standalone browser export. Explicitly approximate reservations, not materialized allocation measurement; source staging is deterministic fixture only. Physical host, complete trace requirements and protocol-matched competitor arms remain outstanding; no M1 approval.

## Protocol browser qualification and physical smoke preparation
- [Corrected browser run 47415201380](https://github.com/mmm746117-oss/Continuum/actions/runs/47415201380) passed all 14 desktop checks. Prior reference run 47415201389 passed. Recorded log-based summary in `bench/results/protocol-browser-ci-2026-12-05.json`; raw traces in CI artifact. Added session trace export with capability details and distinct corrected scope/cache, updated native host 0.0.2 and deployment workflow with mandatory corrected browser tests before Pages publication. New builds/deployment pending; no device evidence for corrected fixture yet.
- `docs/PROTOCOL_DEVICE_TEST.md` describes a short physical smoke only, not the full original protocol. LiveContainer exploratory; signed same-install host, matched alternatives, complete fault schedules and independent adoption remain outstanding. HOLD M0, no flagship or product.
