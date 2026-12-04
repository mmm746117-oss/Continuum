import type {Entry,Manifest} from './types.js';
export interface Pending {identity:string;token:string;entries:Entry[]}
export interface State {format:'continuum-core-v1';epoch:number;root:Manifest|null;pending:Pending|null}
export interface Payload {bytes:Uint8Array;digest:string}
export const request=<T>(r:IDBRequest<T>):Promise<T>=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const finished=(t:IDBTransaction)=>new Promise<void>((resolve,reject)=>{t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error??Error('transaction aborted'));t.onerror=()=>{}});
export async function open(name:string){
 if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(name))throw Error('invalid database namespace');
 const r=indexedDB.open('continuum-core-v1-'+name,1);
 r.onupgradeneeded=()=>{r.result.createObjectStore('meta');r.result.createObjectStore('payloads')};
 const db=await request(r);db.onversionchange=()=>db.close();return db;
}
const empty=():State=>({format:'continuum-core-v1',epoch:0,root:null,pending:null});
function check(s:State){if(s.format!=='continuum-core-v1'||!Number.isSafeInteger(s.epoch)||s.epoch<0)throw Error('storage identity mismatch');return s}
export async function inspect(db:IDBDatabase):Promise<State>{return check(await request(db.transaction('meta').objectStore('meta').get('state'))??empty())}
async function update<T>(db:IDBDatabase,fn:(s:State,t:IDBTransaction)=>{next:State;value:T}):Promise<T>{
 const t=db.transaction(['meta','payloads'],'readwrite',{durability:'strict'}),d=finished(t);
 try{
  if(t.durability!=='strict')throw Error('strict IndexedDB durability unavailable');
  const m=t.objectStore('meta'),s=check(await request(m.get('state'))??empty()),{next,value}=fn(s,t);
  m.put(next,'state');await d;return value;
 }catch(e){try{t.abort()}catch{}await d.catch(()=>{});throw e}
}
export async function claim(db:IDBDatabase,identity:string):Promise<State>{
 return update(db,s=>{
  if(s.pending&&s.pending.identity!==identity)throw Error('different pending plan; explicitly discard it first');
  if(s.epoch===Number.MAX_SAFE_INTEGER)throw Error('epoch exhausted');
  const next:State={...s,epoch:s.epoch+1,pending:s.pending??(s.root?.identity===identity?null:{identity,token:crypto.randomUUID(),entries:[]})};
  return {next,value:next};
 });
}
function fence(live:State,old:State){
 if(live.epoch!==old.epoch||live.pending?.token!==old.pending?.token||live.pending?.entries.length!==old.pending?.entries.length)throw Error('stale writer/frontier');
}
export async function append(db:IDBDatabase,old:State,entry:Entry,payload?:Payload):Promise<State>{
 return update(db,(s,t)=>{
  fence(s,old);if(!s.pending)throw Error('no pending build');
  if(payload)t.objectStore('payloads').add(payload,entry.key);
  const next={...s,pending:{...s.pending,entries:[...s.pending.entries,entry]}};
  return {next,value:next};
 });
}
export async function publish(db:IDBDatabase,old:State,manifest:Manifest):Promise<State>{
 return update(db,s=>{fence(s,old);if(!s.pending||s.pending.identity!==manifest.identity)throw Error('publication identity mismatch');const next={...s,root:manifest,pending:null};return {next,value:next}});
}
export async function confirmRoot(db:IDBDatabase,old:State):Promise<void>{
 const s=await inspect(db);fence(s,old);if(s.root?.identity!==old.root?.identity)throw Error('root changed');
}
export async function discard(db:IDBDatabase,identity:string):Promise<boolean>{
 return update(db,s=>{if(s.pending?.identity!==identity)return {next:s,value:false};
 if(s.epoch===Number.MAX_SAFE_INTEGER)throw Error('epoch exhausted');
 return {next:{...s,epoch:s.epoch+1,pending:null},value:true}});
}
export async function payload(db:IDBDatabase,entry:Entry):Promise<Payload>{
 const p=await request(db.transaction('payloads').objectStore('payloads').get(entry.key));
 if(!p||!(p.bytes instanceof Uint8Array)||p.bytes.byteLength!==entry.bytes||p.digest!==entry.digest)throw Error('missing or inconsistent payload: '+entry.id);
 return p;
}
