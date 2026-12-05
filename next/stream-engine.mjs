import {NextEngine,digest} from './engine.mjs';
import {canonicalParams,kernel,KERNEL_VERSION} from './operators.mjs';
import {sameBytes,GC_KEY,requireWritable} from './store.mjs';
import {outputIndices,pageKey} from './output-index.mjs';
import {claimBuild} from './claim.mjs';
import {cachedStreamIdentity,rememberStreamIdentity} from './immutable-source.mjs';
import {scanSource} from './source-scan.mjs';
const MAX_CHUNKS=500000,MAX_CHUNK=4*1048576,PAGE=128,HASH=/^[0-9a-f]{64}$/;
const enc=new TextEncoder();
const check=(v,m)=>{if(!v)throw Error(m)};
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const abort=s=>{if(s?.aborted)throw new DOMException('cancelled','AbortError')};
const obj=d=>'obj:'+d,act=a=>'act:'+a,entry=(g,i)=>'entry:'+g+':'+i,header=g=>'header:'+g;
function state(v){v??={format:'next-v1',epoch:0,root:null,pending:null};check(v.format==='next-v1'&&integer(v.epoch,0,Number.MAX_SAFE_INTEGER),'invalid state');return v}
function fence(s,epoch,g,c){check(s.epoch===epoch&&s.pending?.generation===g&&s.pending?.committed===c,'stale writer')}
async function verifyObject(v,d,size){check(v instanceof Uint8Array&&v.length===size&&await digest(v)===d,'object integrity failure: '+d)}
/** Out-of-core metadata path for a deterministic unary, fixed-size binary map.
 *  Compatible CAS/action cache and publication with NextEngine, distinct plan identity.
 *  Input must be immutable. No resident graph or digest table; bounded batches only.
 */
