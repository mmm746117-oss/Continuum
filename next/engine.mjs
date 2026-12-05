import {sameBytes,GC_KEY,requireWritable} from './store.mjs';
import {makeIndex,outputIndices,pageKey} from './output-index.mjs';
import {DigestIndex} from './digest-index.mjs';
import {claimBuild} from './claim.mjs';
const MAX_NODES=100000, MAX_BYTES=64*1048576,ID=/^[A-Za-z0-9._-]{1,80}$/,HASH=/^[a-f0-9]{64}$/;
const enc=new TextEncoder();
const HEX=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,'0'));
export async function digest(bytes){const d=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));let hex='';for(let i=0;i<d.length;i++)hex+=HEX[d[i]];return hex}
const hash=v=>digest(enc.encode(JSON.stringify(v)));
const abort=s=>{if(s?.aborted)throw new DOMException('cancelled','AbortError')};
const check=(v,m)=>{if(!v)throw Error(m)};
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const ident=s=>typeof s==='string'&&ID.test(s);
const field=s=>typeof s==='string'&&s.length>0&&s.length<=1024;
const objectKey=d=>'obj:'+d, actionKey=d=>'act:'+d, entryKey=(g,i)=>'entry:'+g+':'+i, headerKey=g=>'header:'+g;
const blank=()=>({format:'next-v1',epoch:0,root:null,pending:null});
function state(s){s??=blank();check(s.format==='next-v1'&&Number.isSafeInteger(s.epoch)&&s.epoch>=0,'invalid state');return s}
function fenced(s,epoch,g,committed){check(s.epoch===epoch&&s.pending?.generation===g&&s.pending?.committed===committed,'stale writer')}
async function prepare(plan,hash){
 check(Array.isArray(plan?.nodes)&&integer(plan.nodes.length,1,MAX_NODES),'invalid nodes');
 check(Array.isArray(plan.outputs)&&integer(plan.outputs.length,1,MAX_NODES)&&new Set(plan.outputs).size===plan.outputs.length,'invalid outputs');
 const seen=new Map(),nodes=[];
 for(const n of plan.nodes){
  check(ident(n?.id)&&!seen.has(n.id)&&integer(n.bytes,1,MAX_BYTES),'invalid node');
  let x;
  if(n.kind==='source'){
   check(HASH.test(n.sha256)&&typeof n.load==='function','invalid source');
   x={kind:n.kind,id:n.id,bytes:n.bytes,sha256:n.sha256,load:n.load,deps:[],scratch:0};
  }else{
   check(n.kind==='compute'&&field(n.operator)&&field(n.version)&&field(n.config)&&typeof n.compute==='function','invalid compute');
   check(Array.isArray(n.deps)&&n.deps.length<=64&&new Set(n.deps).size===n.deps.length&&n.deps.every(d=>seen.has(d)),'invalid/topologically unordered dependencies');
   check(integer(n.scratchBytes??0,0,MAX_BYTES),'invalid scratch');
   x={kind:n.kind,id:n.id,bytes:n.bytes,operator:n.operator,version:n.version,config:n.config,compute:n.compute,deps:n.deps.map(d=>seen.get(d)),scratch:n.scratchBytes??0};
  }
  seen.set(n.id,nodes.length);nodes.push(x);
 }
 check(plan.outputs.every(id=>seen.has(id)),'missing output');
 const outputs=plan.outputs.map(id=>seen.get(id));
 const identity=await hash(['next-plan-v1',nodes.map(n=>n.kind==='source'?[n.id,n.kind,n.bytes,n.sha256]:[n.id,n.kind,n.bytes,n.operator,n.version,n.config,n.deps,n.scratch]),outputs]);
 return {nodes,outputs,identity};
}
async function action(n,entries,nodes,hash){
 return n.kind==='source'?null:hash(['next-action-v1',n.operator,n.version,n.config,n.bytes,n.deps.map(i=>[entries.get(i),nodes[i].bytes])]);
}
function reserve(n,nodes){return 6*(n.bytes+n.deps.reduce((s,i)=>s+nodes[i].bytes,0))+n.scratch+8192}
function checkedEntry(e,n,a){
 check(e&&e.id===n.id&&e.bytes===n.bytes&&HASH.test(e.digest)&&e.action===a&&(n.kind!=='source'||e.digest===n.sha256),'entry identity mismatch: '+n.id);return e;
}
async function object(store,d,bytes){
 const v=await store.read(objectKey(d));
 check(v instanceof Uint8Array&&v.length===bytes&&await digest(v)===d,'object integrity failure: '+d);
 return v;
}
export class NextEngine{
 constructor(store,project){check(ident(project),'invalid project');this.store=store;this.key='project:'+project;this.busy=false}
 async inspect(){return state(await this.store.read(this.key))}
 async discardPending(identity){
  check(!this.busy,'engine busy');
  return this.store.atomic([this.key,GC_KEY],t=>{requireWritable(t);const s=state(t.get(this.key));if(s.pending?.identity!==identity)return false;check(s.epoch<Number.MAX_SAFE_INTEGER,'epoch exhausted');t.put(this.key,{...s,epoch:s.epoch+1,pending:null});return true});
 }
 async build(plan,{budgetBytes=32*1048576,concurrency=4,signal,onProgress,onVerifiedOutput,overlapVerification=false}={}){
  check(!this.busy,'engine busy');this.busy=true;
  try{return await this._build(plan,{budgetBytes,concurrency,signal,onProgress,onVerifiedOutput,overlapVerification})}finally{this.busy=false}
 }
 async _build(plan,{budgetBytes,concurrency,signal,onProgress,onVerifiedOutput,overlapVerification}){
  check(typeof overlapVerification==='boolean','invalid overlapVerification option');
  check(onVerifiedOutput===undefined||typeof onVerifiedOutput==='function','invalid verified output visitor');
  check(integer(budgetBytes,1,Number.MAX_SAFE_INTEGER)&&integer(concurrency,1,16),'invalid scheduler limits');
  const store=this.store,key=this.key;
  // Match indexed/stream engines: opt-in trusted native SHA-256 for canonical
  // metadata only. Payloads always use WebCrypto; no identity format change.
  let nativeMetadataHashes=0;
  const hash=async v=>{const bytes=enc.encode(JSON.stringify(v)),native=store.hashMetadata?.(bytes);
   if(native!==null&&native!==undefined){check(typeof native==='string'&&HASH.test(native),'invalid native metadata hash');nativeMetadataHashes++;return native}
   return digest(bytes);
  };
  const p=await prepare(plan,hash),nodes=p.nodes;
  if(onVerifiedOutput)check(p.outputs.every((v,i)=>i===0||v>p.outputs[i-1]),'fused graph outputs must be in topological order');
  // Preflight every reservation before creating a durable frontier.
  for(const n of nodes)check(reserve(n,nodes)<=budgetBytes,'managed reservation rejected: '+n.id);
  abort(signal);
  const {state:claimed,readOnly:readOnlyWarm}=await claimBuild(store,key,p.identity,state);
  const entries=new DigestIndex(nodes.length),epoch=claimed.epoch,g=claimed.pending?.generation??claimed.root?.generation;
  const initial=claimed.pending?.committed??nodes.length;let staged=0,computed=0,reused=0,peak=0,maxConcurrent=0,batches=0,verificationBatches=0,verifiedObjects=0,lookupBatches=0,workerVerifiedObjects=0,overlappedVerificationBatches=0;
  check(typeof g==='string'&&integer(initial,0,nodes.length),'invalid frontier');
  // Read metadata in bounded windows, validate each entry in topological order,
  // then hash every distinct payload in a budgeted window. No trusted-cache shortcut.
  let visitedOutputs=0;
  async function verifyRange(count,compare=false,visit){
   for(let offset=0;offset<count;){
    abort(signal);let end=offset,bytes=0;
    while(end<count&&end-offset<128){
     const r=6*nodes[end].bytes+8192;
     if(bytes+r>budgetBytes)break;bytes+=r;end++;
    }
    check(end>offset,'verification reservation rejected');peak=Math.max(peak,bytes);
    const keys=Array.from({length:end-offset},(_,j)=>entryKey(g,offset+j));
    const metadata=await store.readMany(keys),objects=new Map(),checksToRun=[];
    // First validate entry shape and fill the bounded digest window in
    // topological order, then compute all dependent action hashes concurrently.
    // Plan dependencies are constrained to earlier indices; payloads must
    // still be hashed and every action identity checked before acceptance.
    for(let i=offset;i<end;i++){
     const n=nodes[i],e=metadata.get(keys[i-offset]);
     check(e&&e.id===n.id&&e.bytes===n.bytes&&HASH.test(e.digest)&&(n.kind==='source'?e.action===null&&e.digest===n.sha256:HASH.test(e.action)),'entry identity mismatch: '+n.id);
     if(compare)check(e.digest===entries.get(i),'frontier changed');
     if(objects.has(e.digest))check(objects.get(e.digest)===e.bytes,'inconsistent object size');
     objects.set(e.digest,e.bytes);if(!compare)entries.append(e.digest);
     if(n.kind==='compute')checksToRun.push([n,e]);
    }
    const verifyIdentities=async()=>{
     const identities=await Promise.allSettled(checksToRun.map(async ([n,e])=>checkedEntry(e,n,await action(n,entries,nodes,hash))));
     const wrong=identities.find(r=>r.status==='rejected');if(wrong)throw wrong.reason;
    };
    const actionKeys=[...new Set(checksToRun.map(([,e])=>actionKey(e.action)))];
    const checkActions=records=>{
     for(const [n,e] of checksToRun){const a=records.get(actionKey(e.action));
      check(a?.bytes===n.bytes&&a.digest===e.digest,'action cache integrity failure: '+n.id);
     }
    };
    const verifyPayloads=async()=>{
     let payloads;
     if(store.verifyInWorker===true&&typeof store.readVerifiedObjects==='function'){
      const retain=new Set();
      if(visit)for(let j=visitedOutputs;j<p.outputs.length&&p.outputs[j]<end;j++){
       check(p.outputs[j]>=offset,'invalid fused output order');retain.add(metadata.get(keys[p.outputs[j]-offset]).digest);
      }
      checkActions(await store.readMany(actionKeys));
      payloads=await store.readVerifiedObjects(objects,retain);workerVerifiedObjects+=objects.size;
      for(const d of retain){const v=payloads.get(objectKey(d));check(v instanceof Uint8Array&&v.length===objects.get(d),'invalid retained payload')}
     }else{
      // Coalesce action records with object reads: at most 256 keys per window.
      payloads=await store.readMany([...objects.keys()].map(objectKey).concat(actionKeys));
      checkActions(payloads);
      const checks=await Promise.allSettled([...objects].map(async ([d,size])=>{
       const v=payloads.get(objectKey(d));check(v instanceof Uint8Array&&v.length===size&&await digest(v)===d,'object integrity failure: '+d);
      }));
      const failed=checks.find(r=>r.status==='rejected');if(failed)throw failed.reason;
     }
     return payloads;
    };
    let payloads;
    if(overlapVerification&&checksToRun.length){
     // The same bounded window is retained. Independent action hashes and
     // payload reads/hashes can overlap; neither failure abandons in-flight work.
     const results=await Promise.allSettled([verifyIdentities(),verifyPayloads()]);
     const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
     payloads=results[1].value;overlappedVerificationBatches++;
    }else{await verifyIdentities();payloads=await verifyPayloads()}
    verificationBatches++;verifiedObjects+=objects.size;
    if(visit){
     while(visitedOutputs<p.outputs.length&&p.outputs[visitedOutputs]<end){
      abort(signal);const i=p.outputs[visitedOutputs++];check(i>=offset,'invalid fused output order');
      const e=metadata.get(keys[i-offset]);
      // Separate copy for each callback, including duplicate content and transfer.
      await visit(Object.freeze({...e}),payloads.get(objectKey(e.digest)).slice());
     }
    }
    offset=end;
   }
  }
  if(!claimed.pending){
   // A fused visitor stages bytes until the full verification and root fence
   // succeed. Normal warm builds retain their zero-write path.
   const pin=onVerifiedOutput?'pin:'+crypto.randomUUID():null;
   if(pin)await store.atomic([key,GC_KEY,pin],t=>{
    requireWritable(t);const live=state(t.get(key));
    check(live.epoch===epoch&&live.root?.generation===g&&live.root.identity===p.identity&&!live.pending,'stale root');
    check(t.get(pin)===null,'pin collision');t.put(pin,{generation:g,identity:p.identity});
   });
   try{
    const header=await store.read(headerKey(g));check(header?.identity===p.identity&&header.count===nodes.length,'invalid published header');
    let outputCount=0;for await(const i of outputIndices(store,g,header,hash)){abort(signal);check(i===p.outputs[outputCount++],'published output mismatch')}check(outputCount===p.outputs.length,'published output count');
    await verifyRange(initial,false,onVerifiedOutput);
    if(onVerifiedOutput)check(visitedOutputs===p.outputs.length,'fused output count mismatch');
    abort(signal);const live=await this.inspect();check(live.epoch===epoch&&live.root?.generation===g&&live.root.identity===p.identity&&!live.pending,'stale root');
    return {identity:p.identity,generation:g,initial,total:nodes.length,staged,computed,reused:nodes.length,peakManagedBytes:peak,maxConcurrent,batches,verificationBatches,verifiedObjects,workerVerifiedObjects,overlappedVerificationBatches,lookupBatches,nativeMetadataHashes,digestIndexBytes:entries.byteLength,readOnlyWarm:readOnlyWarm&&!pin,visitedUnchanged:!!pin,visitedOutputs,published:false};
   }finally{if(pin)await store.atomic([pin],t=>t.remove(pin),{writeOnly:[pin]})}
  }
  await verifyRange(initial);
  async function lookup(keys){
   const list=[...new Set(keys)],values=new Map();
   for(let offset=0;offset<list.length;offset+=512){
    const rows=await store.readMany(list.slice(offset,offset+512));lookupBatches++;
    for(const [k,v] of rows)values.set(k,v);
   }
   return values;
  }
  // Resolve actions first; only fetch payloads required by cache hits or misses.
  // The ready batch's existing reservation covers all retained payloads and copies.
  // Every distinct stored object is still independently hashed before use.
  async function evaluateBatch(batch){
   const tasks=await Promise.all(batch.map(async i=>({i,n:nodes[i],a:await action(nodes[i],entries,nodes,hash)})));
   const cache=await lookup(tasks.filter(t=>t.a!==null).map(t=>actionKey(t.a)));
   const required=new Map();
   function need(d,bytes,optional){
    const old=required.get(d);check(!old||old.bytes===bytes,'inconsistent object size');
    required.set(d,{bytes,optional:optional&&(!old||old.optional)});
   }
   for(const t of tasks){
    const {n,a}=t;
    if(n.kind==='source'){need(n.sha256,n.bytes,true);continue}
    const c=cache.get(actionKey(a));t.cached=c;
    if(c!==null){check(c?.bytes===n.bytes&&HASH.test(c.digest),'invalid action cache');need(c.digest,n.bytes,false)}
    else for(const dep of n.deps)need(entries.get(dep),nodes[dep].bytes,false);
   }
   const payloads=await lookup([...required.keys()].map(objectKey));
   const checks=await Promise.allSettled([...required].map(async ([d,need])=>{
    const v=payloads.get(objectKey(d));
    if(v===null&&need.optional)return;
    check(v instanceof Uint8Array&&v.length===need.bytes&&await digest(v)===d,'object integrity failure: '+d);
   }));
   const invalid=checks.find(r=>r.status==='rejected');if(invalid)throw invalid.reason;
   abort(signal);
   async function evaluate({n,a,cached}){
    abort(signal);
    if(n.kind==='source'){
     const old=payloads.get(objectKey(n.sha256));
     if(old!==null)return {entry:{id:n.id,bytes:n.bytes,digest:n.sha256,action:null},value:null,kind:'reuse'};
     const out=new Uint8Array(n.bytes);await n.load(out,signal);abort(signal);check(out.length===n.bytes&&await digest(out)===n.sha256,'source digest mismatch');
     return {entry:{id:n.id,bytes:n.bytes,digest:n.sha256,action:null},value:out,kind:'source'};
    }
    if(cached!==null)return {entry:{id:n.id,bytes:n.bytes,digest:cached.digest,action:a},value:null,kind:'reuse'};
    // Independent copies preserve the previous callback isolation contract.
    const inputs=n.deps.map(dep=>payloads.get(objectKey(entries.get(dep))).slice());
    const out=new Uint8Array(n.bytes);await n.compute(inputs,out,signal);abort(signal);check(out.length===n.bytes,'invalid output length');
    return {entry:{id:n.id,bytes:n.bytes,digest:await digest(out),action:a},value:out,kind:'compute'};
   }
   return Promise.allSettled(tasks.map(evaluate));
  }
  for(let i=initial;i<nodes.length;){
   abort(signal);
   // A contiguous topological ready window. No dependency within a batch.
   const batch=[];let reserved=0;
   for(let j=i;j<nodes.length&&batch.length<concurrency;j++){
    const n=nodes[j],r=reserve(n,nodes);
    if(n.deps.some(d=>d>=i)||reserved+r>budgetBytes)break;
    batch.push(j);reserved+=r;
   }
   check(batch.length>0,'scheduler deadlock');peak=Math.max(peak,reserved);maxConcurrent=Math.max(maxConcurrent,batch.length);
   // Wait for every callback to settle even if one fails; no background work leaks.
   const results=await evaluateBatch(batch);
   const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;
   const work=results.map(r=>r.value);abort(signal);
   const keys=[key,GC_KEY];
   for(let j=0;j<work.length;j++){const e=work[j].entry;keys.push(entryKey(g,i+j),objectKey(e.digest));if(e.action)keys.push(actionKey(e.action))}
   await store.atomic(keys,t=>{
    requireWritable(t);const s=state(t.get(key));fenced(s,epoch,g,i);
    // Within-transaction overlays allow duplicate objects/actions in one batch.
    const objects=new Map(),actions=new Map();
    for(let j=0;j<work.length;j++){
     const {entry:e,value}=work[j],ok=objectKey(e.digest),prior=objects.has(ok)?objects.get(ok):t.get(ok);
     if(prior!==null){check(prior instanceof Uint8Array&&prior.length===e.bytes,'invalid existing object');if(value!==null)check(sameBytes(prior,value),'object collision or corruption')}
     else {check(value instanceof Uint8Array,'cached object disappeared');t.put(ok,value);objects.set(ok,value)}
     if(e.action){const ak=actionKey(e.action),old=actions.has(ak)?actions.get(ak):t.get(ak);
      if(old!==null)check(old.digest===e.digest&&old.bytes===e.bytes,'non-deterministic action result');
      else {const v={digest:e.digest,bytes:e.bytes};t.put(ak,v);actions.set(ak,v)}
     }
     const ek=entryKey(g,i+j);check(t.get(ek)===null,'frontier already exists');t.put(ek,e);
    }
    t.put(key,{...s,pending:{...s.pending,committed:i+work.length}});
   });
   for(const w of work){entries.append(w.entry.digest);if(w.kind==='source')staged++;else if(w.kind==='compute')computed++;else reused++}
   i+=work.length;batches++;
   await onProgress?.({committed:i,total:nodes.length,staged,computed,reused,peakManagedBytes:peak,maxConcurrent,batches});
  }
  // Strict publication: independently re-read every committed entry and verify its payload.
  // No silent fast-trust path. Full verification remains linear in bytes.
  await verifyRange(nodes.length,true);
  // Write output pages before the root flip. A crash leaves unreachable pages or
  // a resumable pending generation; the same plan deterministically rewrites them.
  const index=await makeIndex(p.outputs,hash);
  for(let offset=0;offset<index.pages.length;offset+=16){
   abort(signal);const batch=index.pages.slice(offset,offset+16),keys=batch.map(x=>pageKey(g,x.i));
   await store.atomic([key,GC_KEY,...keys],t=>{
    requireWritable(t);fenced(state(t.get(key)),epoch,g,nodes.length);
    for(let j=0;j<batch.length;j++){const old=t.get(keys[j]);check(old===null||JSON.stringify(old)===JSON.stringify(batch[j].page),'output page mismatch');t.put(keys[j],batch[j].page)}
   });
  }
  abort(signal);
  await store.atomic([key,headerKey(g),GC_KEY],t=>{
   requireWritable(t);const s=state(t.get(key));fenced(s,epoch,g,nodes.length);check(t.get(headerKey(g))===null,'generation already published');
   t.put(headerKey(g),{identity:p.identity,count:nodes.length,...index.header});
   t.put(key,{...s,root:{identity:p.identity,generation:g},pending:null});
  });
  return {identity:p.identity,generation:g,initial,total:nodes.length,staged,computed,reused,peakManagedBytes:peak,maxConcurrent,batches,verificationBatches,verifiedObjects,workerVerifiedObjects,overlappedVerificationBatches,lookupBatches,nativeMetadataHashes,digestIndexBytes:entries.byteLength,published:true};
 }
 async visitPublished(budgetBytes,visit,signal,{batchSize=32,expectedGeneration,expectedIdentity}={}){
  check(integer(budgetBytes,1,Number.MAX_SAFE_INTEGER)&&integer(batchSize,1,128),'invalid export limits');
  check(expectedGeneration===undefined||typeof expectedGeneration==='string'&&expectedGeneration.length>0,'invalid expected generation');
  check(expectedIdentity===undefined||typeof expectedIdentity==='string'&&HASH.test(expectedIdentity),'invalid expected identity');
  abort(signal);
  const token='pin:'+crypto.randomUUID(),store=this.store;
  const root=await store.atomic([this.key,GC_KEY,token],t=>{
   requireWritable(t);const s=state(t.get(this.key));check(s.root,'no publication');
   check(expectedGeneration===undefined||s.root.generation===expectedGeneration,'published generation changed; retry explicit export');
   check(expectedIdentity===undefined||s.root.identity===expectedIdentity,'published identity changed; retry explicit export');
   check(t.get(token)===null,'pin collision');t.put(token,{generation:s.root.generation,identity:s.root.identity});return s.root;
  });
  try{
   const g=root.generation,h=await store.read(headerKey(g));
   check(h?.identity===root.identity,'invalid root header');
   let peakManagedBytes=0,readBatches=0,verifiedObjects=0;
   async function flush(rows,reserved){
    if(!rows.length)return;
    abort(signal);peakManagedBytes=Math.max(peakManagedBytes,reserved);
    const counts=new Map();
    for(const e of rows){const v=counts.get(e.digest);check(!v||v.bytes===e.bytes,'inconsistent output size');counts.set(e.digest,{bytes:e.bytes,count:(v?.count??0)+1})}
    const payloads=await store.readMany([...counts.keys()].map(objectKey));readBatches++;
    const checks=await Promise.allSettled([...counts].map(async ([d,v])=>{
     const b=payloads.get(objectKey(d));check(b instanceof Uint8Array&&b.length===v.bytes&&await digest(b)===d,'object integrity failure: '+d);
    }));
    const failure=checks.find(x=>x.status==='rejected');if(failure)throw failure.reason;
    verifiedObjects+=counts.size;
    for(const e of rows){
     abort(signal);const b=payloads.get(objectKey(e.digest)),c=counts.get(e.digest);
     // Duplicate output contents must not alias across visitor calls, even if a
     // caller mutates or transfers the previously delivered buffer.
     const value=c.count>1?b.slice():b;c.count--;
     await visit(Object.freeze({...e}),value);
    }
   }
   async function readWindow(indices){
    const keys=indices.map(i=>entryKey(g,i)),metadata=await store.readMany(keys);readBatches++;
    let rows=[],reserved=0;
    for(const k of keys){
     const e=metadata.get(k);
     check(e&&ident(e.id)&&HASH.test(e.digest)&&integer(e.bytes,1,MAX_BYTES)&&6*e.bytes+8192<=budgetBytes,'invalid output/reservation');
     const cost=6*e.bytes+8192;
     if(rows.length&&reserved+cost>budgetBytes){await flush(rows,reserved);rows=[];reserved=0}
     rows.push(e);reserved+=cost;
    }
    await flush(rows,reserved);
   }
   let indices=[];
   for await(const i of outputIndices(store,g,h,hash)){
    abort(signal);check(integer(i,0,h.count-1),'invalid output index');
    indices.push(i);
    if(indices.length===batchSize){await readWindow(indices);indices=[]}
   }
   if(indices.length)await readWindow(indices);
   abort(signal);
   return {identity:h.identity,generation:g,peakManagedBytes,readBatches,verifiedObjects};
  }finally{await store.atomic([token],t=>t.remove(token),{writeOnly:[token]})}
 }
}
