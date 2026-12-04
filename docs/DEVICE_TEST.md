# Preliminary device exercise — not formal M0 qualification

Use the deployed stable HTTPS origin and a fresh test namespace. Do not clear website data during recovery. Check free storage before running. Record iPadOS version, browser version, host identity, available quota estimates, and all errors. These steps do not replace the missing preregistered protocol.

1. Open in Safari online; wait for offline shell cached. Pick 8 MiB, fault `Before tile commit`, tile cursor 3, then Start / resume. Expected cursor 3, root none.
2. Force-close Safari from the app switcher. Turn on airplane mode. Reopen exactly the same URL. Inspect persisted state. If cache/origin is unavailable, record failure; do not switch origins.
3. Select fault None and Start / resume. Expected root 0, initial cursor 3. Verify published artifact. Expected 87 output tiles, 5,591,040 bytes, generation 0. Export trace JSON after each phase (latest trace only). Record actual values.
4. Select fault Before tile commit at cursor 2, then Edit one source tile. Expected published generation 0 while the new generation is unfinished. Verify old artifact, close/reopen, resume with fault None. Expected root 1, four additional committed tiles after cursor 2. Verify again; expected generation 1 and identical output byte count. Export traces.
5. Repeat with independent test database/reset and other fault positions only as allowed by the original protocol. Test actual process termination during processing separately, not just the deterministic injected faults.
6. Repeat in the specifically designated persistent WKWebView host when available. An arbitrary HTML previewer, file URL or ephemeral web view does not qualify. Document origin and storage behavior. No IPA or verified host provided here.

Do not mark a physical test passed unless the observed outputs match. Storage eviction, strict durability unsupported and failure to reopen offline are real failures/blockers to report, not reasons to silently change the requirements.
