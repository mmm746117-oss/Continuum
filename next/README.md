# Continuum Next — isolated foundation

This branch preserves the completed browser alpha on main. Next is a **new experimental storage format**, not a compatible upgrade. No public release or license change.

Modules:
- `engine.mjs`: pure deterministic binary DAG, source digest validation, actual-output-based action keys, historical/cross-project CAS within a trusted store, bounded concurrent async ready windows, atomic batch checkpoints, constant-size frontier/root state, per-node indexed records, strict payload verification and immutable publication.
- `idb.mjs`: strict IndexedDB backend.
- `sqlite.mjs`: native Node.js SQLite backend (Node 22.13+; built-in node:sqlite may warn experimental), WAL + FULL synchronous. File durability is not a power-loss certification.
- `store.mjs`: shared declared-key synchronous atomic transaction contract.

Example:
```js
import {NextEngine,digest} from './engine.mjs';
import {SQLiteStore} from './sqlite.mjs';
const store=await SQLiteStore.open('cache.sqlite');
try{
 const source=new Uint8Array([1,2,3]);
 const engine=new NextEngine(store,'example');
 const plan={nodes:[
  {kind:'source',id:'input',bytes:3,sha256:await digest(source),load(out){out.set(source)}},
  {kind:'compute',id:'output',bytes:3,operator:'xor',version:'1',config:'1',deps:['input'],compute([x],out){for(let i=0;i<x.length;i++)out[i]=x[i]^1}}
 ],outputs:['output']};
 console.log(await engine.build(plan,{budgetBytes:8*1048576,concurrency:4}));
 await engine.visitPublished(8*1048576,(entry,bytes)=>console.log(entry.id,bytes));
}finally{store.close()}
```

Browser: replace SQLiteStore with BrowserStore.open('trusted-cache') from idb.mjs. Use secure context. Close store after operations. Reconstruct identical plan and callbacks to resume; discard a different pending plan explicitly. Source bytes must match declared hashes; operator versions/config must encode every relevant environmental input. Callbacks are trusted, deterministic, read-only inputs, fill preallocated output, declare scratch and do not retain buffers. Actual output hashes drive downstream cache reuse even when an upstream input changes.

Current boundaries: 100,000 node validation cap (not a measured scale guarantee); whole graph and output index resident, metadata not part of cooperative buffer budget; ready window only; built-in worker kernels support multicore compute, maximum 16 tasks and batch is the recovery unit; one build per engine instance, budget applies to one build not multiple independent engines. Strict verification remains linear in bytes. Explicit GC is available; history is retained until collection. Use a separate trusted store per security domain. No untrusted remote cache, no migration, no native Rust/GPU/distributed support yet. Avoid opening v1 alpha data with Next. Storage backend format is not shared on disk across platforms. No superiority claim before equivalent benchmarks.

## Qualification
Run `node next/tests/native.mjs` (Node 22.13+) and `NEXT_BROWSER=chromium python next/tests/browser.py` with Playwright installed. The integrated CI matrix covers native Windows/Linux/macOS, Chromium/Firefox/WebKit, same shared contracts, actual output pruning, historical reuse, cross-project deduplication, atomic rollback, stale writers, cancellation, budget gating, corruption and real native child-process exit. Initial cross-platform contracts passed; no physical or competitor claims.

## Worker execution
Use `nativePool(4)` or `browserPool(4)` and `planChunks(blob,{name:'xor',params:{mask:165},pool})`. Built-in versioned unary and binary byte kernels share identical cache identities across inline and worker transports. Explicit extra scratch reservation covers transferred copies and result buffers; callbacks still trusted. Pool does bounded dispatch, drains running work before reporting cancellation, fails closed on transport failure. True worker threads for these kernels; arbitrary callbacks remain async in caller context. Close pool after builds. This is not a universal native code or GPU executor. Worker matrix passed.

