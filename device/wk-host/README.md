# Provisional persistent WKWebView qualification host

This host opens only https://mmm746117-oss.github.io/Continuum/ using the default persistent WKWebsiteDataStore and app-bound navigation. It does not intercept or replace the browser storage implementation. The original dossier's exact named-host protocol is not available; reconcile before calling this formal M0 evidence.

Build via Actions → WKWebView qualification host. Download the IPA artifact and install using a compatible authorized signing method. The IPA is ad-hoc signed, not App Store signed. LiveContainer may alter bundle identity and WebKit persistence; record the actual installation/host version and any failure. Do not silently substitute Safari if the host fails.

Start online, wait for the offline shell to be cached, reset only the test DB if needed, set 8 MiB and Before tile commit at cursor 3, start and capture a trace. Force-close the host (if hosted in LiveContainer, close the actual host process), enable airplane mode, reopen the same installation, inspect state, set fault None and resume. Export via the native Share trace button before and after verification. Expected root 0 and 87 verified tiles. Test the interrupted edit at cursor 2 per docs/DEVICE_TEST.md. Record the host's OS, storage estimate and installation method; report any offline navigation failure unchanged.

No physical device compatibility claim until this succeeds. No background processing, alternate URL, TLS bypass, or fallback storage.
