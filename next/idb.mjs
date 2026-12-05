import {decision} from './store.mjs';
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const done=t=>new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error??Error('transaction aborted'));t.onerror=()=>{}});
export class BrowserStore{
 static async open(name){
  if(!/^[a-zA-Z0-9._-]{1,80}$/.test(name))throw Error('invalid store name');
  const r=indexedDB.open('continuum-next-v1-'+name,1);
  r.onupgradeneeded=()=>r.result.createObjectStore('kv');
  const db=await req(r);db.onversionchange=()=>db.close();return new BrowserStore(db);
 }
 constructor(db){this.db=db}
 async read(k){return (await req(this.db.transaction('kv').objectStore('kv').get(k)))??null}
 async atomic(keys,fn){
  keys=[...new Set(keys)];const tx=this.db.transaction('kv','readwrite',{durability:'strict'}),finished=done(tx),s=tx.objectStore('kv');
  try{
   if(tx.durability!=='strict')throw Error('strict IndexedDB durability unavailable');
   const values=new Map(await Promise.all(keys.map(async k=>[k,await req(s.get(k))])));
   const {writes,result}=decision(keys,values,fn);
   for(const [k,v] of writes)s.put(v,k);
   await finished;return result;
  }catch(e){try{tx.abort()}catch{}await finished.catch(()=>{});throw e}
 }
 close(){this.db.close()}
}