## Resumable cache reclamation
`collectGarbage(store,{pageSize:128,maxPages:10})` from `gc.mjs` trims unreachable historical generations, actions and objects while preserving all current project roots, pending frontiers and durable reader pins. Repeat until `done:true`. The durable maintenance journal is advanced in the same strict transaction as each bounded page of marks/deletes. New claims, checkpoints, publication and reader pins fail closed during maintenance; readers already pinned may finish, release pins and retain old generations until a later sweep. A crashed reader can leave a pin; never expire it automatically. Cancellation leaves a resumable maintenance journal; resume explicitly with the same store. GC evicts historical reuse intentionally, does not delete active project roots, and never loads CAS payloads to delete them. Only trusted single-version clients may share the store; **do not mix with pre-GC clients**. This is an explicit manual trim, not automatic quota management; database physical file size may not shrink. No hard metadata RAM cap or full graph paging yet. GC matrix passed.

## Bounded verification reads and output index pages
Strict verification groups entry reads and payload reads into budgeted windows, rehashing each distinct object within a window and validating every dependency identity. New publications have 128-index immutable pages with an ordered SHA-256 hash chain rooted in the header. Page writes are fenced and resumable before atomic root switch; GC retains pages of protected generations and collects abandoned pages. Legacy unpaged headers are read-compatible; do not use older clients or resume an older maintenance journal with changed phase definitions. Graph preparation and entry metadata still resident in memory: this is paged publication, not a fully out-of-core graph. Verification memory reservation is a cooperative estimate and batch buffers may increase peak versus serial reads. CI and benchmark pending.

## Compact digest index and native file CLI
The resident per-entry digest table now uses 32 bytes per node, plus a small object header. Final strict verification compares against this same table, not a second entry array. Prepared node descriptors and output indexes still scale with graph size; no whole-engine metadata cap. `node next/cli.mjs --help` gives the private SDK CLI. `transform` reads a regular file in bounded slices, builds using native SQLite and optional worker threads, and exports to a new file with SHA-256 receipt. Keep input immutable; file stat checks are not an atomic input snapshot. Internal publication can succeed before external export fails; `export` retries the published artifact. Export uses a synced same-directory temporary file and no-clobber hard link; unsupported filesystems fail closed. A process crash can leave a temp file. `inspect`, explicit `discard` and resumable `gc` available. Package exports `./native` and `./browser`; private/UNLICENSED, no registry publication. CLI/package and compact index tests pending.

## Out-of-core fixed-chunk execution (experimental)
`StreamEngine.buildStream(blob,{name:'xor',params:{mask:165},chunkBytes:262144,budgetBytes:33554432,concurrency:4,pool})` supports deterministic unary built-in byte kernels without a resident graph or digest array. `continuum-next transform ... --stream` selects this path. The first scan computes an ordered rolling SHA-256 identity; bounded batches persist source/output pairs, checkpoint both atomically and reuse the same CAS/action keys as the generic graph. Resumption verifies the durable prefix and final verification reconstructs the entire source identity and checks every object and action before switching the root. Output index pages generated one at a time. New validation ceiling 500,000 chunks / 1,000,000 logical nodes, not a measured scale result yet. General DAG execution remains capped at 100,000 resident nodes. Input Blob backing, browser/SQLite runtime and metadata overhead outside the cooperative budget; file input must remain immutable, source identity catches ordinary between-pass changes, not an atomic file snapshot. Same project cannot resume a different plan type without explicit discard; completed generations can switch modes with cache reuse. Old clients must not read new large headers. No registry release. Tests pending.

## Optional Rust/WASM kernels and deterministic selection
Build `next/rust-kernels` with `cargo build --release --target wasm32-unknown-unknown` and `RUSTFLAGS='-C target-feature=+simd128'`. Load trusted module bytes with `WasmExecutor.open(bytes,{maxBytes:262144,memoryLimitBytes:16777216})`; use as the explicit `pool` argument to built-in kernel nodes/stream builds. The five operators have the same action identity and semantics as JavaScript. Fixed resident linear memory is reported by `stats()` and **must be reserved separately** from the engine's cooperative buffer budget; no whole-engine RAM limit. Inline WASM is synchronous; no claim of thread/GPU acceleration. Close after use. SIMD support required for SIMD build; scalar module can be built separately. No fallback on failed execution. `selectExecution` and `buildFile` choose graph versus specialized streaming deterministically (default 8192 logical node threshold), or accept explicit mode. CLI `--auto` opts in; default remains graph for compatibility. Keep chunk/selection settings stable across interrupted jobs; differing identity fails closed. This is a resource policy, not an autotuned speed guarantee. Benchmark copies included; no speed claim pending CI.
