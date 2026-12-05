# Continuum Core 0.1.0-alpha.2 — local experimental completion

**Decision: COMPLETE for the revised local experimental alpha scope (2026-12-05).** All bounded alpha acceptance checks have evidence. Stop speculative expansion and repeated qualification. This is not an original M0 pass, public registry release, stability certification or license grant.

## Deliverables

- [Studio](https://mmm746117-oss.github.io/Continuum/core-lab/) deployed from f3c24229294abd759961491ae79adade513662f2.
- [Private SDK tarball and evidence bundle](https://github.com/mmm746117-oss/Continuum/actions/runs/47463642280/artifacts/15908637010): `dist/sdk/continuum-core-experimental-0.1.0-alpha.2.tgz`, SHA256SUMS, BUILD.json, compiled ESM and declarations. Artifact ZIP SHA-256 099eb5f9b7883d94a55548fbce4db9e602cccae7c25da171d47f61a9eb08c9a5; this is the outer artifact digest, not tarball digest. Download while available; no npm registry publication. Install locally with npm install /path/to/continuum-core-experimental-0.1.0-alpha.2.tgz.
- [API and integration guide](../CORE.md).

## Tested scope

| Host / check | Result |
| --- | --- |
| Chromium 143.0.7499.4, final Core API/ZIP oracle/Studio/128 MiB/packaged consumer | PASS, run 47463642280 |
| Firefox 144.0.2, API/ZIP oracle/Studio | PASS, run 47463642346 |
| Playwright WebKit 26.0, API/ZIP oracle/Studio | PASS, run 47463642346 |
| Corrected Pages deployment including Chromium and WebKit Studio tests | PASS, run 47463642387 |
| Original reference regression | PASS, run 47463642299 |
| Desktop Chromium 512 MiB synthetic XOR at unchanged Core source | PASS, run 47462186389; 683 chunks, 1366 nodes, 6,295,552 peak declared bytes (6.00390625 MiB), one edited chunk, zero repeat kernels; independent Python source and output digests |
| User-reported physical iPad Safari small Studio self-test | PASS, 5/5, 582 ms, checkpoint 4/7, 7/7 reused on repeat, 4 old payloads reclaimed, test database deleted, zero blocked events |

The two previous WebKit/Firefox Studio failures were retained, and the final run confirms the shutdown and terminal-report synchronization corrections. Physical evidence: [uploaded report summary](../../bench/results/ipad-core-selftest-2026-12-05.json). Both ZIP receipts independently reconstructed using Python zipfile and explicit layout normalization; reported hashes and byte counts agreed. Host identity and revision are contextual, not recorded in the report; physical ZIP bytes were not supplied. No further manual testing necessary for this alpha.

## Boundaries

The 512 MiB exercise is not the original terrain flagship, and is desktop-only. Buffer budget is cooperative, not total RAM; 2048 nodes, full metadata rewrites, serial work, caller version/purity discipline and retained pins after abrupt reader loss remain limitations. ZIP helper stores uncompressed ZIP32, no extraction/compression. Browser export fallback capped at 32 MiB. No power-loss, true storage exhaustion, standalone signed host or physical OS-death qualification. No independent adopter, equivalent competitor speed claim, actual NovelForge integration or commercial license/public distribution. Original M0 investment gate remains HOLD. Future development should be driven by actual application use or explicitly revised goals rather than repeated generic test runs.
