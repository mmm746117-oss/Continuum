# Provisional M0 investment checkpoint

Decision: HOLD / no standalone product authorized. The evidence is sufficient to stop investigating Icechunk WASM internals for this ticket, but not sufficient to pass the original M0 gate.

## Observed evidence
- Raw reference: Chromium and preliminary physical Safari/WKWebView correctness and recovery evidence.
- Durably: real SQLite/OPFS terrain recovery and old-root verification passed.
- Icechunk native: real snapshot terrain recovery passed.
- Icechunk browser 2.3.1: built-in volatile storage succeeds; both custom volatile and custom persistent backends fail during repository creation before putObject enters JavaScript. Direct IndexedDB contract succeeded. See [diagnostic run](https://github.com/mmm746117-oss/Continuum/actions/runs/47411473447). This local reproduction does not prove every Icechunk WASM version or configuration fails.
- Normalized implementation-line inventory: raw 199, Durably 139, Icechunk native 140, Icechunk browser backend alone 132. Do not add or rank incomplete implementations as equivalent. No candidate library exists; no 50% reduction is established.

## Next bounded experiment
Pair raw and Durably on the same Ubuntu runner and Chromium installation, two repetitions with reversed order. Include uninterrupted base and online graceful restart before base cursor 3 and edited cursor 2, verification and old-root checks. Capture launch-to-verified and operation intervals separately. The underlying guarantees differ (strict IDB versus SQLite/OPFS named-step leases, publication verification differences); do not claim formal equivalent durability, physical offline launch, or the 25% performance gate. Native Icechunk timing is excluded.

## Required before any M1 spend
Restore the original complete dossier and exact counting rules, show an actual unresolved application-side integration burden on target physical hosts, and obtain evidence from independent maintainers with recurring costs. If an existing adapter is adequate, publish the recipe or stop. No candidate implementation, 512 MiB run or release is authorized on the current evidence. Do not continue unbounded upstream WASM debugging. Retain the failure and diagnostic as reproducible evidence; no upstream issue submitted.

## Paired results (2026-12-05)
All 12 trial assertions passed in [run 47411890385](https://github.com/mmm746117-oss/Continuum/actions/runs/47411890385). Median launch-to-verified seconds (raw / Durably): uninterrupted 2.711 / 18.674; base resume 1.333 / 16.034; edit resume 0.547 / 10.493. The observed ratios are about 6.9x, 12.0x, 19.2x respectively for the tested references, not a library or equivalent-durability speedup. Lease wait and internal verification differ; only two repetitions per scenario. Raw architecture remains promising for this workload, but it has more implementation lines than Durably. The product hypothesis has not been validated.

Quota run 47412257929 failed to establish the fault: a reported one-byte origin quota did not prevent a successful edit. A bounded 32 MiB strict-IDB enforcement probe is now required before the quota recovery assertion. If the probe or target operation does not reject with a quota error, classify as inconclusive/failed, not passed. No physical storage exhaustion evidence.

Decision remains HOLD. Prefer publishing the reference recipe or narrowly testing an adapter only after original missing preregistration and maintainer evidence are obtained. Do not proceed to a 512 MiB trial or product package on these timings alone.

## Bounded closeout
The second quota diagnostic [47412662873](https://github.com/mmm746117-oss/Continuum/actions/runs/47412662873) accepted 32 MiB of strict IDB writes despite an active one-byte reported quota. No actual quota failure was induced. Preserve both failed diagnostics. Switch the quota workflow to manual-only; do not spend more resources filling runners. A distinct automated transaction rejection and publication-abort exercise is added, but it must not be labeled quota qualification. Core reference code remains unchanged.

Recommendation: retain the tested reference and stop adding speculative implementation until the original dossier and independent adopter evidence are available. Current evidence makes a focused adapter worth discussing, but does not authorize M1. A practical next user action is to export the original planning dossier and identify two independent maintainers with relevant local artifact workloads. No 512 MiB trial, SDK, npm release or additional repetitive iPad exercises on the current evidence.

## Final bounded transaction evidence
[Transaction failure run 47413192413](https://github.com/mmm746117-oss/Continuum/actions/runs/47413192413) passed all assertions; [reference regression 47413192861](https://github.com/mmm746117-oss/Continuum/actions/runs/47413192861) also passed. Duplicate-key ConstraintError left payload and frontier unchanged. An explicitly aborted publication retained the byte-exact old root. After restarting at cursor 6, publication completed with zero additional tiles, 120.8 ms processing and 200,704 bytes managed reservation; the independent oracle verified all 87 tiles and 5,591,040 bytes. See `bench/results/transaction-failure-2026-12-05.json`. Actual quota recovery remains inconclusive. The bounded engineering follow-up is complete; no M1 or production implementation authorized. Decision HOLD, pending the missing original dossier and actual independent-maintainer evidence. Do not turn further generic proceed requests into repetitive speculative CI work or silently waive the gate.

## Corrected Safari physical smoke
The original dossier is recovered (see PROTOCOL_RECONCILIATION.md). Corrected desktop 14/14 and Safari smoke now passed, including offline base and interrupted edit recovery with old root. Results and all 21 base/edited hashes in `bench/results/ipad-safari-protocol-2026-12-05.json`. The four exported sessions include two base sequences rather than one continuous lineage. Device aggregate export, full physical schedule, signed persistent WK host, equivalent competitor comparisons, actual integration effort and independent developer need remain unqualified. HOLD at M0.
