# Continuum Next — private release-candidate gate

Status: **HOLD for public production release.** This is a qualification record, not a registry release, license grant or promise of device compatibility. Main and M0 remain unchanged. The existing package is private and UNLICENSED.

## Latest qualified evidence

| Gate | Status | Evidence |
| --- | --- | --- |
| Integrated native/browser foundation | Passed at grouped verification baseline | [six-platform run](https://github.com/mmm746117-oss/Continuum/actions/runs/47556309973) |
| Native large file, 512 MiB / 1 GiB / 2 GiB | Passed | [scale run](https://github.com/mmm746117-oss/Continuum/actions/runs/47553568387) |
| Native SQLite compaction | Passed | [integrated run](https://github.com/mmm746117-oss/Continuum/actions/runs/47553913214) |
| OPFS compaction | Chromium and Firefox passed; WebKit IndexedDB fallback only | [browser run](https://github.com/mmm746117-oss/Continuum/actions/runs/47554730562) |
| Indexed graph correctness and native hashing cross-mode | Passed six platforms | [graph run](https://github.com/mmm746117-oss/Continuum/actions/runs/47556539924) |
| Indexed 100k scale, full verification | Passed | [scale run](https://github.com/mmm746117-oss/Continuum/actions/runs/47556361864) |
| Native metadata hashing performance | Passed three OS, opt-in | [matched trials](https://github.com/mmm746117-oss/Continuum/actions/runs/47556571518) |
| Private package installed outside repository | Passed six platforms | [consumer run](https://github.com/mmm746117-oss/Continuum/actions/runs/47556759968) |
| Indexed million-node scale | Passed | [scale run](https://github.com/mmm746117-oss/Continuum/actions/runs/47556373943) |
| Latest five-arm terrain comparison | Passed 100 measured rows; Durably wins warm | [comparison](https://github.com/mmm746117-oss/Continuum/actions/runs/47557159826) |
| Indexed abrupt process-exit edit recovery | Passed three native OS and six-platform suite | [qualification run](https://github.com/mmm746117-oss/Continuum/actions/runs/47557873594) |

## Qualified scope and conservative defaults

- Native file workloads: 2 GiB demonstrated using 32 MiB cooperative managed-buffer budget, actual independent file SHA256, interrupted process and recovered publication. Not RSS or physical power-loss certification.
- Indexed graph workloads: 100,000 nodes demonstrated with disk-backed fixed records and small repeated payloads, zero resident digest index; grouped verification remains strict. One million nodes has been demonstrated under a 256 KiB cooperative managed budget using disk-backed fixed records and repeated 4-byte payloads.
- Use strict IndexedDB for baseline browser storage; optional OPFS, Blob and raw adapters have separate namespaces and no automatic migration. OPFS compaction is explicit and requires temporary quota. No physical iPad qualification for Next.
- Use SQLite WAL/FULL for native storage. Explicit GC and physical compaction; idle clients and free disk space required. Native metadata hashing and grouped SQLite reads remain opt-in. Indexed scheduling defaults to concurrency 1, verification window 8. No automatic multicore execution for arbitrary callbacks.
- Trust provider, callbacks, operator identity, store and remote workers; do not open untrusted caches or run arbitrary untrusted callbacks. Manage scratch and provider memory separately. No remote public exposure without deployment hardening.

## Candidate acceptance criteria

1. Record exact candidate commit and all successful required jobs; distinguish skipped/unsupported tests. Do not infer success from queued jobs or earlier commits.
2. Million-node output/recovery, native process-exit indexed recovery and package installation passed on their respective tested revisions; requalify the final candidate after further code changes.
3. Record competitor measurements with exact versions and independent oracle; distinguish cold, interrupted, changed and unchanged results and different durability semantics. No universal fastest claim.
4. Verify physical-device support before advertising it. Document storage eviction, quota exhaustion, power failure, stale pins, browser compatibility and trusted-code limitations. Physical power-loss certification remains outside this alpha.
5. Keep the package private until the owner explicitly approves version, distribution, license and support policy. Do not merge to main, tag or publish automatically.

## Local private use

From the repository root: `npm pack ./next`. Install the generated tarball in a separate local project with `npm install --offline --ignore-scripts /path/to/tarball.tgz`. Requires Node.js 22.13+ for native SQLite; secure origin and required APIs for browser execution. See [SDK README](../../next/README.md) for APIs and operational requirements.

This gate is a maintained snapshot, not a replacement for the append-only [qualification contract](NEXT_CONTRACT.md).

## Latest terrain comparison

Five matched rotated trials per arm/scenario, same terrain oracle. Median launch-to-verified ms (cold / resume base / resume edit / warm): standard 1654.06 / 1390.98 / 1160.28 / 644.44; optimized 1518.90 / 1272.68 / 1043.47 / 393.26; fused 1520.86 / 1254.47 / 1031.50 / 322.10; indexed 1579.89 / 1292.46 / 1025.50 / 398.55; Durably 7408.40 / 11923.53 / 10451.08 / 159.02. Best Continuum configuration per phase is 4.88x / 9.50x / 10.19x faster for cold / base recovery / edit recovery; Durably is 2.03x faster warm. Different recovery and verification semantics; no universal superiority. Indexed fixture provider retains its small source plan, not a scale or memory test.

Million-node run: checkpoint 4096, initial 103.112s, resume 707.030s, independent export 5.543s, unchanged 219.810s, 1,000,000 verified/reused warm nodes, 200,000 outputs, 229,544 managed bytes, 16,000,000 descriptor bytes, 235,053,056 SQLite bytes; SHA256 4570fbf543dedb741c61351b78d3545ffed1bcec01f0b25997af7b7d93bd7664. Native abrupt indexed edit recovery passed all three OS; integrated 47557873581 passed six platforms. Fused indexed warm output visitor passed six-platform qualification 47558752535 and integrated 47558752528. Public release remains HOLD; no physical iPad or power-loss certification.

Six-arm competitor run 47558794617 passed 120 measurements. Median launch-to-verified ms (cold / resume base / resume edit / warm): standard 1402.25 / 1227.17 / 1008.71 / 576.26; optimized 1285.74 / 1103.73 / 896.61 / 350.54; fused 1312.56 / 1094.55 / 894.14 / 274.48; indexed 1355.03 / 1136.16 / 913.39 / 347.20; indexed fused 1343.82 / 1129.08 / 918.79 / 274.64; Durably 6332.24 / 11415.62 / 10410.24 / 147.52. Indexed fused warm reduces wall duration 20.90% vs indexed, still 1.86x Durably. New optional OPFS worker verification integrated into resident/indexed graph windows; full hashing and selective transfer, same format, main-context default, tests and paired benchmark 47561476377 pending. Public release remains HOLD.

OPFS worker verification 47561476377 passed Chromium/Firefox, WebKit IndexedDB fallback only. Matched 32MiB source/64MiB logical graph fused warm median main/worker ms Chromium 913.3/947.9 (3.8% longer), Firefox 122/122. Each worker trial returned exactly 33,554,432 payload bytes rather than the 64MiB logical payload set, with full SHA256 and independent oracle. Integrated 47561476389 passed six platforms. Worker hashing remains opt-in; no wall-time advantage, StreamEngine extension deferred. Targeted terrain storage comparison 47563951118 launched: typed IDB, raw IDB, OPFS main and worker verification, actual Durably; same resident fused plan, 8MiB budget, 5 rotated trials per cold/warm scenario, 50 measured rows, independent full byte export. No recovery measurements in this focused experiment; existing 120-row benchmark retained. Main unchanged.

Terrain storage comparison 47563951118 passed 50 measurements. Typed IDB/raw IDB/OPFS/OPFS-worker/Durably median cold ms 1316.34/1296.79/1220.05/1214.80/6330.06; warm 276.12/280.91/246.30/258.56/149.38. OPFS main 10.8% lower warm duration than typed IDB, Durably still 1.65x faster warm, different semantics. No default storage switch; explicit supported backend choice. New opt-in NextEngine.build overlapVerification (default false) overlaps independent action hash validation and payload reads/hashes inside the existing single reserved window, awaits both via allSettled before callbacks or error, no skip/format changes. Shared contract includes delayed read drain on identity corruption and pin cleanup. Integrated 47565254283 and matched cold/warm IDB/OPFS overlap experiment 47565301208 (50 rows including Durably baseline) launched. Qualification pending. Main unchanged.

Overlap run 47565301208 passed 50 measured rows; integrated 47565254283 all six passed. Median launch-to-verified cold/warm ms typed IDB 1319.00/277.96, IDB overlap 1313.60/277.19, OPFS 1223.33/257.48, OPFS overlap 1201.15/251.27, Durably 6535.00/148.85. Warm duration reduction 0.28% IDB / 2.41% OPFS; no material improvement and no default change. Stop speculative optimization here for this candidate. Exact-byte private candidate workflow 47565574204 packs once, records SHA256 and commit, runs core/indexed regression and offline package consumers on six environments, checks all six reports refer to the same digest/commit, then emits qualified private candidate artifact only on success. Pending; does not re-run all scale/accelerator/competitor evidence or certify physical devices. Public release HOLD unchanged.

Exact-byte private candidate 47565574204 passed all 8 jobs, six OS/browser clean consumers and core/indexed regression. Qualified source commit d29ec919e932cb02e3bb90a12a6a1b89a7b207ad; package 0.2.0-alpha.1, 41 files, 59202 bytes, SHA256 3d30b3521ab0862891925fb7e4529f0f72fd989799c2d9ccf069424a4fb801b6. Qualified artifact https://github.com/mmm746117-oss/Continuum/actions/runs/47565574204/artifacts/15951354436 (ZIP artifact digest 07fdc406887ed64d67bf462080608e6dc9a8983d788e2a64a2abf51709f4c080; expires 2027-03-05). Exact tarball checksum and commit matched all six consumer reports and qualification gate. Private alpha candidate complete; no public production release, license change, physical iPad/power-loss claim or universal competitor superiority. Feature freeze; main unchanged. Documentation-only updates do not change the qualified artifact or its source commit.

## Public production hardening, batch 1
Actual and mixed 32MiB asset integration 47567918021 passed Linux, macOS and Windows on the frozen private candidate. Linux scaled fixture 166 files, 33,688,762 input bytes, 499 nodes, cold 1303.29ms, warm 770.34ms, resumed edit 1142.44ms from checkpoint 4, 5 newly staged/490 reused, final warm 807.77ms and 499 reused. Single integration timing, not competitor evidence. First public-hardening audit identified CLI validation after SQLite open and unsafe path aliases. New cli-paths.mjs checks existing DB for non-transform commands, regular non-symlink paths, DB/sidecar hard-link rejection, input aliases, missing parent and preexisting output; CLI validates all options before opening DB. Trusted filesystem only; concurrent hostile replacement is outside guarantee, output hard-link no-clobber remains. Three-OS CLI safety workflow pending; changed CLI requires a new candidate after hardening. Original private artifact remains intact, no publish/license changes. Next audit areas: remote resource deadlines, cache ownership/format validation, storage failure and recovery, documented API contract. Public release HOLD.
