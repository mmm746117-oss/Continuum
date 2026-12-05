import {NextEngine,digest} from '../engine.mjs';
import {collectGarbage,inspectMaintenance} from '../gc.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
const options={budgetBytes:65536,concurrency:1};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection: '+re)}
export async function makePlan(v){
 const x=new Uint8Array(8).fill(v);
 return {nodes:[{kind:'source',id:'source',bytes:8,sha256:await digest(x),load(out){out.set(x)}},{kind:'compute',id:'output',bytes:8,deps:['source'],operator:'gc-test-add100',version:'1',config:'{}',compute([b],out){for(let i=0;i<b.length;i++)out[i]=b[i]+100}}],outputs:['source','output']};
}
async function read(e){const got=[];await e.visitPublished(65536,(_,b)=>got.push(...b));return got}
const expected=v=>Array(8).fill(v).concat(Array(8).fill(v+100)).join();
const finish=async store=>{let r;do{r=await collectGarbage(store,{pageSize:2,maxPages:3})}while(!r.done);return r};
export async function gcSuite(store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 await run('Key-only paging and atomic blind deletion',async()=>{
  await store.atomic(['probe:a','probe:b','probe:c'],t=>{t.put('probe:a',1);t.put('probe:b',2);t.put('probe:c',3)});
  check((await store.scanKeys('probe:',null,2)).join()==='probe:a,probe:b');
  check((await store.scanKeys('probe:','probe:b',2)).join()==='probe:c');
  await reject(()=>store.atomic(['probe:a'],t=>{t.remove('probe:a');throw Error('rollback')},{writeOnly:['probe:a']}),/rollback/);
  check(await store.read('probe:a')===1);
  await reject(()=>store.atomic(['probe:a'],t=>t.get('probe:a'),{writeOnly:['probe:a']}),/undeclared read/);
  await store.atomic(['probe:a','probe:b','probe:c'],t=>{for(const k of ['probe:a','probe:b','probe:c'])t.remove(k)},{writeOnly:['probe:a','probe:b','probe:c']});
  check((await store.scanKeys('probe:')).length===0);
 });
 await run('Retain pinned old publication, roots and pending frontier through paged GC',async()=>{
  const e=new NextEngine(store,'gc-main'),other=new NextEngine(store,'gc-other'),pending=new NextEngine(store,'gc-pending');
  const old=await e.build(await makePlan(11),options);
  await other.build(await makePlan(12),options);
  const controller=new AbortController();
  await reject(async()=>pending.build(await makePlan(13),{...options,signal:controller.signal,onProgress:()=>controller.abort()}),/AbortError/);
  const pendingState=await pending.inspect();check(pendingState.pending.committed===1);
  let start,release;const started=new Promise(ok=>start=ok),gate=new Promise(ok=>release=ok),seen=[];
  const reader=e.visitPublished(65536,async(_,b)=>{seen.push(...b);if(seen.length===8){start();await gate}});
  let trim;
  try{
   await started;check((await store.scanKeys('pin:')).length===1);
   await e.build(await makePlan(14),options);
   const paused=await collectGarbage(store,{pageSize:1,maxPages:1});check(!paused.done&&paused.active);
   check((await inspectMaintenance(store)).token===paused.token);
   await reject(async()=>other.build(await makePlan(15),options),/maintenance active/);
   await reject(()=>read(other),/maintenance active/);
   await reject(()=>pending.discardPending(pendingState.pending.identity),/maintenance active/);
   trim=await finish(store);check(trim.done&&trim.token===paused.token);
   check(await store.read('header:'+old.generation)!==null,'pinned header collected');
   check((await read(e)).join()===expected(14));
   check((await read(other)).join()===expected(12));
  }finally{release();await reader}
  check(seen.join()===expected(11));check((await store.scanKeys('pin:')).length===0);
  const resumed=await pending.build(await makePlan(13),options);check(resumed.initial===1&&resumed.computed===1);
  check((await read(pending)).join()===expected(13));
  return {oldGeneration:old.generation,pages:trim.pages};
 });
 await run('Released historical generation and abandoned work reclaimed',async()=>{
  const e=new NextEngine(store,'gc-main'),oldDigest=await digest(new Uint8Array(8).fill(11));
  const oldKeys=await store.scanKeys('header:');check(oldKeys.length>=4);
  const abandoned=new NextEngine(store,'gc-abandoned'),controller=new AbortController();
  await reject(async()=>abandoned.build(await makePlan(21),{...options,signal:controller.signal,onProgress:()=>controller.abort()}),/AbortError/);
  const s=await abandoned.inspect();await abandoned.discardPending(s.pending.identity);
  const deadDigest=await digest(new Uint8Array(8).fill(21));
  const trim=await finish(store);check(trim.objectsDeleted>=3&&trim.actionsDeleted>=1,JSON.stringify(trim));
  check(await store.read('obj:'+oldDigest)===null&&await store.read('obj:'+deadDigest)===null);
  check((await store.scanKeys('mark:')).length===0);
  check((await store.scanKeys('header:')).length===3);
  check((await read(e)).join()===expected(14));
  const historical=await e.build(await makePlan(11),options);check(historical.staged===1&&historical.computed===1,'evicted cache unexpectedly reused');
  return {deleted:trim.deleted,objectsDeleted:trim.objectsDeleted,actionsDeleted:trim.actionsDeleted};
 });
 await run('Interrupted maintenance fences in-flight checkpoint and resumes safely',async()=>{
  const e=new NextEngine(store,'gc-race');let started;
  await reject(async()=>e.build(await makePlan(31),{...options,onProgress:async r=>{if(r.committed===1&&!started)started=await collectGarbage(store,{pageSize:1,maxPages:1})}}),/maintenance active/);
  check(started&&!started.done&&(await e.inspect()).pending.committed===1);
  const result=await finish(store);check(result.token===started.token);
  const r=await e.build(await makePlan(31),options);check(r.initial===1&&r.computed===1);
  check((await read(e)).join()===expected(31));
 });
 await run('Pin released when visitor throws; no payload loaded by collection',async()=>{
  const e=new NextEngine(store,'gc-main');
  await reject(()=>e.visitPublished(65536,()=>{throw Error('visitor error')}),/visitor error/);
  check((await store.scanKeys('pin:')).length===0);
  const proxy={read(k){check(!k.startsWith('obj:'),'GC loaded object');return store.read(k)},scanKeys:(...args)=>store.scanKeys(...args),atomic(keys,fn,opts){for(const k of keys)if(k.startsWith('obj:'))check(opts?.writeOnly?.includes(k),'GC loaded object in transaction');return store.atomic(keys,fn,opts)}};
  const r=await finish(proxy);check(r.done&&!(await inspectMaintenance(store)).active);
  check((await read(e)).join()===expected(11));
 });
 return rows;
}
