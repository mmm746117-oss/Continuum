import {BrowserStore} from './idb.mjs';
import {decision,transactionKeys} from './store.mjs';
const REV='backend:blob-revision-v1';
const check=(v,m)=>{if(!v)throw Error(m)};
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
function revision(v){check(Number.isSafeInteger(v)&&v>=0,'invalid blob store revision');return v}
async function decode(values){
 const settled=await Promise.allSettled([...values].filter(([k,v])=>k.startsWith('obj:')&&v instanceof Blob).map(async ([k,v])=>[k,new Uint8Array(await v.arrayBuffer())]));
 const bad=settled.find(x=>x.status==='rejected');if(bad)throw bad.reason;
 for(const {value:[k,v]} of settled)values.set(k,v);
 return values;
}
/** Experimental IDB Blob payloads. Separate namespace, only this adapter
 * may write its database. Reads are one IDB snapshot; asynchronous Blob
 * materialization is followed by a global revision CAS for atomic writes.
 * On a concurrent commit, fail closed (no implicit callback retry).
 */
export class BlobBrowserStore{
 static async open(name){
  check(typeof name==='string'&&/^[A-Za-z0-9._-]{1,64}$/.test(name),'invalid Blob store name');
  const meta=await BrowserStore.open('blob-v1-'+name);
  try{
   await meta.atomic([REV],t=>{const v=t.get(REV);if(v===null)t.put(REV,0);else revision(v)});
   return new BlobBrowserStore(meta);
  }catch(e){meta.close();throw e}
 }
 constructor(meta){this.meta=meta;this.closed=false}
 ensure(){check(!this.closed,'Blob store closed')}
 async snapshot(keys){
  this.ensure();check(Array.isArray(keys)&&keys.length<=4096,'invalid snapshot batch');
  const tx=this.meta.db.transaction('kv'),s=tx.objectStore('kv');
  return new Map(await Promise.all([...new Set(keys)].map(async k=>[k,(await req(s.get(k)))??null])));
 }
 async read(k){check(k!==REV,'reserved backend key');return (await this.readMany([k])).get(k)}
 async readMany(keys){
  check(Array.isArray(keys)&&keys.length<=512&&!keys.includes(REV),'invalid read batch');
  return decode(await this.snapshot(keys));
 }
 async scanKeys(prefix,after=null,limit=128){this.ensure();return this.meta.scanKeys(prefix,after,limit)}
 async atomic(keys,fn,options={}){
  this.ensure();const {all,readable,blind}=transactionKeys(keys,options);
  check(!all.includes(REV),'reserved backend key');
  const snapshot=await this.snapshot([...readable,REV]),expected=revision(snapshot.get(REV));
  snapshot.delete(REV);const values=await decode(snapshot);
  const {writes,result}=decision(all,values,fn,blind);
  for(const [k,v] of writes)if(k.startsWith('obj:')&&v instanceof Uint8Array)writes.set(k,new Blob([v]));
  this.ensure();
  // Include revision even for a read-only decision so success cannot be
  // based on a stale snapshot. Only real mutations advance the revision.
  const changed=[...writes.keys()];
  await this.meta.atomic([REV,...changed],t=>{
   check(revision(t.get(REV))===expected,'stale Blob transaction; retry operation explicitly');
   if(changed.length){
    check(expected<Number.MAX_SAFE_INTEGER,'Blob store revision exhausted');
    for(const [k,v] of writes){if(v===null)t.remove(k);else t.put(k,v)}
    t.put(REV,expected+1);
   }
  },{writeOnly:changed});
  return result;
 }
 close(){if(!this.closed){this.closed=true;this.meta.close()}}
}
