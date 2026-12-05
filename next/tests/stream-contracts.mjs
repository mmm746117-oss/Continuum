import {StreamEngine,NextEngine,planChunks,digest,collectGarbage} from '../sdk.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
const opts={chunkBytes:32,budgetBytes:128*1024,concurrency:4};
const make=(edited=false)=>{const bytes=new Uint8Array(260*32+7);for(let i=0;i<bytes.length;i++)bytes[i]=((i>>>5)*17+i*31)&255;if(edited)bytes[5*32+3]^=1;return bytes};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection: '+re)}
async function verify(e,input){let offset=0;await e.visitPublished(opts.budgetBytes,(_,b)=>{for(const x of b)check(x===(input[offset++]^165),'incorrect output byte')});check(offset===input.length,'output length')}
export async function streamSuite(store,pool){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const e=new StreamEngine(store,'stream'),before=make(),edited=make(true);let first,latest;
 await run('Bounded streaming build and ordered multi-page output',async()=>{
  first=await e.buildStream(new Blob([before]),{...opts,pool});check(first.published&&first.total===522&&first.digestIndexBytes===0&&first.peakManagedBytes<=opts.budgetBytes);
  const h=await store.read('header:'+first.generation);check(h.outputPages===3&&h.outputCount===261);
  await verify(e,before);check(first.lookupBatches>=first.batches&&first.lookupBatches<=2*first.batches,'lookup window count');
  check(first.verificationBatches<first.batches,'verification should use wider budgeted windows');
  return {total:first.total,peakManagedBytes:first.peakManagedBytes,digestIndexBytes:first.digestIndexBytes,lookupBatches:first.lookupBatches,verificationBatches:first.verificationBatches};
 });
 await run('Interrupted edit preserves old root; resumes durable pairs',async()=>{
  const c=new AbortController();await reject(()=>e.buildStream(new Blob([edited]),{...opts,pool,signal:c.signal,onProgress:p=>{if(p.committed>=16)c.abort()}}),/AbortError/);
  const s=await e.inspect();check(s.root.generation===first.generation&&s.pending.committed===16);await verify(e,before);
  latest=await e.buildStream(new Blob([edited]),{...opts,pool});check(latest.initial===16&&latest.published&&latest.computed===0&&latest.staged===0);await verify(e,edited);
  const warm=await e.buildStream(new Blob([edited]),opts);check(!warm.published&&warm.reused===522&&warm.computed===0&&warm.lookupBatches===0&&warm.peakManagedBytes<=opts.budgetBytes);
  return {initial:latest.initial,repeatReused:warm.reused};
 });
 await run('Share deterministic action cache with general DAG and reclaim history',async()=>{
  const general=new NextEngine(store,'stream-general'),p=await planChunks(new Blob([edited]),opts),r=await general.build(p,opts);
  check(r.staged===0&&r.computed===0&&r.reused===522,'cross-mode reuse');await verify(general,edited);
  const gc=await collectGarbage(store,{pageSize:128});check(gc.done);
  check((await store.scanKeys('out:'+first.generation+':')).length===0);await verify(e,edited);
  return {reused:r.reused,deleted:gc.deleted};
 });
 await run('Changed second-pass source cannot publish',async()=>{
  const small=new Uint8Array([1,2,3,4]),other=new Uint8Array([1,2,3,5]);let calls=0;
  const source={size:4,slice(start,end){return {async arrayBuffer(){const b=(calls++<2?small:other).slice(start,end);return b.buffer}}}};
  const bad=new StreamEngine(store,'stream-mutation');
  await reject(()=>bad.buildStream(source,{chunkBytes:2,budgetBytes:65536,concurrency:1}),/input changed between scan and build/);
  const s=await bad.inspect();check(!s.root&&s.pending.committed===4);
  check(await bad.discardPending(s.pending.identity));check((await bad.buildStream(new Blob([small]),{chunkBytes:2,budgetBytes:65536})).published);
 });
 await run('Strict warm verification catches corrupted payload and budget preflight',async()=>{
  const g=(await e.inspect()).root.generation,entry=await store.read('entry:'+g+':1'),key='obj:'+entry.digest,old=await store.read(key),corrupt=old.slice();corrupt[0]^=1;
  await store.atomic([key],t=>t.put(key,corrupt));
  try{await reject(()=>e.buildStream(new Blob([edited]),opts),/object integrity failure/)}finally{await store.atomic([key],t=>t.put(key,old))}
  const limited=new StreamEngine(store,'stream-budget');await reject(()=>limited.buildStream(new Blob([before]),{...opts,budgetBytes:1}),/managed reservation/);check((await limited.inspect()).epoch===0);
  await verify(e,edited);
 });
 await run('Fused unchanged visitor preserves order, pin and buffer independence',async()=>{
  let i=0;
  const r=await e.buildStream(new Blob([edited]),{...opts,onVerifiedOutput:async(entry,b)=>{
   check((await store.scanKeys('pin:')).length===1,'missing pin');
   check(entry.id==='out-'+Math.floor(i/32),'fused order');
   for(const x of b)check(x===(edited[i++]^165),'fused bytes');
   b.fill(0);
  }});
  check(i===edited.length&&r.visitedUnchanged&&!r.published&&!r.readOnlyWarm);
  check((await store.scanKeys('pin:')).length===0);await verify(e,edited);
 });
 return rows;
}
