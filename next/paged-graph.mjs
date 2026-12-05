import {NextEngine,digest} from './engine.mjs';
import {claimBuild} from './claim.mjs';
import {sameBytes,GC_KEY,requireWritable} from './store.mjs';
import {outputIndices,pageKey} from './output-index.mjs';
const HASH=/^[a-f0-9]{64}$/,enc=new TextEncoder();
const check=(v,m)=>{if(!v)throw Error(m)},int=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
const abort=s=>{if(s?.aborted)throw new DOMException('cancelled','AbortError')};
const obj=d=>'obj:'+d,act=d=>'act:'+d,entry=(g,i)=>'entry:'+g+':'+i,header=g=>'header:'+g;
const state=s=>{s??={format:'next-v1',epoch:0,root:null,pending:null};check(s.format==='next-v1'&&int(s.epoch,0,Number.MAX_SAFE_INTEGER),'invalid state');return s};
const fence=(s,epoch,g,i)=>check(s.epoch===epoch&&s.pending?.generation===g&&s.pending.committed===i,'stale writer');
const field=s=>typeof s==='string'&&s.length>0&&s.length<=1024;
async function verified(b,d,n){check(b instanceof Uint8Array&&b.length===n&&await digest(b)===d,'object integrity failure: '+d);return b}
/** Indexed immutable topological graph provider. No resident plan or digest index.
 * Bounded ready-window scheduler, arbitrary earlier numeric dependencies, sorted unique outputs.
 * Provider/callbacks trusted, repeatable and caller-owned; storage is not included
 * in managed buffer reservation. Same CAS/action and publication as NextEngine.
 */
