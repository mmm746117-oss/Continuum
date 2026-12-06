# Continuum Next — developer SDK

**0.2.0-alpha.3 — competitive improvement candidate, pending qualification.** ESM JavaScript with TypeScript declarations, no required third-party runtime dependencies. Public production distribution is not yet authorized; the package remains private and UNLICENSED. The previous qualified alpha.1 and alpha.2 artifacts are preserved.

Continuum provides persistent content-addressed execution of deterministic binary dependency graphs. It reuses unchanged work, durably checkpoints progress, verifies stored payloads, and preserves a prior publication until a new generation succeeds. It is not a general compiler, distributed untrusted execution sandbox, or automatic replacement for every build/cache tool.

## Install and first build

Use Node.js 22.13+ (Node 22 CI tested; built-in SQLite may emit an experimental warning). Obtain a qualified private tarball from the repository's candidate workflow, extract the ZIP and verify its SHA-256 against SHA256SUMS. Do not install an intermediate unqualified artifact.

```sh
npm install --offline --ignore-scripts ./continuum-next.tgz
```

```js
import {SQLiteStore, NextEngine, digest} from 'continuum-next-experimental/native';

const store = await SQLiteStore.open('cache.sqlite');
try {
  const bytes = Uint8Array.of(1, 2, 3);
  const engine = new NextEngine(store, 'example');
  const plan = {
    nodes: [
      {kind:'source', id:'input', bytes:bytes.length,
       sha256:await digest(bytes), load(out){out.set(bytes)}},
      {kind:'compute', id:'output', bytes:bytes.length,
       operator:'example.xor', version:'1', config:'165', deps:['input'],
       compute([input],out){for(let i=0;i<out.length;i++)out[i]=input[i]^165}}
    ],
    outputs:['output']
  };
  const result = await engine.build(plan,{budgetBytes:32*1048576});
  console.log(result);
  await engine.visitPublished(32*1048576,(_,output)=>console.log(output));
} finally {store.close()}
```

For browser bundlers use the `/browser` entry point and `await BrowserStore.open('trusted-cache')`. Serve module workers from the same secure origin; OPFS and WebGPU are feature-dependent, not guaranteed on every browser. The default entry point contains platform-neutral APIs. TypeScript resolves declarations for all three entry points under NodeNext or Bundler resolution; `strict` is recommended.

## Choose an execution path

| API | Use | Validation ceiling |
|---|---|---|
| NextEngine.build | Resident deterministic DAG | 100,000 nodes |
| StreamEngine.buildStream | Fixed-chunk unary byte transforms | 500,000 chunks / 1 million logical nodes |
| PagedGraphEngine.buildPaged | Topologically indexed random-access provider | 1 million nodes |
| planAssetPack | Deterministic stored ZIP32 assets | 4,096 files, 100,000 nodes, ZIP32 bounds |
| buildFile | Deterministic graph/stream selection | Selected mode ceiling |

These are input validation limits, not universal workload performance promises. Cooperative managed buffer budgets exclude caller/provider backing storage, runtime/worker memory, metadata and process RSS. Keep source inputs stable, provide deterministic callbacks and increment operator version/config when semantics change. Do not retain callback buffers. Use an isolated trusted cache per security domain.

## Resume, publish, export

A pending build resumes only with the identical plan identity and settings. Inspect via `await engine.inspect()`; explicitly discard a different pending identity via `discardPending(identity)`. Never discard automatically on errors. Cancellation is cooperative. Successful publication is atomic within the cache; external export is a separate operation. Use native `exportFile` for a synced, no-clobber file or `writePublished` for a caller-owned staged sink. For fused warm visitors, stage output and commit it only after the entire build succeeds. A callback failure may leave partial external output if the caller writes directly.

```sh
npx --no-install continuum-next transform --db cache.sqlite --project file --input input.bin --output v1.bin --stream
npx --no-install continuum-next inspect --db cache.sqlite --project file
npx --no-install continuum-next export --db cache.sqlite --project file --output recovered.bin
```

Read/maintenance commands require an existing database. Output names must not exist and must not alias inputs or SQLite sidecars. Existing parent directories, trusted regular files, and hard-link-capable output filesystem are required. Abrupt process death can leave a temporary export file; inspect it only after stopping writers. Internal publication can succeed before an external export fails. Retry export rather than rerunning compute unnecessarily.

