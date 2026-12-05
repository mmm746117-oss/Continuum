import {Continuum,sha256,StreamSHA256,planBlobTransform,exportPublished,planAssetPack} from '../dist/core/index.js';
const results=[];
const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error('expected '+JSON.stringify(b)+' got '+JSON.stringify(a))};
async function rejects(fn,match){try{await fn()}catch(e){if(String(e).includes(match))return;throw e}throw Error('expected rejection: '+match)}
async function test(label,fn){try{await fn();results.push({label,pass:true})}catch(e){results.push({label,pass:false,error:String(e),stack:e.stack})}}
const src=async(id,values)=>{const bytes=Uint8Array.from(values);return {kind:'source',id,bytes:bytes.length,sha256:await sha256(bytes),load(out){out.set(bytes)}}};
const op=(id,deps,bytes,compute,version='1')=>({kind:'compute',id,deps,bytes,compute,operator:'test-'+id,version,config:'{}'});
const plan=async(a=[1,2,3,4],version='1')=>({nodes:[await src('a',a),await src('b',[10,20,30,40]),op('sum',['a','b'],4,([x,y],o)=>o.set(x.map((v,i)=>v+y[i])),version),op('untouched',['b'],4,([x],o)=>o.set(x.map(v=>v+1))),op('final',['sum','untouched'],8,([x,y],o)=>{o.set(x);o.set(y,4)})],outputs:['final','untouched']});
const opts={budgetBytes:65536};
const core=()=>new Continuum('test-'+crypto.randomUUID());
async function read(c){const all=[];await c.visitPublished(opts.budgetBytes,(e,b)=>all.push([e.id,Array.from(b)]));return all}
const base=[['final',[11,22,33,44,11,21,31,41]],['untouched',[11,21,31,41]]];
const edit=[['final',[19,22,33,44,11,21,31,41]],['untouched',[11,21,31,41]]];
await test('fresh build, independent arithmetic oracle and zero-kernel repeat',async()=>{
 const c=core(),p=await plan(),r=await c.build(p,opts);eq([r.staged,r.computed,r.reused,r.published],[2,3,0,true]);eq(await read(c),base);
 const w=await c.build(p,opts);eq([w.staged,w.computed,w.reused,w.published],[0,0,5,false]);eq(await read(c),base);
});
await test('selective dependency reuse and version invalidation',async()=>{
 const c=core();await c.build(await plan(),opts);const r=await c.build(await plan([9,2,3,4]),opts);eq([r.staged,r.computed,r.reused],[1,2,2]);eq(await read(c),edit);
 const v=await c.build(await plan([9,2,3,4],'2'),opts);eq([v.staged,v.computed,v.reused],[0,2,3]);eq(await read(c),edit);
});
await test('cancel after committed node, old root and resume',async()=>{
 const c=core();await c.build(await plan(),opts);const p=await plan([9,2,3,4]),controller=new AbortController();
 await rejects(()=>c.build(p,{...opts,signal:controller.signal,onProgress:x=>{if(x.committed===3)controller.abort()}}),'AbortError');
 eq((await c.inspect()).pending.entries.length,3);eq(await read(c),base);
 const r=await c.build(p,opts);eq([r.initial,r.staged,r.computed,r.reused],[3,0,1,1]);eq(await read(c),edit);
});
await test('cancel inside compute leaves unfinished unit uncommitted',async()=>{
 const c=core(),p=await plan(),controller=new AbortController();const node=p.nodes[2],compute=node.compute;node.compute=(i,o)=>{compute(i,o);controller.abort()};
 await rejects(()=>c.build(p,{...opts,signal:controller.signal}),'AbortError');eq((await c.inspect()).pending.entries.length,2);
 const r=await c.build(await plan(),opts);eq([r.initial,r.computed],[2,3]);eq(await read(c),base);
});
await test('stale writer fenced by competing writer',async()=>{
 const c=core(),p=await plan();let enter,release;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r);
 const slow={...p,nodes:p.nodes.map((n,i)=>i===0?{...n,load:async o=>{n.load(o);enter();await gate}}:n)};
 const first=c.build(slow,opts).then(()=>null,e=>String(e));
 await entered;const r=await c.build(p,opts);release();eq(r.published,true);if(!(await first).includes('stale writer'))throw Error('stale writer accepted');eq(await read(c),base);
});
await test('different pending plan refused; explicit discard preserves root',async()=>{
 const c=core();await c.build(await plan(),opts);const p=await plan([9,2,3,4]),q=await plan([8,2,3,4]);
 await rejects(()=>c.build(p,{...opts,budgetBytes:1}),'reservation rejected');
 await rejects(()=>c.build(q,opts),'different pending plan');eq(await read(c),base);
 const id=(await c.inspect()).pending.identity;eq(await c.discardPending(id),true);eq(await read(c),base);
 await c.build(q,opts);eq((await read(c))[0][1][0],18);
});

