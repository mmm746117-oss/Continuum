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
| Indexed million-node scale | In progress at last observation | [scale run](https://github.com/mmm746117-oss/Continuum/actions/runs/47556373943) |
| Latest five-arm terrain comparison | Passed 100 measured rows; Durably wins warm | [comparison](https://github.com/mmm746117-oss/Continuum/actions/runs/47557159826) |
| Indexed abrupt process-exit edit recovery | Pending | [qualification run](https://github.com/mmm746117-oss/Continuum/actions/runs/47557873594) |

## Qualified scope and conservative defaults

- Native file workloads: 2 GiB demonstrated using 32 MiB cooperative managed-buffer budget, actual independent file SHA256, interrupted process and recovered publication. Not RSS or physical power-loss certification.
- Indexed graph workloads: 100,000 nodes demonstrated with disk-backed fixed records and small repeated payloads, zero resident digest index; grouped verification remains strict. One million nodes is currently a validation limit, not yet qualified at this observation.
- Use strict IndexedDB for baseline browser storage; optional OPFS, Blob and raw adapters have separate namespaces and no automatic migration. OPFS compaction is explicit and requires temporary quota. No physical iPad qualification for Next.
- Use SQLite WAL/FULL for native storage. Explicit GC and physical compaction; idle clients and free disk space required. Native metadata hashing and grouped SQLite reads remain opt-in. Indexed scheduling defaults to concurrency 1, verification window 8. No automatic multicore execution for arbitrary callbacks.
- Trust provider, callbacks, operator identity, store and remote workers; do not open untrusted caches or run arbitrary untrusted callbacks. Manage scratch and provider memory separately. No remote public exposure without deployment hardening.

## Candidate acceptance criteria

1. Record exact candidate commit and all successful required jobs; distinguish skipped/unsupported tests. Do not infer success from queued jobs or earlier commits.
2. Verify million-node output and recovery, native process-exit indexed recovery, package installation and full regression matrix for candidate.
3. Record competitor measurements with exact versions and independent oracle; distinguish cold, interrupted, changed and unchanged results and different durability semantics. No universal fastest claim.
4. Verify physical-device support before advertising it. Document storage eviction, quota exhaustion, power failure, stale pins, browser compatibility and trusted-code limitations. Physical power-loss certification remains outside this alpha.
5. Keep the package private until the owner explicitly approves version, distribution, license and support policy. Do not merge to main, tag or publish automatically.

## Local private use

From the repository root: `npm pack ./next`. Install the generated tarball in a separate local project with `npm install --offline --ignore-scripts /path/to/tarball.tgz`. Requires Node.js 22.13+ for native SQLite; secure origin and required APIs for browser execution. See [SDK README](../../next/README.md) for APIs and operational requirements.

This gate is a maintained snapshot, not a replacement for the append-only [qualification contract](NEXT_CONTRACT.md).

## Latest terrain comparison

Five matched rotated trials per arm/scenario, same terrain oracle. Median launch-to-verified ms (cold / resume base / resume edit / warm): standard 1654.06 / 1390.98 / 1160.28 / 644.44; optimized 1518.90 / 1272.68 / 1043.47 / 393.26; fused 1520.86 / 1254.47 / 1031.50 / 322.10; indexed 1579.89 / 1292.46 / 1025.50 / 398.55; Durably 7408.40 / 11923.53 / 10451.08 / 159.02. Best Continuum configuration per phase is 4.88x / 9.50x / 10.19x faster for cold / base recovery / edit recovery; Durably is 2.03x faster warm. Different recovery and verification semantics; no universal superiority. Indexed fixture provider retains its small source plan, not a scale or memory test.
