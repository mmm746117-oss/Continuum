import {NextEngine,digest} from '../engine.mjs';
import {collectGarbage} from '../gc.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
const opts={budgetBytes:1048576,concurrency:8};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection: '+re)}
async function plan(edited=false){
 const nodes=[];for(let i=0;i<260;i++){
  const bytes=new Uint8Array([i&255,i>>>8,edited&&i===5?1:0]),sha256=await digest(bytes);
  nodes.push({kind:'source',id:'node-'+i,bytes:3,sha256,load(out){out.set(bytes)}});
 }
 return {nodes,outputs:nodes.map(n=>n.id).reverse()};
}
async function verify(e,edited=false){
 let j=259;await e.visitPublished(opts.budgetBytes,(entry,b)=>{
  check(entry.id==='node-'+j&&b[0]===(j&255)&&b[1]===(j>>>8)&&b[2]===(edited&&j===5?1:0),'incorrect ordered bytes at '+j);j--;
 });check(j===-1,'output count');
}
export async function indexSuite(store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const p=await plan(),q=await plan(true),e=new NextEngine(store,'index-project');let first;
 await run('Multi-page index and bounded strict verification',async()=>{
  first=await e.build(p,opts);check(first.published&&first.total===260&&first.verifiedObjects===260&&first.digestIndexBytes===260*32);
  check(first.verificationBatches<260&&first.peakManagedBytes<=opts.budgetBytes);
  const h=await store.read('header:'+first.generation);
  check(h.outputCount===260&&h.outputPages===3&&!('outputs' in h));
  check((await store.scanKeys('out:'+first.generation+':')).length===3);
  await verify(e);
  const warm=await e.build(p,opts);check(!warm.published&&warm.reused===260&&warm.verifiedObjects===260&&warm.verificationBatches<260&&warm.digestIndexBytes===260*32);
  return {verificationBatches:warm.verificationBatches,verifiedObjects:warm.verifiedObjects,peakManagedBytes:warm.peakManagedBytes,digestIndexBytes:warm.digestIndexBytes};
 });
 await run('Interrupted output-index write resumes without replacing old root',async()=>{
  let cut=false;const proxy={read:k=>store.read(k),readMany:k=>store.readMany(k),atomic:async(keys,fn,options)=>{
   const r=await store.atomic(keys,fn,options);
   if(!cut&&keys.some(k=>k.startsWith('out:'))){cut=true;throw Error('cut after committed index page batch')}
   return r;
  }};
  const interrupted=new NextEngine(proxy,'index-project');await reject(()=>interrupted.build(q,opts),/cut after committed/);
  const s=await e.inspect();check(cut&&s.root.generation===first.generation&&s.pending.committed===260);await verify(e);
  const r=await e.build(q,opts);check(r.initial===260&&r.computed===0&&r.staged===0&&r.published);
  await verify(e,true);return {initial:r.initial,verificationBatches:r.verificationBatches};
 });
 await run('Hash-linked page corruption fails closed for warm build and reader',async()=>{
  const g=(await e.inspect()).root.generation,key='out:'+g+':1',old=await store.read(key);
  await store.atomic([key],t=>t.put(key,{...old,indices:[...old.indices].reverse()}));
  try{
   await reject(()=>e.build(q,opts),/output page integrity failure/);
   await reject(()=>e.visitPublished(opts.budgetBytes,()=>{}),/output page integrity failure/);
  }finally{await store.atomic([key],t=>t.put(key,old))}
  check((await store.scanKeys('pin:')).length===0);await verify(e,true);
 });
 await run('Legacy header read compatibility and garbage collection of old index pages',async()=>{
  const g=(await e.inspect()).root.generation,key='header:'+g,header=await store.read(key);
  await store.atomic([key],t=>t.put(key,{identity:header.identity,count:header.count,outputs:q.nodes.map((_,i)=>259-i)}));
  try{await verify(e,true);check(!(await e.build(q,opts)).published)}
  finally{await store.atomic([key],t=>t.put(key,header))}
  const trim=await collectGarbage(store,{pageSize:64});check(trim.done);
  check((await store.scanKeys('out:'+first.generation+':')).length===0);
  check((await store.scanKeys('out:'+g+':')).length===3);await verify(e,true);
  return {deleted:trim.deleted,objectsDeleted:trim.objectsDeleted};
 });
 return rows;
}
