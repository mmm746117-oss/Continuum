# Corrected M0 device exercise — first physical smoke, not full qualification

Target URL: https://mmm746117-oss.github.io/Continuum/protocol/ (wait for deployment success).
Corrected WK host artifact ContinuumWK-0.0.2, same bundle identity where authorized signing/install allows it. LiveContainer is exploratory, not a signed standalone host. Retain same install, origin and data store throughout. Do not reset the earlier lab.

Record iPad model, iPadOS version, free space from Settings, host install/signing method, online/offline state. Safari: export session trace JSON. WK host: use native Share trace (includes native host details). Do not share personal device identifiers.

1. Open online; confirm heading "Continuum · protocol M0" and "Offline shell cached and controlled." Set 8 MiB, Before tile commit, cursor 3. Start/resume. Expect fault, cursor 3, root none. Export trace.
2. Force-close the same app, enable airplane mode and explicitly disable Wi-Fi if still enabled, reopen same URL/install. Inspect persisted state (cursor 3), choose None, Start/resume. Expect root 0, cursor 21, computed 18, initial 3. Verify published artifact: 21 hashes, 5,505,024 bytes. Export trace. Do not reset.
3. Choose Before tile commit at cursor 1, Edit one source sample. Expect root 0, cursor 1, computed 2 (one uncommitted). Verify previous root and export trace.
4. Force-close/reopen offline, choose Abort final publication and Start/resume. Expect cursor 3, root 0, computed 2. Verify prior root; export trace. Choose None, Start/resume; expect root 1, cursor 3, computed 0. Verify 21 hashes and export.
5. Start/resume once more; expect zero new kernels. Export final trace. Restore network as desired.

This is a short initial smoke on each host, not five cold/warm repetitions, 20 seeded disruptions, complete device capability/latency/storage checks or equivalent competitor qualification. Record real force-close chronology explicitly; traces do not independently prove process death. Do not claim actual memory usage or quota recovery from reservations. Full original gate remains HOLD.

## Guided v0.0.3 (preferred after successful build and Pages deployment)
Use the same installed host for all stages. Start guided test online. Force-close the app, disable Wi-Fi/enable airplane mode, reopen and tap Continue. Force-close/reopen offline once more and tap Continue. Share trace once after the guided report reaches 3/3. Native share prioritizes guided journal. No manual database reset. If it stops, export partial evidence; do not claim a pass. Report keeps all 13 operations, three sessions, oracle hashes, reservation ledgers and online observations. The actual restart is user-attested, not independently observed. This is a consolidated smoke, not the complete physical matrix or formal gate. New session abandons journal only, retains isolated old test DB; do not repeatedly reset to save storage. Build and deployment must pass CI before requesting another device test.

## One-tap batch runner v0.0.4
After successful deployment, use Full — 27 cases and Run batch tests. Keep the app foregrounded. Export batch report (native share bridge in v0.0.4, regular download in Safari). Full includes five fresh/warm pairs, 20 seeded simulated cutpoints, publication rollback and undersized budget rejection. Each case uses a new isolated DB, deleted after it ends, including failed cases; report stores compact result/hash/ledger summaries incrementally. Stop after case is cooperative. An interrupted batch retains completed cases and is not auto-resumed. No real process-death or cold app launch proof; previous guided smoke is not repeated. Physical parity/standalone/adoption remain open.
