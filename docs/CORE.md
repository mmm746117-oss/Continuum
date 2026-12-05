# Continuum Core — experimental API

Build with `npm run build:core`. Import `dist/core/index.js` in a secure browser context (HTTPS/localhost); declaration files are generated. Run on a worker for heavy computation. No npm publication.

```js
import {Continuum, sha256} from './dist/core/index.js';
const input = new Uint8Array([1,2,3,4]);
const engine = new Continuum('my-artifact');
const plan = {
  nodes: [
    {kind:'source', id:'input', bytes:4, sha256:await sha256(input),
      load(out){out.set(input)}},
    {kind:'compute', id:'double', bytes:4, deps:['input'],
      operator:'double-u8', version:'1', config:'{}',
      compute([src],out){for(let i=0;i<out.length;i++)out[i]=src[i]*2}}
  ],
  outputs:['double']
};
const result = await engine.build(plan,{budgetBytes:8*1024*1024});
console.log(result.computed,result.reused);
await engine.visitPublished(8*1024*1024,(entry,bytes)=>console.log(entry.id,[...bytes]));
```

Use the same namespace and plan identity after interruption. Source changes require a new SHA-256; operator implementation changes require a new version/config. A different unfinished plan is rejected until explicitly discarded using `discardPending((await engine.inspect()).pending.identity)`. This does not delete the old root. Use the bounded cleanup API to reclaim unreferenced payloads. An AbortSignal cancels at unit boundaries, not necessarily instantly during caller code. Progress callbacks run after commit. A new writer takes ownership and fences previous writes.

Inputs must be treated as read-only; callbacks fill preallocated buffers and must not retain buffers or allocate undeclared scratch. The cooperative budget reserves a conservative multiple of each node's input/output buffers and declared scratch; browser internals, metadata, user-held input and destination buffers are not measured. Output iteration pins one manifest, visits fixed chunks sequentially, and does not assemble the whole artifact. Consumers must not retain buffers without accounting for their own memory. General validation requires workload-specific independent expected outputs.

See [experimental roadmap](planning/EXPERIMENTAL_ROADMAP.md). The original fixed fixture and M0 HOLD remain separate.

## Chunked file processing (E2 first slice)

```js
import {Continuum, planBlobTransform, exportPublished} from './dist/core/index.js';
const engine = new Continuum('file-transform');
const budgetBytes = 8 * 1024 * 1024;
const prepared = await planBlobTransform(file, {
  operator: 'invert', version: '1', config: '{}',
  transform(input, output) { for (let i=0; i<input.length; i++) output[i]=255-input[i]; }
}, {budgetBytes, chunkBytes: 512*1024});
await engine.build(prepared.plan, {budgetBytes});
// destination must be a WritableStream<Uint8Array> supplied by the application.
const receipt = await exportPublished(engine, destination, budgetBytes);
console.log(receipt.bytes, receipt.sha256);
let after = null;
do {
  const page = await engine.cleanup(after, 128);
  after = page.nextAfter;
} while (after !== null);
```

The scan uses Blob slices and an incremental SHA-256; source digest and per-chunk fingerprints are verified, the export hashes the actual byte stream with sink backpressure. Output is same-size per chunk. Up to 1024 chunks / 2048 nodes; empty files unsupported in this slice. The scan re-reads the file on each new preparation and build may re-read source chunks. File-level atomic publication refers to IndexedDB, not the external destination (a failed stream may contain partial output). Budget excludes caller-owned Blob, destination buffering, metadata, runtime and external allocations; scan/build/export peaks are separate serial phases. The stream hash uses fixed-size working buffers.

Cleanup deletes only keys not referenced by the published root, pending frontier or durable reader pins. It scans at most the requested page of keys per transaction (maximum 512). New keys before the cursor may need a later full sweep. Concurrent writers are fenced, not scheduled. Reader pins are released on normal completion/error; an abruptly terminated reader may leak a pin and retain historic data. Up to 32 pins, no automatic expiry or unsafe force-unpin. Coordinate upgrades: older E1 clients don't create durable reader pins, so don't use cleanup concurrently with old clients. No automatic cleanup policy yet.

## Standard asset ZIP integration

