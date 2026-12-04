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

Use the same namespace and plan identity after interruption. Source changes require a new SHA-256; operator implementation changes require a new version/config. A different unfinished plan is rejected until explicitly discarded using `discardPending((await engine.inspect()).pending.identity)`. This does not delete the old root or reclaim historic payloads. An AbortSignal cancels at unit boundaries, not necessarily instantly during caller code. Progress callbacks run after commit. A new writer takes ownership and fences previous writes.

Inputs must be treated as read-only; callbacks fill preallocated buffers and must not retain buffers or allocate undeclared scratch. The cooperative budget reserves a conservative multiple of each node's input/output buffers and declared scratch; browser internals, metadata, user-held input and destination buffers are not measured. Output iteration pins one manifest, visits fixed chunks sequentially, and does not assemble the whole artifact. Consumers must not retain buffers without accounting for their own memory. General validation requires workload-specific independent expected outputs.

See [experimental roadmap](planning/EXPERIMENTAL_ROADMAP.md). The original fixed fixture and M0 HOLD remain separate.
