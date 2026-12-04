# Evidence index

`kernel-local.txt` is actual local Node test output. `environment-blockers.json` records observed test blockers. The kernel test intentionally retains the complete artifact in a Map and is not a managed-memory or throughput benchmark. No comparative browser results exist. The browser harness will write `chromium-local.json` only after its assertions pass; CI must retain logs for failures as well. Exact formal benchmark schema is pending the missing dossier.