```js
import {Continuum, planAssetPack, exportPublished} from 'continuum-core-experimental';
const budgetBytes = 8*1024*1024;
const engine = new Continuum('project-assets');
const prepared = await planAssetPack([
  {path:'backgrounds/room.png', blob:backgroundFile},
  {path:'script/intro.txt', blob:scriptFile}
], {budgetBytes, chunkBytes:512*1024});
await engine.build(prepared.plan, {budgetBytes});
const receipt = await exportPublished(engine, destination, budgetBytes);
```

Select the same source files and paths to recover after interruption. The helper emits a deterministic standard ZIP32 archive using stored (uncompressed) files, UTF-8 names, fixed timestamps and per-file CRC32. Assets are sorted by path; chunk IDs are stable for unchanged paths. A changed file replaces affected data chunks and its metadata, while unchanged asset chunks are reused. Source nodes represent the already encoded ZIP parts, so staging/reuse counts (not compute counts) measure the work. This is a reference integration for asset-centric applications, not a NovelForge integration yet. No ZIP64, compression, directory entries, encryption or archive extraction. Input paths are restricted, empty files supported, up to 128 assets and 2048 total nodes. Budget covers declared slice/header buffers only, not Blob backing storage or runtime metadata. External output remains non-atomic unless the caller supplies an atomic sink.

## Install locally (experimental SDK)

```sh
npm install --ignore-scripts
npm run pack:core
npm install /path/to/Continuum/dist/sdk/continuum-core-experimental-0.1.0-alpha.2.tgz
```

Package is private and UNLICENSED pending explicit distribution/license choice; this is a local integration artifact, not a registry publication. CI installs the tarball in a clean consumer and checks ESM exports and TypeScript declarations. Browser APIs require a secure supported browser/worker context. Import is safe in Node but actual builds require browser IndexedDB.

## Core Studio browser demo
After `npm run build`, serve `dist` and open `/core-lab/`. Select local files (flat filenames) or Load example assets, then Build / resume. Re-select identical files after relaunch. Cancel is cooperative; discard pending requires confirmation. Export published ZIP uses a direct writable file when the browser supports its picker, otherwise a capped 32 MiB Blob download. The latter is not inside the declared buffer budget. Run self-test uses a distinct isolated database and actually terminates a worker at a committed frontier; it preserves project data and exports a five-case report. Browser-only UI; no guarantee of WK native export or offline installation. The scale harness runs separately in CI: 128 MiB, 256 chunks, cancellation after 129 nodes, resume, one-chunk edit, repeat, cleanup, and independent Python source/output digest comparisons. Not original terrain flagship.

## Larger bounded plans
The shared plan limit is raised to 2048 nodes (1024 two-node transform chunks). A separate 512 MiB synthetic XOR exercise uses 683 chunks of at most 768 KiB, under a declared 8 MiB buffer budget. CI verifies recovery at node 257, streamed output/source SHA-256 against Python, one-chunk edit, repeat and cleanup. This is not a total-RAM limit or the original terrain flagship. Full manifest rewrites, durable pins and caller-owned Blob backing storage still incur overhead; no unbounded graph claim. 512 MiB CI passed; see the scale evidence linked in the acceptance checklist.

The alpha.2 package includes a SHA-256 sidecar and build metadata with the CI source commit. A separate test serves the unpacked tarball to a clean browser and exercises real IndexedDB computation, output export and repeat. Cross-browser CI exercises Firefox and desktop Playwright WebKit separately; strict durability is never silently downgraded. Playwright WebKit is not physical iPad Safari. Check current workflow conclusions before using the package. Use the already deployed Studio's one-tap self-test for the final small physical Core smoke when requested; the 512 MiB test is desktop-only unless separately qualified.

Compatibility results before Studio cleanup correction: Chromium and Firefox API/Studio passed; desktop WebKit API and ZIP oracle passed but Studio temporary database deletion reported blocked. Deletion now awaits the actual success event (bounded 15 s); normal workers self-close, intentional abrupt test cut remains. No strict-durability fallback. If deletion still times out, report failure and possible late deletion, not success. Test data uses a random namespace and never deletes project databases. Updated CI pending.