await test('source identity rejects wrong bytes and permits corrected resume',async()=>{
 const c=core(),p=await plan();p.nodes[0].load=o=>o.fill(255);
 await rejects(()=>c.build(p,opts),'source digest mismatch');eq((await c.inspect()).pending.entries.length,0);await c.build(await plan(),opts);eq(await read(c),base);
});
await test('invalid graph rejected before opening namespace',async()=>{
 const c=core(),p=await plan();p.nodes.reverse();await rejects(()=>c.build(p,opts),'dependency must precede');
});
await test('actual payload corruption fails closed for read and repeat',async()=>{
 const c=core(),p=await plan(),r=await c.build(p,opts),e=r.manifest.entries.find(e=>e.id==='final');
 const db=await new Promise((ok,no)=>{const q=indexedDB.open('continuum-core-v1-'+c.namespace);q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
 try{await new Promise((ok,no)=>{const t=db.transaction('payloads','readwrite');t.oncomplete=ok;t.onabort=()=>no(t.error);t.objectStore('payloads').put({bytes:new Uint8Array(e.bytes),digest:e.digest},e.key)})}finally{db.close()}
 await rejects(()=>read(c),'payload integrity failure');await rejects(()=>c.build(p,opts),'payload integrity failure');
});
await test('streamed reader pins old root during a new publication',async()=>{
 const c=core();await c.build(await plan(),opts);const seen=[];
 await c.visitPublished(opts.budgetBytes,async(e,b)=>{seen.push([e.id,Array.from(b)]);if(seen.length===1)await c.build(await plan([9,2,3,4]),opts)});
 eq(seen,base);eq(await read(c),edit);
});
await test('second workload: chunked XOR byte transform',async()=>{
 const c=core(),p={nodes:[await src('chunk',[0,127,255]),op('xor',['chunk'],3,([x],o)=>o.set(x.map(v=>v^0xaa)))],outputs:['xor']};
 await c.build(p,opts);eq(await read(c),[['xor',[170,213,85]]]);
});

const sweep=async(c,size=2)=>{let after=null,deleted=0,scanned=0,pins=0;do{const r=await c.cleanup(after,size);deleted+=r.deleted;scanned+=r.scanned;pins=Math.max(pins,r.protectedPins);after=r.nextAfter}while(after!==null);return {deleted,scanned,pins}};
await test('incremental SHA-256 known answers and fragmented boundary vectors',async()=>{
 eq(new StreamSHA256().digestHex(),'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
 eq(new StreamSHA256().update(new TextEncoder().encode('abc')).digestHex(),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 for(const n of [1,55,56,57,63,64,65,127,128,129,1023,65539]){
  const a=Uint8Array.from({length:n},(_,i)=>(i*31+7)&255),s=new StreamSHA256();let i=0;
  while(i<n){const k=Math.min(n,i+1+(i%97));s.update(a.subarray(i,k));i=k}
  eq(s.digestHex(),await sha256(a));await rejects(()=>Promise.resolve(s.digestHex()),'finalized');
 }
});
await test('cleanup protects pinned old output, pending work and reused chunks',async()=>{
 const c=core();await c.build(await plan(),opts);const seen=[];
 await c.visitPublished(opts.budgetBytes,async(e,b)=>{
  seen.push([e.id,Array.from(b)]);
  if(seen.length===1){await c.build(await plan([9,2,3,4]),opts);const r=await sweep(c);eq([r.deleted,r.pins],[0,1])}
 });
 eq(seen,base);eq((await sweep(c)).deleted,3);eq(await read(c),edit);
 const controller=new AbortController(),p=await plan([7,2,3,4]);
 await rejects(()=>c.build(p,{...opts,signal:controller.signal,onProgress:x=>{if(x.committed===3)controller.abort()}}),'AbortError');
 eq((await sweep(c)).deleted,0);eq(await read(c),edit);
 const id=(await c.inspect()).pending.identity;await c.discardPending(id);
 eq((await sweep(c)).deleted,2);eq(await read(c),edit);
});
await test('pin released when output callback throws',async()=>{
 const c=core();await c.build(await plan(),opts);
 await rejects(()=>c.visitPublished(opts.budgetBytes,()=>{throw Error('sink failure')}),'sink failure');
 await c.build(await plan([9,2,3,4]),opts);
 const r=await sweep(c);eq([r.deleted,r.pins],[3,0]);
});
const xor={operator:'xor',version:'1',config:'170',transform(input,out,offset){for(let i=0;i<out.length;i++)out[i]=input[i]^((offset+i+170)&255)}};
const budget=8*1024*1024,chunk=512*1024;
await test('32 MiB file scan, transform, streaming export and one-chunk edit',async()=>{
 const size=32*1024*1024+17,source=new Uint8Array(size);
 for(let i=0;i<size;i++)source[i]=(i*37+(i>>>17))&255;
 // Whole buffers exist ONLY in this independent test oracle, not in the library scan/export.
 const expected=new Uint8Array(size);for(let i=0;i<size;i++)expected[i]=source[i]^((i+170)&255);
 let p=await planBlobTransform(new Blob([source]),xor,{budgetBytes:budget,chunkBytes:chunk});
 eq(p.sourceSha256,await sha256(source));eq(p.chunks,65);
 if(p.peakManagedBytes>budget)throw Error('scan budget exceeded');
 const c=core(),r=await c.build(p.plan,{budgetBytes:budget});eq([r.staged,r.computed,r.reused],[65,65,0]);
 if(r.peakManagedBytes>budget)throw Error('build budget exceeded');
 let offset=0;const sink=()=>new WritableStream({write(b){for(let j=0;j<b.length;j++)if(b[j]!==expected[offset+j])throw Error('byte mismatch '+(offset+j));offset+=b.length}});
 let out=await exportPublished(c,sink(),budget);eq([out.bytes,out.sha256,offset],[size,await sha256(expected),size]);
 source[chunk+123]^=7;expected[chunk+123]^=7;p=await planBlobTransform(new Blob([source]),xor,{budgetBytes:budget,chunkBytes:chunk});
 const edited=await c.build(p.plan,{budgetBytes:budget});eq([edited.staged,edited.computed,edited.reused],[1,1,128]);
 offset=0;out=await exportPublished(c,sink(),budget);eq([out.bytes,out.sha256,offset],[size,await sha256(expected),size]);
 const repeat=await c.build(p.plan,{budgetBytes:budget});eq([repeat.computed,repeat.reused],[0,130]);eq((await sweep(c,128)).deleted,2);
 results.push({label:'32 MiB observed metrics',pass:true,metrics:{bytes:size,chunks:p.chunks,scanPeak:p.peakManagedBytes,buildPeak:r.peakManagedBytes,editComputed:edited.computed,repeatComputed:repeat.computed}});
});
await test('blob plan rejects undersized budget and aborted scan',async()=>{
 const b=new Blob([new Uint8Array(4096)]);
 await rejects(()=>planBlobTransform(b,xor,{budgetBytes:4096,chunkBytes:4096}),'reservation rejected');
 const controller=new AbortController();await rejects(()=>planBlobTransform(b,xor,{budgetBytes:budget,chunkBytes:512,signal:controller.signal,onScan:()=>controller.abort()}),'AbortError');
});
await test('sink error propagates and releases reader pin',async()=>{
 const c=core();await c.build(await plan(),opts);
 await rejects(()=>exportPublished(c,new WritableStream({write(){throw Error('write rejected')}}),opts.budgetBytes),'write rejected');
 eq((await c.cleanup()).protectedPins,0);
});
await test('actual worker termination at committed frontier, then resume',async()=>{
 const namespace='worker-'+crypto.randomUUID(),c=new Continuum(namespace);
 const run=(pause)=>new Promise((resolve,reject)=>{
  const w=new Worker('./core-crash-worker.mjs',{type:'module'}),timer=setTimeout(()=>{w.terminate();reject(Error('worker timeout'))},30000);
  w.onerror=e=>{clearTimeout(timer);w.terminate();reject(Error(e.message))};
  w.onmessage=({data:m})=>{clearTimeout(timer);w.terminate();if(m.error)reject(Error(m.error));else resolve(m)};
  w.postMessage({namespace,pause});
 });
 const cut=await run(true);eq(cut.committed,3);eq((await c.inspect()).pending.entries.length,3);eq((await c.inspect()).root,null);
 const resumed=await run(false);eq([resumed.initial,resumed.computed,resumed.published],[3,1,true]);eq(await read(c),[['out1',[5,7,9]],['out2',[11,13,15]]]);
});

const assets=()=>[
 {path:'scenes/intro.txt',blob:new Blob(['hello Continuum'])},
 {path:'images/背景.bin',blob:new Blob([Uint8Array.from({length:1025},(_,i)=>i&255)])},
 {path:'empty.txt',blob:new Blob([])}
];
async function zipExport(c){
 const pieces=[];const receipt=await exportPublished(c,new WritableStream({write(b){pieces.push(b.slice())}}),budget);
 const bytes=new Uint8Array(await new Blob(pieces).arrayBuffer());eq(receipt.sha256,await sha256(bytes));return {bytes,sha256:receipt.sha256};
}
await test('standard ZIP32 asset archive, deterministic order, selective reuse, old root and resume',async()=>{
 const c=core(),a=assets(),options={budgetBytes:budget,chunkBytes:512};
 const p=await planAssetPack(a,options),r=await c.build(p.plan,{budgetBytes:budget});eq([r.staged,r.computed],[11,0]);
 const first=await zipExport(c);eq(first.bytes.length,p.zipBytes);
 const reorder=await planAssetPack([...a].reverse(),options),warm=await c.build(reorder.plan,{budgetBytes:budget});eq([warm.staged,warm.computed,warm.reused,warm.published],[0,0,11,false]);
 const next=assets(),changed=Uint8Array.from({length:1025},(_,i)=>i&255);changed[513]=17;next[1].blob=new Blob([changed]);
 const edit=await planAssetPack(next,options),controller=new AbortController();
 await rejects(()=>c.build(edit.plan,{budgetBytes:budget,signal:controller.signal,onProgress:p=>{if(p.committed===4)controller.abort()}}),'AbortError');
 eq((await zipExport(c)).sha256,first.sha256);
 const resume=await c.build(edit.plan,{budgetBytes:budget});eq([resume.initial,resume.staged,resume.computed,resume.reused],[4,1,0,6]);
 const second=await zipExport(c);if(second.sha256===first.sha256)throw Error('edit did not change archive');
 const encode=b=>btoa(String.fromCharCode(...b));
 window.assetZipEvidence={base:encode(first.bytes),edited:encode(second.bytes),baseDigest:first.sha256,editedDigest:second.sha256,assets:p.assets,editedAssets:edit.assets};
 eq((await sweep(c)).deleted,3);
});
await test('ZIP paths, duplicates, conflicts and budget validation',async()=>{
 for(const path of ['../bad','/abs','a\\b','C:bad','a//b','a/..','NUL.txt','a.','a\u0000b']){
  await rejects(()=>planAssetPack([{path,blob:new Blob(['x'])}],{budgetBytes:budget}),'unsafe');
 }
 const b=new Blob(['x']);
 await rejects(()=>planAssetPack([{path:'A.txt',blob:b},{path:'a.txt',blob:b}],{budgetBytes:budget}),'duplicate');
 await rejects(()=>planAssetPack([{path:'a',blob:b},{path:'a/b',blob:b}],{budgetBytes:budget}),'conflict');
 await rejects(()=>planAssetPack([{path:'a',blob:b}],{budgetBytes:1}),'reservation rejected');
 const controller=new AbortController();
 await rejects(()=>planAssetPack(assets(),{budgetBytes:budget,chunkBytes:512,signal:controller.signal,onScan:()=>controller.abort()}),'AbortError');
});
window.coreResults=results;


