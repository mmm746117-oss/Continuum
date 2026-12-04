import {Continuum,sha256} from '../dist/core/index.js';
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
window.coreResults=results;
