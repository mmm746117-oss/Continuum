import {NextEngine,digest} from './engine.mjs';
import {claimBuild} from './claim.mjs';
import {sameBytes,GC_KEY,requireWritable} from './store.mjs';
import {outputIndices,pageKey} from './output-index.mjs';
const HASH=/^[a-f0-9]{64}$/,enc=new TextEncoder(),hash=v=>digest(enc.encode(JSON.stringify(v)));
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
 async buildPaged(provider,{budgetBytes=32*1048576,concurrency=1,signal,onProgress}={}){
  check(!this.busy,'engine busy');this.busy=true;
  try{return await this._paged(provider,{budgetBytes,concurrency,signal,onProgress})}finally{this.busy=false}
 }
 async _paged(p,{budgetBytes,concurrency,signal,onProgress}){
  const count=p?.count,outputCount=p?.outputCount,store=this.store,key=this.key;
  check(int(count,1,1000000)&&int(outputCount,1,count)&&typeof p.node==='function'&&typeof p.output==='function','invalid indexed graph provider');
  check(int(budgetBytes,1,Number.MAX_SAFE_INTEGER)&&int(concurrency,1,16),'invalid scheduler limits');
  const seed=await hash(['next-paged-graph-v1',count,outputCount]);
  let peak=0,computed=0,staged=0,reused=0,verifiedObjects=0,dependencyReads=0,batches=0,maxConcurrent=0;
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
  async function verifyRange(limit,chain=seed){
   for(let i=0;i<limit;i++){
    const n=await node(i),deps=await dependencies(n);reserve(n,deps);const a=await action(n,deps),e=await store.read(entry(g,i));
    check(e?.id==='node-'+i&&e.bytes===n.bytes&&HASH.test(e.digest)&&e.action===a&&(n.kind!=='source'||e.digest===n.sha256),'entry identity mismatch: '+i);
    const rows=await store.readMany([obj(e.digest),...(a?[act(a)]:[])]);
    await verified(rows.get(obj(e.digest)),e.digest,e.bytes);
    if(a){const c=rows.get(act(a));check(c?.digest===e.digest&&c.bytes===e.bytes,'action cache integrity failure')}
    verifiedObjects++;chain=await extend(chain,i,n);
   }
   return chain;
  }
  const stats=published=>({identity,generation:g,initial,total:count,staged,computed,reused,peakManagedBytes:peak,verifiedObjects,dependencyReads,digestIndexBytes:0,residentPlanNodes:0,maxDependencyEntries:64,maxConcurrent,batches,concurrency,readOnlyWarm:!published&&readOnly,published,mode:'paged-graph-v1'});
  if(!claimed.pending){
   const h=await store.read(header(g));check(h?.identity===identity&&h.count===count,'invalid published header');
   let i=0;for await(const v of outputIndices(store,g,h,hash))check(i<outputCount&&v===await output(i++),'published output mismatch');check(i===outputCount,'output count mismatch');
   check(await outputIdentity(await verifyRange(count))===identity,'paged plan changed');
   abort(signal);await p.assertStable?.();const live=await this.inspect();
   check(live.epoch===epoch&&live.root?.generation===g&&live.root.identity===identity&&!live.pending,'stale root');
   reused=count;return stats(false);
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
