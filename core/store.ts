import type {Entry,Manifest} from './types.js';
import {MAX_PLAN_NODES} from './limits.js';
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

const PIN_PREFIX='pin:';
const PIN_RANGE=()=>IDBKeyRange.bound(PIN_PREFIX,'pin;',false,true);
const MAX_PINS=32;
interface Pin {manifest:Manifest;createdAt:string}
async function strict<T>(db:IDBDatabase,fn:(t:IDBTransaction)=>Promise<T>):Promise<T>{
 const t=db.transaction(['meta','payloads'],'readwrite',{durability:'strict'}),d=finished(t);
 try{if(t.durability!=='strict')throw Error('strict IndexedDB durability unavailable');const value=await fn(t);await d;return value}
 catch(e){try{t.abort()}catch{}await d.catch(()=>{});throw e}
}
export async function pinRoot(db:IDBDatabase):Promise<{token:string;manifest:Manifest}>{
 return strict(db,async t=>{
  const m=t.objectStore('meta'),s=check(await request(m.get('state'))??empty());
  if(!s.root)throw Error('no published artifact');
  if(await request(m.count(PIN_RANGE()))>=MAX_PINS)throw Error('reader pin limit reached; stale pins require investigation');
  const token=PIN_PREFIX+crypto.randomUUID();
  m.add({manifest:s.root,createdAt:new Date().toISOString()} satisfies Pin,token);
  return {token,manifest:s.root};
 });
}
export async function releasePin(db:IDBDatabase,token:string):Promise<void>{
 await strict(db,async t=>{t.objectStore('meta').delete(token)});
}
export interface CleanupResult {scanned:number;deleted:number;protectedPins:number;nextAfter:string|null}
function protect(entries:Entry[],keys:Set<string>){
 if(!Array.isArray(entries)||entries.length>MAX_PLAN_NODES)throw Error('invalid protected manifest');
 for(const e of entries){if(!e||typeof e.key!=='string'||!e.key.length)throw Error('invalid protected key');keys.add(e.key)}
}
/** Bounded key-only sweep. Root, frontier and reader pins are observed inside the deletion transaction. */
export async function cleanup(db:IDBDatabase,after:string|null=null,maxKeys=128):Promise<CleanupResult>{
 if(after!==null&&(typeof after!=='string'||after.length>160)||!Number.isSafeInteger(maxKeys)||maxKeys<1||maxKeys>512)throw Error('invalid cleanup cursor or page size');
 return strict(db,async t=>{
  const m=t.objectStore('meta'),p=t.objectStore('payloads');
  const s=check(await request(m.get('state'))??empty()),pins:Pin[]=await request(m.getAll(PIN_RANGE(),MAX_PINS+1));
  if(pins.length>MAX_PINS)throw Error('invalid reader pin count');
  const keys=new Set<string>();
  if(s.root)protect(s.root.entries,keys);if(s.pending)protect(s.pending.entries,keys);
  for(const pin of pins){if(!pin?.manifest)throw Error('invalid reader pin');protect(pin.manifest.entries,keys)}
  const page=await request(p.getAllKeys(after===null?null:IDBKeyRange.lowerBound(after,true),maxKeys));
  let deleted=0;
  for(const key of page){if(typeof key!=='string')throw Error('invalid payload key');if(!keys.has(key)){p.delete(key);deleted++}}
  return {scanned:page.length,deleted,protectedPins:pins.length,nextAfter:page.length===maxKeys?page[page.length-1] as string:null};
 });
}