## Storage and upgrade

SQLite uses WAL and FULL synchronous, validates ownership/schema/version and marks exact-layout legacy alpha.1 caches with application_id 1129598257 and user_version 1. Before opening an old cache, stop all clients and make a consistent backup (including any uncheckpointed WAL, or use SQLite backup tooling). Do not mix versions on one cache. The old M0 browser format is unrelated. SQLite and browser stores are not portable disk formats. Unknown schemas/versions fail closed; matching unmarked legacy schema is a compatibility heuristic, not proof of ownership. Never import arbitrary untrusted database files.

IndexedDB is the portable browser default. Optional raw objects, Blob and OPFS use explicit backend namespaces; keep the same locator to reopen. OPFS requires secure context, Web Locks, workers and directory access; no automatic migration/fallback. Browser quota, eviction, and physical-device durability are not guaranteed. Native/OPFS compaction is explicit and requires free disk space and appropriate exclusive access. Resumable `collectGarbage` removes unreachable historical data, not current roots, pending frontiers or pinned publications. Do not auto-expire crashed reader pins.

## Trust and security

Plans, callbacks, storage adapters, local cache directories, module bytes and executors must be trusted. Integrity hashes detect accidental corruption, not malicious substitution of valid hashes/metadata. Remote execution is opt-in and limited to built-in byte kernels. The service binds loopback; use a trusted TLS proxy or SSH tunnel for remote access. Keep bearer tokens secret; enforce network access control. Resource limits and deadlines do not make the service safe to expose to arbitrary internet clients. No arbitrary code execution endpoint or public multi-tenant support.

## Support and release status

Node native qualification covers Linux, Windows, macOS; browser CI covers Chromium, Firefox and WebKit, not physical iPad hardware. Prior scale evidence includes 2 GiB native file and one-million-node indexed graph, with workload-specific cooperative budgets. Earlier competitor comparisons are not universal performance guarantees. Durably was faster on strict unchanged benchmark comparisons. No physical power-loss certification, quota guarantees, malicious cache tolerance, production SLA or public license. Report reproducible issues with version, platform, minimal plan, redacted logs and expected vs actual output; do not include secrets or private source bytes.

Repository documentation: [API and historical architecture contract](https://github.com/mmm746117-oss/Continuum/blob/continuum-next/docs/planning/NEXT_CONTRACT.md), [release qualification evidence](https://github.com/mmm746117-oss/Continuum/blob/continuum-next/docs/planning/NEXT_RELEASE_GATE.md), [real asset bundle example](https://github.com/mmm746117-oss/Continuum/tree/continuum-next/examples/asset-bundle). Candidate status must be verified against its exact commit and tarball digest. [Candidate workflow](https://github.com/mmm746117-oss/Continuum/actions/workflows/next-candidate.yml).

## Integration and performance tuning (development revision)

For Vite 6 development mode, prevent dependency prebundling from relocating the SDK's relative module-worker URLs:

```js
export default {
  optimizeDeps: { exclude: ['continuum-next-experimental', 'continuum-next-experimental/browser'] }
};
```

This configuration passed the installed alpha.2 Chromium benchmark; other bundlers and production bundling configurations require separate qualification.

The development SDK adds `buildAndWriteGraph(engine, plan, sink, options)` (stage external sink until success) and `buildAndExportGraph(engine, plan, newFilePath, options)` (native staged no-clobber export). These additions are not in the frozen alpha.2 tarball. The latter is undergoing qualification. Known published outputs can be read with `writePublished` and expected generation/identity guards instead of re-running a build; output-only retrieval verifies output bytes, not all non-output cache objects.

For workloads with many ready independent nodes, try `SQLiteStore.open(path,{nativeMetadataHash:true})` and `engine.build(plan,{concurrency:8,budgetBytes:32*1048576})`. The development texture benchmark showed 5.5–15.7% lower cold wall time versus portable concurrency 1 across three native OS, not versus the SDK's default concurrency 4. Larger batches trade managed memory and checkpoint replay granularity for fewer transactions. WAL/FULL and SHA-256 verification remain unchanged. Keep defaults unless matched workload evidence justifies a change. See [benchmark](https://github.com/mmm746117-oss/Continuum/actions/runs/47580231928).
