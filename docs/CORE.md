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

The scan uses Blob slices and an incremental SHA-256; source digest and per-chunk fingerprints are verified, the export hashes the actual byte stream with sink backpressure. Output is same-size per chunk. Up to 512 chunks / 1024 nodes; empty files unsupported in this slice. The scan re-reads the file on each new preparation and build may re-read source chunks. File-level atomic publication refers to IndexedDB, not the external destination (a failed stream may contain partial output). Budget excludes caller-owned Blob, destination buffering, metadata, runtime and external allocations; scan/build/export peaks are separate serial phases. The stream hash uses fixed-size working buffers.

Cleanup deletes only keys not referenced by the published root, pending frontier or durable reader pins. It scans at most the requested page of keys per transaction (maximum 512). New keys before the cursor may need a later full sweep. Concurrent writers are fenced, not scheduled. Reader pins are released on normal completion/error; an abruptly terminated reader may leak a pin and retain historic data. Up to 32 pins, no automatic expiry or unsafe force-unpin. Coordinate upgrades: older E1 clients don't create durable reader pins, so don't use cleanup concurrently with old clients. No automatic cleanup policy yet.
