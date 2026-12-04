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
