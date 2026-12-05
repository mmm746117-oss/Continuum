import {BrowserStore} from './idb.mjs';
import {decision,transactionKeys} from './store.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const marker='continuum-opfs-extent-v1';
const isExtent=v=>v?.format===marker;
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
 static async open(name){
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
   const sentinel='backend:opfs',old=await meta.read(sentinel);
   if(old===null){check(size===0,'OPFS payload log without metadata; explicit recovery required');await meta.atomic([sentinel],t=>t.put(sentinel,{format:marker}))}
   else check(old.format===marker,'invalid OPFS metadata');
   return new OpfsStore(meta,channel,release,lifetime);
  }catch(e){channel?.terminate();meta?.close();release();await lifetime;throw e}
 }
 constructor(meta,channel,release,lifetime){this.meta=meta;this.channel=channel;this.release=release;this.lifetime=lifetime;this.tail=Promise.resolve();this.closed=false;this.readBatches=0;this.payloadReads=0;this.appendedBytes=0}
 enqueue(fn){check(!this.closed,'OPFS store closed');const p=this.tail.then(fn);this.tail=p.catch(()=>{});return p}
 async decode(values){
  const entries=[...values].filter(([k,v])=>k.startsWith('obj:')&&isExtent(v));
  for(let i=0;i<entries.length;i+=512){
   const batch=entries.slice(i,i+512);
   const payloads=await this.channel.call('read',{extents:batch.map(([,v])=>({offset:v.offset,bytes:v.bytes}))});
   check(payloads.length===batch.length,'OPFS batch mismatch');
   for(let j=0;j<batch.length;j++){const [k,v]=batch[j],p=payloads[j];check(p instanceof Uint8Array&&p.length===v.bytes,'OPFS extent mismatch');values.set(k,p)}
   this.readBatches++;this.payloadReads+=batch.length;
  }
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
 async scanKeys(prefix,after=null,limit=128){return this.enqueue(()=>this.meta.scanKeys(prefix,after,limit))}
 async atomic(keys,fn,options={}){
  return this.enqueue(async()=>{
   const {all,readable,blind}=transactionKeys(keys,options);
   check(!all.includes('backend:opfs'),'reserved backend key');
   const values=await this.decode(await this.metadata(readable));
   const {writes,result}=decision(all,values,fn,blind);
   // Flush fresh extents BEFORE committing pointers. Failed commits leave
   // unreachable bytes, not partially published data. Never overwrite extents.
   const payloads=[...writes].filter(([k,v])=>k.startsWith('obj:')&&v instanceof Uint8Array&&v.length>0);
   for(let i=0;i<payloads.length;i+=512){
    const batch=payloads.slice(i,i+512),copies=batch.map(([,v])=>v.slice());
    const extents=await this.channel.call('append',{values:copies},copies.map(v=>v.buffer));
    check(extents.length===batch.length,'OPFS append mismatch');
    for(let j=0;j<batch.length;j++){const [k,v]=batch[j];writes.set(k,{format:marker,...extents[j]});this.appendedBytes+=v.length}
   }
   // All operations use the lifetime lock and queue; no other supported client
   // can modify metadata between the read and strict commit.
   const changed=[...writes.keys()];
   if(changed.length)await this.meta.atomic(changed,t=>{for(const [k,v] of writes){if(v===null)t.remove(k);else t.put(k,v)}},{writeOnly:changed});
   return result;
  });
 }
 async stats(){return this.enqueue(async()=>({backend:'opfs-v1',payloadLogBytes:await this.channel.call('size'),appendedBytes:this.appendedBytes,readBatches:this.readBatches,payloadReads:this.payloadReads}))}
 async close(){
  if(this.closed)return;this.closed=true;
  try{await this.tail;await this.channel.call('close')}finally{this.channel.terminate();this.meta.close();this.release();await this.lifetime}
 }
}
