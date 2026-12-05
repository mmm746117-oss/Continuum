# Real-world integration: recoverable static asset bundles

This example uses the **frozen private Continuum Next 0.2.0-alpha.1 candidate** as an installed dependency. It is outside the SDK, not a modification to the qualified package.

Use for local immutable build-output directories: web apps, game asset staging or other distributable file trees. It produces deterministic, uncompressed ZIP32 archives, reuses identical content and headers in persistent SQLite CAS, checkpoints durable progress, preserves the previous publication during interrupted edits, and exports a new file without overwriting an existing archive. It is not a compiler, compressor, ZIP64 implementation or web deployment service.

## Setup

Requires Node.js 22.13+, npm, an existing regular local output/cache directory, and a trusted stable input directory. Download the [qualified private package](https://github.com/mmm746117-oss/Continuum/actions/runs/47565574204/artifacts/15951354436), extract its ZIP, verify SHA256 `3d30b3521ab0862891925fb7e4529f0f72fd989799c2d9ccf069424a4fb801b6` for `continuum-next.tgz`, then install it in your own local project:

```sh
npm install --offline --ignore-scripts /path/to/continuum-next.tgz
```

Copy `pack-directory.mjs` into that project (beside the installed dependency). Example, with existing `dist`, `cache`, and `releases` directories:

```sh
node pack-directory.mjs --input dist --db cache/site.sqlite --output releases/site-v1.zip --project site
```

Rebuild the input folder, then run again with the same database, project, chunk size, and a new output filename. Preserve identical input files/settings if resuming an interrupted pending plan. The script prints scan/build/export timings, cache reuse counts, cooperative managed memory metrics, and SHA256 receipt. To export a previously published generation without reading input files:

```sh
npx --no-install continuum-next export --db cache/site.sqlite --project site --output releases/recovered.zip
```

If a different pending plan needs to be abandoned, inspect the database and explicitly discard that pending identity using the SDK CLI. Do not automatically discard on errors.

## Constraints

The SDK supports up to 4,096 files, 100,000 resident graph nodes and ZIP32 size/offset limits. Input paths must be portable, unique and canonical; no symbolic links or empty directories in the archive. Inputs must remain stable during planning, build and export. The example checks file signatures and uses file-backed Blob readers, but this is not an atomic filesystem snapshot or security sandbox; use trusted, immutable staging. Store/cache/output must be outside the input tree. Cooperative buffer limits are not process RSS guarantees. ZIP_STORED is intentional; direct ZIP writing is simpler and can be faster when durable caching and recovery are unnecessary.

## Automated evidence

[Integration workflow](https://github.com/mmm746117-oss/Continuum/actions/workflows/next-real-assets.yml) downloads the original qualified tarball, checks its SHA256, compiles the repository's actual site, installs the tarball in an isolated consumer, and exercises cold build, unchanged build, interrupted file edit/rename, previous-publication export, resumed build, warm edit, overwrite protection and export after deleting the source directory. Python's independent ZIP reader checks every file and CRC. The direct ZIP baseline is reported separately, not an equivalent durability comparison. The workflow depends on the retained GitHub Actions artifact (expires March 2027); preserve a local copy for later use.

### First qualified real build
[Run 47567340469](https://github.com/mmm746117-oss/Continuum/actions/runs/47567340469) passed on Linux using the exact frozen candidate. 38 actual files, 134330 input bytes, 115 graph nodes, 138516-byte stored ZIP. End-to-end cold 236.67ms, unchanged 98.37ms, interrupted 89.66ms (checkpoint 4), resumed edit 116.43ms, warm edit 100.21ms. Cold staged112/reused3, unchanged staged0/reused115; resume from 4 staged38/reused73; final warm staged0/reused115. Peak managed build 1773392 bytes (not RSS). Previous publication independently verified during pending edit; final archive recovered after source directory removal; all CRC and per-file byte checks passed. Direct ordinary ZIP creation took 0.78ms on this small in-memory Python baseline, without durable cache/recovery and excluding source reads, so this is not a speed advantage over direct ZIP creation. Single Linux run, not broad performance qualification. Frozen SDK and main untouched.

### Cross-platform localized-edit qualification
The integration matrix now covers Linux, Windows and macOS. In addition to the actual compiled site, each environment tests the site with 128 generated 256 KiB distinct binary assets (32 MiB extra). A one-byte edit and a same-length filename extension change leave other file offsets unchanged. The resumed operation must stage at most eight nodes and reuse all remaining nodes after its durable checkpoint; all archive entries and CRCs are independently checked, including old and source-free recovered publications. This is a mixed real/generated asset fixture, not a real game project or a paired competitor throughput benchmark. Results pending; the frozen package remains unchanged.
