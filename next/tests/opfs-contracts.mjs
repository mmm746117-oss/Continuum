import {OpfsStore,BrowserStore,NextEngine,PagedGraphEngine,StreamEngine,planChunks,digest,collectGarbage} from '../browser-sdk.mjs';
import {suite} from './contracts.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function rejects(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection '+re)}
const opts={chunkBytes:256*1024,budgetBytes:32*1048576,concurrency:4};
function fixture(count=128){
 return new Blob(Array.from({length:count},(_,i)=>{
  const b=new Uint8Array(opts.chunkBytes);let x=(i+1)*1234567;
  for(let j=0;j<b.length;j++){x^=x<<13;x^=x>>>17;x^=x<<5;b[j]=x&255}return b;
 }));
}
async function verify(engine,blob){
 let offset=0;
 await engine.visitPublished(opts.budgetBytes,async(_,b)=>{
  const src=new Uint8Array(await blob.slice(offset,offset+b.length).arrayBuffer());
  check(src.length===b.length&&b.every((v,i)=>v===(src[i]^165)),'independent output mismatch');offset+=b.length;
 });
 check(offset===blob.size,'incorrect output length');
}
export async function opfsSuite(){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 let store;const name='test-'+crypto.randomUUID(),blob=fixture(4);
 try{
  store=await OpfsStore.open(name);
  await run('Exclusive owner and full core contract suite',async()=>{
   await rejects(()=>OpfsStore.open(name),/already owned/);
   const contracts=await suite(store);check(contracts.length===10&&contracts.every(x=>x.pass),JSON.stringify(contracts));return {contracts};
  });
  await run('Flushed extents and strict publication survive close/reopen',async()=>{
   const e=new StreamEngine(store,'opfs-stream'),r=await e.buildStream(blob,opts);check(r.published);
   const before=await store.stats();check(before.payloadLogBytes>=2*blob.size,'payloads not in OPFS');
   await store.close();store=await OpfsStore.open(name);
   const reopened=new StreamEngine(store,'opfs-stream'),warm=await reopened.buildStream(blob,opts);
   check(!warm.published&&warm.computed===0&&warm.generation===r.generation);
   await verify(reopened,blob);return {before,after:await store.stats(),warm};
  });
  await run('Failed pointer commit leaves no visible value; append is unreachable',async()=>{
   const b=new Uint8Array(16384).fill(187),k='obj:'+await digest(b),before=await store.stats();
   const original=store.meta.atomic.bind(store.meta);store.meta.atomic=async()=>{throw Error('injected metadata commit failure')};
   try{await rejects(()=>store.atomic([k,'probe-opfs'],t=>{t.put(k,b);t.put('probe-opfs',true)}),/injected metadata/)}
   finally{store.meta.atomic=original}
   check(await store.read(k)===null&&await store.read('probe-opfs')===null,'partial commit');
   const orphan=await store.stats();check(orphan.payloadLogBytes===before.payloadLogBytes+b.length,'expected unreferenced extent');
   await store.atomic([k,'probe-opfs'],t=>{t.put(k,b);t.put('probe-opfs',true)});
   check((await store.read(k)).every(v=>v===187)&&await store.read('probe-opfs')===true);
   return {orphanBytes:orphan.payloadLogBytes-before.payloadLogBytes};
  });
  await run('Interrupted edit resumes; logical GC preserves live output',async()=>{
   const small=fixture(4),a=new Uint8Array(await small.arrayBuffer());a[13]^=1;const changed=new Blob([a]);
   const e=new StreamEngine(store,'opfs-stream'),old=(await e.inspect()).root,c=new AbortController();
   await rejects(()=>e.buildStream(changed,{...opts,concurrency:1,signal:c.signal,onProgress:p=>{if(p.committed>=2)c.abort()}}),/AbortError/);
   const pending=await e.inspect();check(pending.root.generation===old.generation&&pending.pending.committed===2);
   await verify(e,small);await store.close();store=await OpfsStore.open(name);
   const next=new StreamEngine(store,'opfs-stream'),r=await next.buildStream(changed,opts);check(r.initial===2&&r.computed===0&&r.published);
   const before=await store.stats(),gc=await collectGarbage(store,{pageSize:128}),after=await store.stats();
   check(gc.done&&after.payloadLogBytes===before.payloadLogBytes,'logical GC contract');await verify(next,changed);
   return {resume:r,logicalDeleted:gc.deleted,physicalBytes:after.payloadLogBytes};
  });
 }finally{await store?.close()}
 const compactName='compact-'+crypto.randomUUID();store=null;
 await run('Resumable dual-log physical compaction preserves roots and pending frontier',async()=>{
  try{
   store=await OpfsStore.open(compactName);
   const base=fixture(8),bytes=new Uint8Array(await base.arrayBuffer());
   for(let i=0;i<bytes.length;i++)bytes[i]^=37;
   const current=new Blob([bytes]);bytes[0]^=1;const edit=new Blob([bytes]);
   let e=new StreamEngine(store,'compact');await e.buildStream(base,opts);await e.buildStream(current,opts);
   const controller=new AbortController();
   await rejects(()=>e.buildStream(edit,{...opts,signal:controller.signal,onProgress:()=>controller.abort()}),/AbortError/);
   const saved=await e.inspect(),gc=await collectGarbage(store);check(gc.done&&gc.objectsDeleted>=16);
   const before=(await store.stats()).payloadLogBytes;
   // A pinned reader must not be stranded by a paused compaction.
   let ready,release;const started=new Promise(r=>ready=r),gate=new Promise(r=>release=r);
   const reader=e.visitPublished(opts.budgetBytes,async()=>{ready();await gate});
   try{await started;await rejects(()=>store.compact(),/active reader pin/)}finally{release();await reader}
   const part=await store.compact({maxObjects:2});check(!part.done&&part.moved===2);
   await rejects(()=>store.atomic(['probe'],t=>t.put('probe',1)),/compaction active/);
   // Inject a failure after destination flush but before pointer/cursor commit.
   const original=store.saveManifest.bind(store);
   store.saveManifest=async(s,keys,fn)=>{if(keys?.length)throw Error('injected relocation commit failure');return original(s,keys,fn)};
   try{await rejects(()=>store.compact({maxObjects:1}),/injected relocation/)}finally{store.saveManifest=original}
   await store.close();store=await OpfsStore.open(compactName);e=new StreamEngine(store,'compact');
   check(JSON.stringify(await e.inspect())===JSON.stringify(saved),'pending state changed');
   let result;do{result=await store.compact({maxObjects:3})}while(!result.done);
   const after=(await store.stats()).payloadLogBytes;
   check(after<before&&result.totalReclaimedBytes===before-after,'physical reclaim');
   await verify(e,current);
   const r=await e.buildStream(edit,opts);check(r.published&&r.initial===saved.pending.committed&&r.computed===0);
   await verify(e,edit);
   await collectGarbage(store);
   const second=await store.compact({maxObjects:128});check(second.done&&second.totalReclaimedBytes>0,'second compaction');
   await store.close();store=await OpfsStore.open(compactName);e=new StreamEngine(store,'compact');
   await verify(e,edit);const warm=await e.buildStream(edit,opts);check(!warm.published&&warm.computed===0);
   return {before,after,reclaimed:before-after,second,checkpoint:r.initial,warm};
  }finally{await store?.close()}
 });
 await run('Worker verification hashes all payloads, retains only requested outputs and rejects corruption',async()=>{
  const name='worker-verify-'+crypto.randomUUID();let s;
  try{
   s=await OpfsStore.open(name,{verifyInWorker:true});
   const b=Uint8Array.of(1,2,3,4),d=await digest(b);
   const plan={nodes:[{kind:'source',id:'a',bytes:4,sha256:d,load(out){out.set(b)}},{kind:'compute',id:'x',bytes:4,deps:['a'],operator:'worker-verify',version:'1',config:'{}',compute([v],out){out.set(v.map(x=>x^165))}},{kind:'compute',id:'y',bytes:4,deps:['a'],operator:'worker-verify',version:'1',config:'{}',compute([v],out){out.set(v.map(x=>x^165))}}],outputs:['x','y']};
   const provider={count:3,outputCount:2,output:i=>i+1,node:i=>i===0?plan.nodes[0]:{...plan.nodes[i],deps:[0]}};
   const budgetBytes=262144,expected=b.map(x=>x^165);
   const retainedDigest=await digest(expected);
   for(const [e,build] of [[new NextEngine(s,'resident'),(e,o)=>e.build(plan,o)],[new PagedGraphEngine(s,'indexed'),(e,o)=>e.buildPaged(provider,o)]]){
    const cold=await build(e,{budgetBytes});check(cold.published&&cold.workerVerifiedObjects===2,JSON.stringify(cold));
    let before=await s.stats();const warm=await build(e,{budgetBytes}),after=await s.stats();
    check(!warm.published&&warm.workerVerifiedObjects===2&&after.workerVerifiedObjects-before.workerVerifiedObjects===2);
    check(after.workerReturnedBytes===before.workerReturnedBytes,'non-output bytes transferred');
    before=after;let visited=0;
    const fused=await build(e,{budgetBytes,onVerifiedOutput(_,v){check(v.every((x,i)=>x===expected[i]));v.fill(0);visited++}});
    const end=await s.stats();check(fused.visitedUnchanged&&visited===2&&fused.workerVerifiedObjects===2);
    check(end.workerReturnedBytes-before.workerReturnedBytes===4,'duplicate output not retained once');
    const key='obj:'+d,corrupt=b.slice();corrupt[0]^=1;
    await s.atomic([key],t=>t.put(key,corrupt));
    try{await rejects(()=>build(e,{budgetBytes,onVerifiedOutput(){throw Error('unexpected visitor')}}),/object integrity failure/)}
    finally{await s.atomic([key],t=>t.put(key,b))}
    check((await s.scanKeys('pin:',null,128)).length===0,'reader pin leaked');
    check(!(await build(e,{budgetBytes})).published);
   }
   await s.close();s=await OpfsStore.open(name);
   const portable=await new PagedGraphEngine(s,'indexed').buildPaged(provider,{budgetBytes});
   check(!portable.published&&portable.workerVerifiedObjects===0);
   return {portable,retainedDigest};
  }finally{await s?.close()}
 });
 return rows;
}
export async function opfsBenchmark(){
 const blob=fixture(),rows=[],median=x=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)];
 const plan=await planChunks(blob,opts),stores={};
 try{
  for(const [id,cls] of [['idb',BrowserStore],['opfs',OpfsStore]])stores[id]=await cls.open('bench-'+crypto.randomUUID());
  const engines=Object.fromEntries(Object.entries(stores).map(([id,store])=>[id,new NextEngine(store,'bench')]));
  for(const id of ['idb','opfs']){
   const start=performance.now(),r=await engines[id].build(plan,opts);check(r.published&&r.computed===128);
   rows.push({arm:id,phase:'cold',ms:performance.now()-start});await verify(engines[id],blob);
  }
  const sample=async(id,trial,record)=>{
   const e=engines[id],start=performance.now(),r=await e.build(plan,opts),buildMs=performance.now()-start;
   check(!r.published&&r.computed===0&&r.reused===256&&r.verifiedObjects===256&&r.peakManagedBytes<=opts.budgetBytes,'warm metrics');
   let bytes=0;const t=performance.now(),receipt=await e.visitPublished(opts.budgetBytes,(_,b)=>{bytes+=b.length}),exportMs=performance.now()-t;
   check(bytes===blob.size&&receipt.verifiedObjects===128,'export metrics');
   if(record)rows.push({arm:id,phase:'warm',trial,buildMs,exportMs,verifiedObjects:r.verifiedObjects,peakManagedBytes:r.peakManagedBytes});
  };
  await sample('idb',-1,false);await sample('opfs',-1,false);
  for(let trial=0;trial<5;trial++)for(const id of trial%2?['opfs','idb']:['idb','opfs'])await sample(id,trial,true);
  for(const e of Object.values(engines))await verify(e,blob);
  const summary={};
  for(const id of ['idb','opfs']){
   const r=rows.filter(x=>x.arm===id&&x.phase==='warm');
   summary[id]={coldMs:rows.find(x=>x.arm===id&&x.phase==='cold').ms,warmMedianMs:median(r.map(x=>x.buildMs)),exportMedianMs:median(r.map(x=>x.exportMs))};
  }
  // Same OPFS store and graph, alternate the trusted verification location.
  // Both arms use the same fused visitor and independent output oracle.
  const workerPairs=[];
  for(let trial=0;trial<5;trial++)for(const worker of trial%2?[true,false]:[false,true]){
   const s=stores.opfs,e=engines.opfs;s.verifyInWorker=worker;
   const before=await s.stats();let offset=0;
   const start=performance.now(),r=await e.build(plan,{...opts,onVerifiedOutput(_,b){
    offset+=b.length;
   }}),ms=performance.now()-start,after=await s.stats();
   check(!r.published&&r.visitedUnchanged&&r.verifiedObjects===256&&offset===blob.size&&r.peakManagedBytes<=opts.budgetBytes);
   check(r.workerVerifiedObjects===(worker?256:0));
   check(after.workerReturnedBytes-before.workerReturnedBytes===(worker?blob.size:0));
   await verify(e,blob);
   workerPairs.push({trial,worker,ms,workerVerifiedObjects:r.workerVerifiedObjects,workerReturnedBytes:after.workerReturnedBytes-before.workerReturnedBytes});
  }
  stores.opfs.verifyInWorker=false;
  const workerComparison={rows:workerPairs,mainMedianMs:median(workerPairs.filter(x=>!x.worker).map(x=>x.ms)),workerMedianMs:median(workerPairs.filter(x=>x.worker).map(x=>x.ms)),scope:'Same 32 MiB source / 64 MiB logical graph, same OPFS store, five rotated fused warm pairs, full SHA256 and independent byte oracle outside timed phase'};
  return {pass:true,bytes:blob.size,rows,summary,workerComparison,opfs:await stores.opfs.stats(),scope:'Same browser, same pre-scanned 32MiB graph and independent output oracle, strict full verification, five rotated warm pairs; cold single sample, external writes excluded; distinct storage semantics'};
 }finally{for(const s of Object.values(stores))await s.close()}
}
