import {decision,transactionKeys,range} from './store.mjs';
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const done=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error??Error('transaction aborted'));t.onerror=()=>{}});
export class BrowserStore{
 static async open(name,{rawObjects=false}={}){
  if(typeof rawObjects!=='boolean')throw Error('invalid rawObjects option');
  if(!/^[a-zA-Z0-9._-]{1,80}$/.test(name))throw Error('invalid store name');
  const r=indexedDB.open((rawObjects?'continuum-next-raw-v1-':'continuum-next-v1-')+name,1);
  r.onupgradeneeded=()=>r.result.createObjectStore('kv');
  const db=await req(r);db.onversionchange=()=>db.close();return new BrowserStore(db,rawObjects===true);
 }
 constructor(db,rawObjects=false){this.db=db;this.rawObjects=rawObjects}
 decode(k,v){return this.rawObjects&&k.startsWith('obj:')&&v instanceof ArrayBuffer?new Uint8Array(v):v}
 encode(k,v){
  if(!this.rawObjects||!k.startsWith('obj:')||!(v instanceof Uint8Array))return v;
  // Never serialize bytes outside a subarray; structured clone snapshots the buffer.
  return v.buffer instanceof ArrayBuffer&&v.byteOffset===0&&v.byteLength===v.buffer.byteLength?v.buffer:v.slice().buffer;
 }
 async read(k){return this.decode(k,(await req(this.db.transaction('kv').objectStore('kv').get(k)))??null)}
 async readMany(keys){
  if(!Array.isArray(keys)||keys.length>512)throw Error('invalid read batch');
  const t=this.db.transaction('kv'),s=t.objectStore('kv');
  return new Map(await Promise.all([...new Set(keys)].map(async k=>[k,this.decode(k,(await req(s.get(k)))??null)])));
 }
 async scanKeys(prefix,after=null,limit=128){
  const r=range(prefix,after,limit);return req(this.db.transaction('kv').objectStore('kv').getAllKeys(IDBKeyRange.bound(r.low,r.high,r.exclusive,true),limit));
 }
 async atomic(keys,fn,options={}){
  const {all,readable,blind}=transactionKeys(keys,options);keys=all;const tx=this.db.transaction('kv','readwrite',{durability:'strict'}),finished=done(tx),s=tx.objectStore('kv');
  try{
   if(tx.durability!=='strict')throw Error('strict IndexedDB durability unavailable');
   const values=new Map(await Promise.all(readable.map(async k=>[k,this.decode(k,await req(s.get(k)))])));
   const {writes,result}=decision(keys,values,fn,blind);
   for(const [k,v] of writes){if(v===null)s.delete(k);else s.put(this.encode(k,v),k)}
   await finished;return result;
  }catch(e){try{tx.abort()}catch{}await finished.catch(()=>{});throw e}
 }
 close(){this.db.close()}
}