export class StreamEngine extends NextEngine{
 async buildStream(source,{name='xor',params={mask:165},chunkBytes=256*1024,budgetBytes=32*1048576,concurrency=4,pool,signal,onScan,onProgress,onVerifiedOutput,reuseSourceScan=false,scanConcurrency=1}={}){
  check(!this.busy,'engine busy');this.busy=true;
  try{return await this._stream(source,{name,params,chunkBytes,budgetBytes,concurrency,pool,signal,onScan,onProgress,onVerifiedOutput,reuseSourceScan,scanConcurrency})}
  finally{this.busy=false}
 }
 async _stream(source,{name,params,chunkBytes,budgetBytes,concurrency,pool,signal,onScan,onProgress,onVerifiedOutput,reuseSourceScan,scanConcurrency}){
  check(onVerifiedOutput===undefined||typeof onVerifiedOutput==='function','invalid verified output visitor');
  const size=source?.size;
  check(integer(size,1,Number.MAX_SAFE_INTEGER)&&typeof source.slice==='function','invalid source');
  check(integer(chunkBytes,1,MAX_CHUNK)&&integer(budgetBytes,1,Number.MAX_SAFE_INTEGER)&&integer(concurrency,1,16)&&integer(scanConcurrency,1,16),'invalid stream options');
  check(['copy','invert','xor','parity'].includes(name),'stream supports unary kernels only');
  const config=canonicalParams(name,params),configText=JSON.stringify(config),count=Math.ceil(size/chunkBytes),total=count*2;
  check(count<=MAX_CHUNKS,'stream chunk count exceeds limit');
  const bytesAt=i=>Math.min(chunkBytes,size-i*chunkBytes);
  // Includes input/output, transfer copies, CAS comparison reads, hashing, and transaction copies.
  const reserve=n=>(pool?24:20)*n+16384;
  check(reserve(bytesAt(0))<=budgetBytes,'managed reservation rejected');
  // Only canonical metadata uses the optional trusted native store hash.
  // Payload hashing remains WebCrypto, including concurrent source scans.
  let nativeMetadataHashes=0;
  const hash=v=>{
   const bytes=enc.encode(JSON.stringify(v)),native=this.store.hashMetadata?.(bytes);
   if(native!=null){check(typeof native==='string'&&HASH.test(native),'invalid native metadata digest');nativeMetadataHashes++;return native}
   return digest(bytes);
  };
  const seed=await hash(['next-stream-v1',size,chunkBytes,name,KERNEL_VERSION,configText,count]);
  const extend=(chain,i,d)=>hash(['next-stream-link-v1',chain,i,bytesAt(i),d]);
  const action=(d,n)=>hash(['next-action-v1','continuum.builtin.'+name,KERNEL_VERSION,configText,n,[[d,n]]]);
  async function read(i){
   abort(signal);const offset=i*chunkBytes,b=new Uint8Array(await source.slice(offset,offset+bytesAt(i)).arrayBuffer());
   check(b.length===bytesAt(i),'short source read');return b;
  }
  // Pre-scan without a digest array. The ordered source identity is independently
  // reconstructed from committed records before publication, including resumed chunks.
  let identity=seed,peak=0,staged=0,computed=0,reused=0,batches=0,maxConcurrent=0,verificationBatches=0,verifiedObjects=0,lookupBatches=0;
  const started=performance.now();
  abort(signal);
  const saved=reuseSourceScan===true?cachedStreamIdentity(source,seed):null;
  let scannedBytes=0,scanMaxConcurrent=0,scanBatches=0;
  if(saved!==null){identity=saved;await onScan?.(size,size)}
  else{
   const scan=await scanSource(source,{chunkBytes,count,budgetBytes,scanConcurrency,signal,onDigest:async({i,n,sha256})=>{
    identity=await extend(identity,i,sha256);
    await onScan?.(Math.min(size,(i+1)*chunkBytes),size);
   }});
   scannedBytes=scan.scannedBytes;scanMaxConcurrent=scan.maxConcurrent;scanBatches=scan.batches;peak=Math.max(peak,scan.peak);
   abort(signal);if(reuseSourceScan===true)rememberStreamIdentity(source,seed,identity);
  }
  abort(signal);await source.assertStable?.();
  const scanMs=performance.now()-started;
  const store=this.store,key=this.key;
  const {state:claimed,readOnly:readOnlyWarm}=await claimBuild(store,key,identity,state);
  const epoch=claimed.epoch,g=claimed.pending?.generation??claimed.root?.generation,initial=claimed.pending?.committed??total;
  check(typeof g==='string'&&integer(initial,0,total)&&initial%2===0,'invalid stream frontier');
  function windowEnd(start,end,verification=false){
   let stop=start,bytes=0;
   while(stop<end&&stop-start<(verification?64:concurrency)){
    // Verification reads two stored payloads, not source, compute and commit copies.
    // Six times each payload plus metadata headroom is the separate reservation.
    const r=verification?12*bytesAt(stop)+16384:reserve(bytesAt(stop));if(bytes+r>budgetBytes)break;bytes+=r;stop++;
   }
   check(stop>start,'reservation rejected');peak=Math.max(peak,bytes);return stop;
  }
  async function verify(chunks,visit){
   let chain=seed;
   for(let start=0;start<chunks;){
    abort(signal);const end=windowEnd(start,chunks,true),keys=[];
    for(let i=start;i<end;i++)keys.push(entry(g,2*i),entry(g,2*i+1));
    const rows=await store.readMany(keys),objects=new Map(),actions=new Map();
    // Action hashes are independent of the rolling source identity.
    const pairs=[];
    for(let i=start;i<end;i++){
     const a=rows.get(entry(g,2*i)),b=rows.get(entry(g,2*i+1)),n=bytesAt(i);
     check(a?.id==='in-'+i&&a.bytes===n&&a.action===null&&HASH.test(a.digest),'invalid stream source entry');
     pairs.push({a,b,n,i});
    }
    const hashed=await Promise.allSettled(pairs.map(async p=>({...p,ak:await action(p.a.digest,p.n)})));
    const wrong=hashed.find(r=>r.status==='rejected');if(wrong)throw wrong.reason;
    for(const {value:{a,b,n,i,ak}} of hashed){
     check(b?.id==='out-'+i&&b.bytes===n&&b.action===ak&&HASH.test(b.digest),'invalid stream output entry');
     for(const e of [a,b]){if(objects.has(e.digest))check(objects.get(e.digest)===n,'inconsistent object size');objects.set(e.digest,n)}
     if(actions.has(ak))check(actions.get(ak).digest===b.digest,'inconsistent action');
     actions.set(ak,{digest:b.digest,bytes:n});
     chain=await extend(chain,i,a.digest);
    }
    const values=await store.readMany([...objects.keys()].map(obj).concat([...actions.keys()].map(act)));
    for(const [ak,expected] of actions){const v=values.get(act(ak));check(v?.digest===expected.digest&&v.bytes===expected.bytes,'action cache integrity failure')}
    const results=await Promise.allSettled([...objects].map(([d,n])=>verifyObject(values.get(obj(d)),d,n)));
    const failed=results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
    verifiedObjects+=objects.size;verificationBatches++;
    if(visit){for(const {b} of pairs){abort(signal);await visit(Object.freeze({...b}),values.get(obj(b.digest)).slice())}}
    start=end;
   }
   return chain;
  }
  const stats=(published)=>({nativeMetadataHashes,scanMs,scannedBytes,scanMaxConcurrent,scanBatches,sourceScanReused:saved!==null,buildMs:performance.now()-started-scanMs,lookupBatches,identity,generation:g,initial,total,staged,computed,reused,peakManagedBytes:peak,maxConcurrent,batches,verificationBatches,verifiedObjects,digestIndexBytes:0,maxBatchChunks:concurrency,readOnlyWarm:readOnlyWarm&&!onVerifiedOutput,visitedUnchanged:!published&&!!onVerifiedOutput,published,mode:'stream-v1'});
  if(!claimed.pending){
   // Fused visitor uses a durable pin, while ordinary warm builds remain
   // read-only. Sink must stage output until the complete build succeeds.
   const pin=onVerifiedOutput?'pin:'+crypto.randomUUID():null;
   if(pin)await store.atomic([key,GC_KEY,pin],t=>{
    requireWritable(t);const live=state(t.get(key));
    check(live.epoch===epoch&&live.root?.generation===g&&live.root.identity===identity&&!live.pending,'stale root');
    check(t.get(pin)===null,'pin collision');t.put(pin,{generation:g,identity});
   });
   try{
    const h=await store.read(header(g));check(h?.identity===identity&&h.count===total,'invalid published header');
    let i=0;for await(const n of outputIndices(store,g,h,hash)){abort(signal);check(n===2*i+1,'invalid stream output order');i++}check(i===count,'invalid stream output count');
    check(await verify(count,onVerifiedOutput)===identity,'stream source identity mismatch');
    abort(signal);await source.assertStable?.();
    const live=await this.inspect();check(live.epoch===epoch&&live.root?.generation===g&&live.root.identity===identity&&!live.pending,'stale root');
    reused=total;return stats(false);
   }finally{if(pin)await store.atomic([pin],t=>t.remove(pin),{writeOnly:[pin]})}
  }
  // The verified prefix supplies only a rolling digest. No per-node objects are retained.
  let chain=await verify(initial/2);
  async function evaluateBatch(start,end){
   const loaded=await Promise.allSettled(Array.from({length:end-start},async(_,j)=>{
    const i=start+j,input=await read(i),n=input.length,d=await digest(input),ak=await action(d,n);
    return {i,input,n,d,ak};
   }));
   const failed=loaded.find(r=>r.status==='rejected');if(failed)throw failed.reason;
   const tasks=loaded.map(r=>r.value);
   abort(signal);
   const prior=await store.readMany(tasks.flatMap(t=>[obj(t.d),act(t.ak)]));lookupBatches++;
   const wanted=new Map();
   for(const t of tasks){
    const existing=prior.get(obj(t.d)),cached=prior.get(act(t.ak));
    if(existing!==null)check(sameBytes(existing,t.input),'source object integrity failure: '+t.d);
    t.hadSource=existing!==null;t.cached=cached;
    if(cached!==null){
     check(cached?.bytes===t.n&&HASH.test(cached.digest),'invalid action cache');
     check(!wanted.has(cached.digest)||wanted.get(cached.digest)===t.n,'inconsistent object size');
     wanted.set(cached.digest,t.n);
    }
   }
   // A result may already be among verified source objects. Others are loaded once.
   const verifiedSources=new Map(tasks.filter(t=>t.hadSource).map(t=>[t.d,prior.get(obj(t.d))]));
   const missing=[...wanted.keys()].filter(d=>!verifiedSources.has(d));
   const stored=missing.length?await store.readMany(missing.map(obj)):new Map();
   if(missing.length)lookupBatches++;
   const checks=await Promise.allSettled([...wanted].map(([d,n])=>{
    const v=verifiedSources.get(d)??stored.get(obj(d));
    return verifyObject(v,d,n);
   }));
   const bad=checks.find(r=>r.status==='rejected');if(bad)throw bad.reason;
   abort(signal);
   return Promise.allSettled(tasks.map(async t=>{
    const {i,input,n,d,ak,cached,hadSource}=t;let output,od;
    if(cached!==null){
     od=cached.digest;output=verifiedSources.get(od)??stored.get(obj(od));
    }else{
     if(pool)output=await pool.run(name,config,[input],n,signal);
     else{output=new Uint8Array(n);kernel(name,config,[input],output)}
     check(output instanceof Uint8Array&&output.length===n,'invalid kernel output');od=await digest(output);
    }
    return {i,source:{id:'in-'+i,bytes:n,digest:d,action:null},result:{id:'out-'+i,bytes:n,digest:od,action:ak},input,output,hadSource,hadAction:cached!==null};
   }));
  }
  for(let start=initial/2;start<count;){
   abort(signal);const end=windowEnd(start,count);maxConcurrent=Math.max(maxConcurrent,end-start);
   const settled=await evaluateBatch(start,end);
   const failed=settled.find(x=>x.status==='rejected');if(failed)throw failed.reason;
   const work=settled.map(x=>x.value),keys=[key,GC_KEY];
   for(const w of work)keys.push(entry(g,2*w.i),entry(g,2*w.i+1),obj(w.source.digest),obj(w.result.digest),act(w.result.action));
   abort(signal);
   await store.atomic(keys,t=>{
    requireWritable(t);const s=state(t.get(key));fence(s,epoch,g,2*start);
    const objects=new Map(),actions=new Map();
    for(const w of work){
     for(const [e,v,j] of [[w.source,w.input,2*w.i],[w.result,w.output,2*w.i+1]]){
      const k=obj(e.digest),old=objects.has(k)?objects.get(k):t.get(k);
      if(old!==null)check(sameBytes(old,v),'object collision or corruption');
      else{t.put(k,v);objects.set(k,v)}
      const ek=entry(g,j);check(t.get(ek)===null,'frontier already exists');t.put(ek,e);
     }
     const k=act(w.result.action),old=actions.has(k)?actions.get(k):t.get(k),value={digest:w.result.digest,bytes:w.result.bytes};
     if(old!==null)check(old.digest===value.digest&&old.bytes===value.bytes,'non-deterministic action result');
     else{t.put(k,value);actions.set(k,value)}
    }
    t.put(key,{...s,pending:{...s.pending,committed:2*end}});
   });
   for(const w of work){chain=await extend(chain,w.i,w.source.digest);if(w.hadSource)reused++;else staged++;if(w.hadAction)reused++;else computed++}
   batches++;start=end;await onProgress?.({committed:2*end,total,staged,computed,reused,peakManagedBytes:peak,maxConcurrent,batches});
  }
  check(chain===identity,'input changed between scan and build; discard pending explicitly');
  check(await verify(count)===identity,'stream source identity mismatch');
  // Generate one reverse hash-linked page at a time; no output array.
  let next=null;const outputPages=Math.ceil(count/PAGE);
  for(let i=outputPages-1;i>=0;i--){
   abort(signal);const indices=Array.from({length:Math.min(PAGE,count-i*PAGE)},(_,j)=>2*(i*PAGE+j)+1),page={indices,next};
   const pageHash=await hash(['output-page-v1',i,indices,next]),k=pageKey(g,i);
   await store.atomic([key,GC_KEY,k],t=>{
    requireWritable(t);fence(state(t.get(key)),epoch,g,total);
    const old=t.get(k);check(old===null||JSON.stringify(old)===JSON.stringify(page),'output page mismatch');t.put(k,page);
   });next=pageHash;
  }
  abort(signal);await source.assertStable?.();
  await store.atomic([key,GC_KEY,header(g)],t=>{
   requireWritable(t);const s=state(t.get(key));fence(s,epoch,g,total);check(t.get(header(g))===null,'generation already published');
   t.put(header(g),{identity,count:total,outputCount:count,outputPages,outputHash:next});
   t.put(key,{...s,root:{identity,generation:g},pending:null});
  });
  return stats(true);
 }
}
