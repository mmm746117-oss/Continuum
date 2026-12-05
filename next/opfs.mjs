import {BrowserStore} from './idb.mjs';
import {digest} from './engine.mjs';
import {GC_KEY,decision,transactionKeys} from './store.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const marker='continuum-opfs-extent-v1';
const isExtent=v=>v?.format===marker;
const sentinel='backend:opfs',v2='continuum-opfs-log-v2';
const validSlot=s=>s===0||s===1;
function manifest(v){
 if(v?.format===marker)return {format:marker,active:0,job:null};
 check(v?.format===v2&&validSlot(v.active),'invalid OPFS metadata');
 const j=v.job;
 check(j===null||(j&&['copy','cleanup'].includes(j.phase)&&validSlot(j.target)&&j.target!==v.active&&(j.cursor===null||/^obj:[a-f0-9]{64}$/.test(j.cursor))),'invalid compaction journal');
 return v;
}
export function opfsCapabilities(){return {webLocks:typeof globalThis.navigator?.locks?.request==='function',directory:typeof globalThis.navigator?.storage?.getDirectory==='function',worker:typeof globalThis.Worker==='function',secureContext:globalThis.isSecureContext===true}}
class Channel{
 constructor(){
  this.worker=new Worker(new URL('./opfs-worker.mjs',import.meta.url),{type:'module'});this.id=0;this.pending=null;this.failed=null;
  this.worker.onmessage=({data:m})=>{
   const p=this.pending;if(!p||p.id!==m.id){this.fail(Error('unexpected OPFS response'));return}
   this.pending=null;m.error?p.reject(Error(m.error)):p.resolve(m.result);
  };
  this.worker.onerror=e=>this.fail(Error(e.message||'OPFS worker failed'));
  this.worker.onmessageerror=()=>this.fail(Error('OPFS message failure'));
 }
 fail(e){this.failed=e;this.pending?.reject(e);this.pending=null;this.worker.terminate()}
 call(op,data={},transfer=[]){
  if(this.failed)return Promise.reject(this.failed);
  check(!this.pending,'concurrent OPFS command');
  return new Promise((resolve,reject)=>{
   const id=++this.id;this.pending={id,resolve,reject};
   try{this.worker.postMessage({id,op,...data},transfer)}catch(e){this.pending=null;reject(e)}
  });
 }
 terminate(){this.fail(Error('OPFS channel closed'))}
}
// Separate database namespace; no in-place migration. One live owner per store,
// enforced by Web Locks for its lifetime plus the exclusive OPFS sync handle.
// All operations serialized, so IDB references are a consistent snapshot.
export class OpfsStore{
 static async open(name,{verifyInWorker=false}={}){
  check(typeof verifyInWorker==='boolean','invalid verifyInWorker option');
  check(typeof name==='string'&&/^[A-Za-z0-9._-]{1,64}$/.test(name),'invalid OPFS store name');
  const caps=opfsCapabilities();check(Object.values(caps).every(Boolean),'OPFS or Web Locks unavailable: '+JSON.stringify(caps));
  let release,ready,failed;
  const held=new Promise(resolve=>{release=resolve}),acquired=new Promise((resolve,reject)=>{ready=resolve;failed=reject});
  const lifetime=navigator.locks.request('continuum-next-opfs-v1:'+name,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock){failed(Error('OPFS store already owned'));return}
   ready();await held;
  }).catch(failed);
  let meta,channel;
  try{
   await acquired;meta=await BrowserStore.open('opfs-v1-'+name);channel=new Channel();
   const size=await channel.call('open',{name});
   const old=await meta.read(sentinel);
   if(old===null){check(size===0,'OPFS payload log without metadata; explicit recovery required');await meta.atomic([sentinel],t=>t.put(sentinel,{format:marker}))}
   const state=manifest(old??{format:marker});
   return new OpfsStore(meta,channel,release,lifetime,name,state,verifyInWorker);
  }catch(e){channel?.terminate();meta?.close();release();await lifetime;throw e}
 }
 constructor(meta,channel,release,lifetime,name,state,verifyInWorker=false){this.verifyInWorker=verifyInWorker;this.workerVerifiedObjects=0;this.workerReturnedBytes=0;this.name=name;this.state=state;this.channels=new Map([[0,channel]]);this.meta=meta;this.channel=channel;this.release=release;this.lifetime=lifetime;this.tail=Promise.resolve();this.closed=false;this.readBatches=0;this.payloadReads=0;this.appendedBytes=0}
 enqueue(fn){check(!this.closed,'OPFS store closed');const p=this.tail.then(fn);this.tail=p.catch(()=>{});return p}
 async log(slot){
  check(validSlot(slot),'invalid OPFS log slot');
  if(!this.channels.has(slot)){
   const ch=new Channel();try{await ch.call('open',{name:this.name,slot});this.channels.set(slot,ch)}catch(e){ch.terminate();throw e}
  }
  return this.channels.get(slot);
 }
 async saveManifest(state,keys=[],fn=()=>{}){
  await this.meta.atomic([sentinel,...keys],t=>{fn(t);t.put(sentinel,state)},{writeOnly:keys});this.state=state;
 }
 async decode(values){
  const entries=[...values].filter(([k,v])=>k.startsWith('obj:')&&isExtent(v));
  for(const slot of [0,1]){
   const selected=entries.filter(([,v])=>(v.slot??0)===slot);
   for(let i=0;i<selected.length;i+=512){
   const batch=selected.slice(i,i+512);
   const payloads=await (await this.log(slot)).call('read',{extents:batch.map(([,v])=>({offset:v.offset,bytes:v.bytes}))});
   check(payloads.length===batch.length,'OPFS batch mismatch');
   for(let j=0;j<batch.length;j++){const [k,v]=batch[j],p=payloads[j];check(p instanceof Uint8Array&&p.length===v.bytes,'OPFS extent mismatch');values.set(k,p)}
   this.readBatches++;this.payloadReads+=batch.length;
  }
  }
  check(entries.every(([k])=>values.get(k) instanceof Uint8Array),'invalid OPFS extent slot');
  return values;
 }
 async metadata(keys){
  const values=new Map();
  for(let i=0;i<keys.length;i+=512)for(const [k,v] of await this.meta.readMany(keys.slice(i,i+512)))values.set(k,v);
  return values;
 }
 async read(k){return this.enqueue(async()=> (await this.decode(new Map([[k,await this.meta.read(k)]]))).get(k))}
 async readMany(keys){
  check(Array.isArray(keys)&&keys.length<=512,'invalid read batch');
  return this.enqueue(async()=>this.decode(await this.metadata([...new Set(keys)])));
 }
 // Trusted local storage adapter, optional. Every requested object is read and
 // hashed in the exclusive worker; only explicitly retained bytes cross to JS.
 async readVerifiedObjects(requirements,retain){
  check(this.verifyInWorker===true&&requirements instanceof Map&&requirements.size<=512&&retain instanceof Set,'invalid worker verification request');
  for(const [d,n] of requirements)check(typeof d==='string'&&/^[a-f0-9]{64}$/.test(d)&&Number.isSafeInteger(n)&&n>=1&&n<=64*1048576,'invalid verification requirement');
  for(const d of retain)check(requirements.has(d),'invalid retained digest');
  return this.enqueue(async()=>{
   const metadata=await this.metadata([...requirements.keys()].map(d=>'obj:'+d)),out=new Map(),groups=[[],[]];
   for(const [d,n] of requirements){
    const e=metadata.get('obj:'+d);check(isExtent(e)&&e.bytes===n&&validSlot(e.slot??0),'object integrity failure: '+d);
    groups[e.slot??0].push({offset:e.offset,bytes:n,digest:d,retain:retain.has(d)});
   }
   for(let slot=0;slot<2;slot++){
    const extents=groups[slot];if(!extents.length)continue;
    const result=await (await this.log(slot)).call('verify',{extents});
    check(Array.isArray(result)&&result.length===extents.length,'invalid OPFS verification response');
    for(let i=0;i<extents.length;i++){
     const e=extents[i],v=result[i];check(v?.digest===e.digest&&v.bytes===e.bytes,'invalid verified extent');
     if(e.retain){check(v.value instanceof Uint8Array&&v.value.length===e.bytes,'invalid retained payload');out.set('obj:'+e.digest,v.value);this.workerReturnedBytes+=e.bytes}
     else check(v.value===null,'unexpected retained payload');
    }
    this.readBatches++;this.payloadReads+=extents.length;this.workerVerifiedObjects+=extents.length;
   }
   return out;
  });
 }
 async scanKeys(prefix,after=null,limit=128){return this.enqueue(()=>this.meta.scanKeys(prefix,after,limit))}
 async atomic(keys,fn,options={}){
  return this.enqueue(async()=>{
   check(!this.state.job,'OPFS compaction active; resume explicitly');
   const {all,readable,blind}=transactionKeys(keys,options);
   check(!all.includes('backend:opfs'),'reserved backend key');
   const values=await this.decode(await this.metadata(readable));
   const {writes,result}=decision(all,values,fn,blind);
   // Flush fresh extents BEFORE committing pointers. Failed commits leave
   // unreachable bytes, not partially published data. Never overwrite extents.
   const payloads=[...writes].filter(([k,v])=>k.startsWith('obj:')&&v instanceof Uint8Array&&v.length>0);
   for(let i=0;i<payloads.length;i+=512){
    const batch=payloads.slice(i,i+512),copies=batch.map(([,v])=>v.slice());
    const extents=await (await this.log(this.state.active)).call('append',{values:copies},copies.map(v=>v.buffer));
    check(extents.length===batch.length,'OPFS append mismatch');
    for(let j=0;j<batch.length;j++){const [k,v]=batch[j];writes.set(k,{format:marker,...extents[j],...(this.state.format===v2?{slot:this.state.active}:{})});this.appendedBytes+=v.length}
   }
   // All operations use the lifetime lock and queue; no other supported client
   // can modify metadata between the read and strict commit.
   const changed=[...writes.keys()];
   if(changed.length)await this.meta.atomic(changed,t=>{for(const [k,v] of writes){if(v===null)t.remove(k);else t.put(k,v)}},{writeOnly:changed});
   return result;
  });
 }
 async logBytes(){let n=await (await this.log(0)).call('size');if(this.state.format===v2)n+=await (await this.log(1)).call('size');return n}
 async stats(){return this.enqueue(async()=>({backend:'opfs-v1',payloadLogBytes:await this.logBytes(),compaction:this.state.job,activeSlot:this.state.active,appendedBytes:this.appendedBytes,workerVerifiedObjects:this.workerVerifiedObjects,workerReturnedBytes:this.workerReturnedBytes,readBatches:this.readBatches,payloadReads:this.payloadReads}))}
 // One verified payload at a time. Each pointer and cursor commit together;
 // source remains intact until every live pointer has moved. No rename needed.
 async compact({maxObjects=128,signal}={}){
  check(Number.isSafeInteger(maxObjects)&&maxObjects>=1&&maxObjects<=4096,'invalid compaction limit');
  return this.enqueue(async()=>{
   const abort=()=>{if(signal?.aborted)throw new DOMException('compaction paused; resume explicitly','AbortError')};
   abort();const before=await this.logBytes();let moved=0,bytesCopied=0;
   if(!this.state.job){
    check(!(await this.meta.read(GC_KEY))?.active,'finish logical GC before compaction');
    check((await this.meta.scanKeys('pin:',null,1)).length===0,'active reader pin; finish export before compaction');
    const target=1-this.state.active;
    await (await this.log(target)).call('reset');
    await this.saveManifest({format:v2,active:this.state.active,job:{phase:'copy',target,cursor:null,initialBytes:before}});
   }
   const initialBytes=this.state.job.initialBytes;
   while(this.state.job.phase==='copy'&&moved<maxObjects){
    abort();const {target,cursor}=this.state.job,keys=await this.meta.scanKeys('obj:',cursor,Math.min(128,maxObjects-moved));
    if(!keys.length){await this.saveManifest({...this.state,job:{...this.state.job,phase:'cleanup'}});break}
    for(const k of keys){
     abort();const e=await this.meta.read(k);
     check(/^obj:[a-f0-9]{64}$/.test(k)&&isExtent(e)&&(e.slot??0)===this.state.active,'invalid live OPFS extent');
     const [b]=await (await this.log(this.state.active)).call('read',{extents:[e]});
     check(b instanceof Uint8Array&&b.length===e.bytes&&await digest(b)===k.slice(4),'object integrity failure: '+k);
     const n=b.length,[next]=await (await this.log(target)).call('append',{values:[b]},[b.buffer]);
     await this.saveManifest({...this.state,job:{...this.state.job,cursor:k}},[k],t=>t.put(k,{format:marker,...next,slot:target}));
     moved++;bytesCopied+=n;
    }
   }
   if(this.state.job.phase==='cleanup'){
    abort();const {target}=this.state.job;
    await (await this.log(this.state.active)).call('reset');
    await this.saveManifest({format:v2,active:target,job:null});
   }
   const after=await this.logBytes();return {done:!this.state.job,moved,bytesCopied,before,after,reclaimedBytes:before-after,initialBytes,totalReclaimedBytes:initialBytes-after,compaction:this.state.job};
  });
 }
 async close(){
  if(this.closed)return;this.closed=true;
  try{await this.tail;for(const ch of this.channels.values())await ch.call('close')}finally{for(const ch of this.channels.values())ch.terminate();this.meta.close();this.release();await this.lifetime}
 }
}