export class PagedGraphEngine extends NextEngine{
 async buildPaged(provider,{budgetBytes=32*1048576,concurrency=1,verifyWindow=8,signal,onProgress,onVerifiedOutput}={}){
  check(!this.busy,'engine busy');this.busy=true;
  try{return await this._paged(provider,{budgetBytes,concurrency,verifyWindow,signal,onProgress,onVerifiedOutput})}finally{this.busy=false}
 }
 async _paged(p,{budgetBytes,concurrency,verifyWindow,signal,onProgress,onVerifiedOutput}){
  check(onVerifiedOutput===undefined||typeof onVerifiedOutput==='function','invalid verified output visitor');
  const count=p?.count,outputCount=p?.outputCount,store=this.store,key=this.key;
  check(int(count,1,1000000)&&int(outputCount,1,count)&&typeof p.node==='function'&&typeof p.output==='function','invalid indexed graph provider');
  check(int(budgetBytes,1,Number.MAX_SAFE_INTEGER)&&int(concurrency,1,16)&&int(verifyWindow,1,64),'invalid scheduler limits');
  // Use the trusted adapter's optional canonical SHA-256 metadata fast path.
  // Payload verification remains WebCrypto, and identities are unchanged.
  let nativeMetadataHashes=0;
  async function hash(v){const bytes=enc.encode(JSON.stringify(v)),native=store.hashMetadata?.(bytes);
   if(native!==null&&native!==undefined){check(typeof native==='string'&&HASH.test(native),'invalid native metadata hash');nativeMetadataHashes++;return native}
   return digest(bytes);
  }
  const seed=await hash(['next-paged-graph-v1',count,outputCount]);
  let peak=0,computed=0,staged=0,reused=0,verifiedObjects=0,dependencyReads=0,batches=0,maxConcurrent=0,verificationBatches=0,verifiedPayloadReads=0,visitedOutputs=0,workerVerifiedObjects=0;
  async function node(i){
   abort(signal);const n=await p.node(i);
   check(n&&int(n.bytes,1,64*1048576),'invalid node '+i);
   if(n.kind==='source'){
    check(typeof n.sha256==='string'&&HASH.test(n.sha256)&&typeof n.load==='function','invalid source '+i);
    return {kind:'source',bytes:n.bytes,sha256:n.sha256,load:n.load,deps:[],scratch:0};
   }
   check(n.kind==='compute'&&field(n.operator)&&field(n.version)&&field(n.config)&&typeof n.compute==='function','invalid compute '+i);
   check(Array.isArray(n.deps)&&n.deps.length<=64&&new Set(n.deps).size===n.deps.length&&n.deps.every(d=>int(d,0,i-1)),'invalid topological dependencies '+i);
   check(int(n.scratchBytes??0,0,64*1048576),'invalid scratch');
   return {kind:'compute',bytes:n.bytes,operator:n.operator,version:n.version,config:n.config,compute:n.compute,deps:[...n.deps],scratch:n.scratchBytes??0};
  }
  const extend=(chain,i,n)=>hash(['paged-node-v1',chain,i,n.kind,n.bytes,n.kind==='source'?n.sha256:[n.operator,n.version,n.config,n.deps,n.scratch]]);
  const outputLink=(chain,i,v)=>hash(['paged-output-v1',chain,i,v]);
  function reserve(n,deps){const r=6*(n.bytes+deps.reduce((s,d)=>s+d.bytes,0))+n.scratch+32768;check(r<=budgetBytes,'managed reservation rejected');peak=Math.max(peak,r);return r}
  async function output(i){abort(signal);const v=await p.output(i);check(int(v,0,count-1),'invalid output index');return v}
  async function outputIdentity(chain){let previous=-1;for(let i=0;i<outputCount;i++){const v=await output(i);check(v>previous,'outputs must be strictly increasing');previous=v;chain=await outputLink(chain,i,v)}return chain}
  // Full preflight before claiming any durable frontier. Only one descriptor and
  // its bounded dependency sizes resident, with no accumulated IDs or digests.
  let identity=seed;
  for(let i=0;i<count;i++){
   const n=await node(i),deps=[];
   for(const d of n.deps)deps.push({bytes:(await node(d)).bytes});
   reserve(n,deps);identity=await extend(identity,i,n);
  }
  identity=await outputIdentity(identity);abort(signal);await p.assertStable?.();
  const {state:claimed,readOnly}=await claimBuild(store,key,identity,state);
  const g=claimed.pending?.generation??claimed.root?.generation,epoch=claimed.epoch,initial=claimed.pending?.committed??count;
  check(typeof g==='string'&&int(initial,0,count),'invalid paged frontier');
  async function dependencies(n){
   const rows=n.deps.length?await store.readMany(n.deps.map(i=>entry(g,i))):new Map();
   const deps=n.deps.map(i=>{const e=rows.get(entry(g,i));check(e?.id==='node-'+i&&int(e.bytes,1,64*1048576)&&HASH.test(e.digest),'invalid dependency entry');return e});
   dependencyReads+=deps.length;return deps;
  }
  const action=(n,deps)=>n.kind==='source'?null:hash(['next-action-v1',n.operator,n.version,n.config,n.bytes,deps.map(e=>[e.digest,e.bytes])]);
  // Full verification may group consecutive nodes regardless of their
  // dependencies: all entries already exist. Bound both metadata keys and
  // payload buffers, and drain every hash before accepting the next window.
  async function verifyRange(limit,chain=seed,visit,publishedHeader){
   const indices=visit?outputIndices(store,g,publishedHeader,hash):null;
   let nextOutput=indices?(await indices.next()).value??null:null;
   for(let offset=0;offset<limit;){
    abort(signal);const window=[],keys=new Set();let reserved=0;
    for(let i=offset;i<limit&&window.length<verifyWindow;i++){
     const n=await node(i),cost=6*n.bytes+32768;
     const required=[entry(g,i),...n.deps.map(d=>entry(g,d))];
     const extra=required.filter(k=>!keys.has(k)).length;
     if(reserved+cost>budgetBytes||keys.size+extra>512)break;
     window.push({i,n});reserved+=cost;for(const k of required)keys.add(k);
    }
    check(window.length>0,'verification reservation rejected');peak=Math.max(peak,reserved);
    const metadata=await store.readMany([...keys]);
    const candidates=[];
    for(const {i,n} of window){
     const deps=n.deps.map(d=>{const e=metadata.get(entry(g,d));check(e?.id==='node-'+d&&int(e.bytes,1,64*1048576)&&HASH.test(e.digest),'invalid dependency entry');return e});
     dependencyReads+=deps.length;reserve(n,deps);
     const e=metadata.get(entry(g,i));candidates.push({i,n,deps,e});
    }
    const checked=await Promise.allSettled(candidates.map(async({i,n,deps,e})=>{
     const a=await action(n,deps);
     check(e?.id==='node-'+i&&e.bytes===n.bytes&&HASH.test(e.digest)&&e.action===a&&(n.kind!=='source'||e.digest===n.sha256),'entry identity mismatch: '+i);
     return {e,a};
    }));
    const failure=checked.find(x=>x.status==='rejected');if(failure)throw failure.reason;
    const objects=new Map(),actions=new Map();
    for(const {value:{e,a}} of checked){
     check(!objects.has(e.digest)||objects.get(e.digest)===e.bytes,'conflicting object size');
     objects.set(e.digest,e.bytes);
     if(a){const old=actions.get(a);check(!old||(old.digest===e.digest&&old.bytes===e.bytes),'conflicting action identity');actions.set(a,e)}
    }
    const deliver=[],retain=new Set();
    if(visit){
     while(nextOutput!==null&&nextOutput<offset+window.length){
      abort(signal);check(nextOutput>=offset,'invalid fused output order');
      const e=metadata.get(entry(g,nextOutput));deliver.push(e);retain.add(e.digest);
      const previous=nextOutput;nextOutput=(await indices.next()).value??null;
      check(nextOutput===null||nextOutput>previous,'invalid fused output order');
     }
    }
    const worker=store.verifyInWorker===true&&typeof store.readVerifiedObjects==='function';
    const rows=await store.readMany(worker?[...actions.keys()].map(act):[...objects.keys()].map(obj).concat([...actions.keys()].map(act)));
    for(const [a,e] of actions){const v=rows.get(act(a));check(v?.digest===e.digest&&v.bytes===e.bytes,'action cache integrity failure')}
    let payloads=rows;
    if(worker){
     payloads=await store.readVerifiedObjects(objects,retain);workerVerifiedObjects+=objects.size;
     for(const d of retain){const v=payloads.get(obj(d));check(v instanceof Uint8Array&&v.length===objects.get(d),'invalid retained payload')}
    }else{
     const hashes=await Promise.allSettled([...objects].map(([d,n])=>verified(rows.get(obj(d)),d,n)));
     const corrupt=hashes.find(x=>x.status==='rejected');if(corrupt)throw corrupt.reason;
    }
    for(const {i,n} of window)chain=await extend(chain,i,n);
    for(const e of deliver){abort(signal);await visit(Object.freeze({...e}),payloads.get(obj(e.digest)).slice());visitedOutputs++}
    abort(signal);verifiedObjects+=window.length;verifiedPayloadReads+=objects.size;verificationBatches++;offset+=window.length;
   }
   return chain;
  }
  const stats=published=>({identity,generation:g,initial,total:count,staged,computed,reused,peakManagedBytes:peak,verifiedObjects,dependencyReads,digestIndexBytes:0,residentPlanNodes:0,maxDependencyEntries:64,maxConcurrent,batches,concurrency,verifyWindow,verificationBatches,verifiedPayloadReads,workerVerifiedObjects,nativeMetadataHashes,visitedOutputs,visitedUnchanged:!published&&!!onVerifiedOutput,readOnlyWarm:!published&&readOnly&&!onVerifiedOutput,published,mode:'paged-graph-v1'});
  if(!claimed.pending){
   // Retain the generation through callbacks, including concurrent GC.
   // No visitor means the original read-only path, without durable writes.
   const pin=onVerifiedOutput?'pin:'+crypto.randomUUID():null;
   if(pin)await store.atomic([key,GC_KEY,pin],t=>{
    requireWritable(t);const live=state(t.get(key));
    check(live.epoch===epoch&&live.root?.generation===g&&live.root.identity===identity&&!live.pending,'stale root');
    check(t.get(pin)===null,'pin collision');t.put(pin,{generation:g,identity});
   });
   try{
    const h=await store.read(header(g));check(h?.identity===identity&&h.count===count,'invalid published header');
    let i=0;for await(const v of outputIndices(store,g,h,hash))check(i<outputCount&&v===await output(i++),'published output mismatch');check(i===outputCount,'output count mismatch');
    check(await outputIdentity(await verifyRange(count,seed,onVerifiedOutput,h))===identity,'paged plan changed');
    if(onVerifiedOutput)check(visitedOutputs===outputCount,'fused output count mismatch');
    abort(signal);await p.assertStable?.();const live=await this.inspect();
    check(live.epoch===epoch&&live.root?.generation===g&&live.root.identity===identity&&!live.pending,'stale root');
    reused=count;return stats(false);
   }finally{if(pin)await store.atomic([pin],t=>t.remove(pin),{writeOnly:[pin]})}
  }
  let chain=await verifyRange(initial);
  // Only contiguous nodes whose dependencies precede the batch may execute
  // together. Their summed conservative reservations include all copies.
  async function evaluate({i,n,deps}){
   const a=await action(n,deps);
   let d,value=null,kind='reuse';
   if(n.kind==='source'){
    d=n.sha256;const old=await store.read(obj(d));
    if(old!==null)await verified(old,d,n.bytes);
    else{value=new Uint8Array(n.bytes);await n.load(value,signal);await verified(value,d,n.bytes);kind='source'}
   }else{
    const cached=await store.read(act(a));
    if(cached!==null){check(cached.bytes===n.bytes&&HASH.test(cached.digest),'invalid action cache');d=cached.digest;await verified(await store.read(obj(d)),d,n.bytes)}
    else{
     const inputs=[];for(const e of deps)inputs.push((await verified(await store.read(obj(e.digest)),e.digest,e.bytes)).slice());
     value=new Uint8Array(n.bytes);await n.compute(inputs,value,signal);check(value.length===n.bytes,'invalid output');d=await digest(value);kind='compute';
    }
   }
   abort(signal);return {i,n,value,kind,e:{id:'node-'+i,bytes:n.bytes,digest:d,action:a}};
  }
  for(let i=initial;i<count;){
   abort(signal);const batch=[];let reserved=0;
   for(let j=i;j<count&&batch.length<concurrency;j++){
    const n=await node(j);if(n.deps.some(d=>d>=i))break;
    const deps=await dependencies(n),cost=reserve(n,deps);
    if(reserved+cost>budgetBytes)break;
    batch.push({i:j,n,deps});reserved+=cost;
   }
   check(batch.length>0,'scheduler deadlock');peak=Math.max(peak,reserved);maxConcurrent=Math.max(maxConcurrent,batch.length);
   // Drain every started callback on failure/cancellation; never commit a partial batch.
   const settled=await Promise.allSettled(batch.map(evaluate)),failure=settled.find(x=>x.status==='rejected');
   if(failure)throw failure.reason;
   const work=settled.map(x=>x.value),keys=[key,GC_KEY];
   for(const {i,e} of work){keys.push(entry(g,i),obj(e.digest));if(e.action)keys.push(act(e.action))}
   abort(signal);
   await store.atomic(keys,t=>{
    requireWritable(t);const s=state(t.get(key));fence(s,epoch,g,i);
    const objects=new Map(),actions=new Map();
    for(const {i:j,n,e,value} of work){
     const ek=entry(g,j),ok=obj(e.digest),ak=e.action?act(e.action):null;
     const old=objects.has(ok)?objects.get(ok):t.get(ok);
     if(old===null){check(value!==null,'cached object disappeared');t.put(ok,value);objects.set(ok,value)}
     else{check(old instanceof Uint8Array&&old.length===n.bytes,'invalid existing object');if(value!==null)check(sameBytes(old,value),'object collision or corruption')}
     if(ak){const c=actions.has(ak)?actions.get(ak):t.get(ak);
      if(c===null){const v={digest:e.digest,bytes:n.bytes};t.put(ak,v);actions.set(ak,v)}
      else check(c.digest===e.digest&&c.bytes===n.bytes,'non-deterministic action result');
     }
     check(t.get(ek)===null,'frontier already exists');t.put(ek,e);
    }
    t.put(key,{...s,pending:{...s.pending,committed:i+work.length}});
   });
   for(const w of work){chain=await extend(chain,w.i,w.n);if(w.kind==='source')staged++;else if(w.kind==='compute')computed++;else reused++}
   i+=work.length;batches++;
   await onProgress?.({committed:i,total:count,staged,computed,reused,peakManagedBytes:peak,maxConcurrent,batches});
  }
  check(await outputIdentity(chain)===identity,'paged plan changed');
  check(await outputIdentity(await verifyRange(count))===identity,'paged plan changed');
  let next=null;const outputPages=Math.ceil(outputCount/128);
  for(let i=outputPages-1;i>=0;i--){
   abort(signal);const indices=[];for(let j=i*128;j<Math.min(outputCount,(i+1)*128);j++)indices.push(await output(j));
   const page={indices,next},k=pageKey(g,i),d=await hash(['output-page-v1',i,indices,next]);
   await store.atomic([key,GC_KEY,k],t=>{requireWritable(t);fence(state(t.get(key)),epoch,g,count);const old=t.get(k);check(old===null||JSON.stringify(old)===JSON.stringify(page),'output page mismatch');t.put(k,page)});next=d;
  }
  // Reconstruct the committed plan identity using actual persisted output pages.
  let pageChain=chain,outputAt=0,previous=-1;
  for await(const v of outputIndices(store,g,{count,outputCount,outputPages,outputHash:next},hash)){
   check(v>previous,'invalid persisted output order');previous=v;pageChain=await outputLink(pageChain,outputAt++,v);
  }
  check(outputAt===outputCount&&pageChain===identity,'persisted output identity mismatch');
  abort(signal);await p.assertStable?.();
  await store.atomic([key,GC_KEY,header(g)],t=>{
   requireWritable(t);const s=state(t.get(key));fence(s,epoch,g,count);check(t.get(header(g))===null,'generation already published');
   t.put(header(g),{identity,count,outputCount,outputPages,outputHash:next});t.put(key,{...s,root:{identity,generation:g},pending:null});
  });
  return stats(true);
 }
}
