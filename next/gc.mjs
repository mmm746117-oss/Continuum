import {GC_KEY} from './store.mjs';
const phases=['mark-projects','mark-pins','mark-entries','sweep-entries','sweep-headers','sweep-outputs','sweep-actions','sweep-objects','clear-marks'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH=/^[0-9a-f]{64}$/;
const check=(v,m)=>{if(!v)throw Error(m)};
const generation=g=>{check(typeof g==='string'&&UUID.test(g),'invalid generation');return g};
const genTarget=g=>'gen:'+generation(g);
const entryGen=k=>{const parts=k.split(':');check(parts.length===3&&/^\d+$/.test(parts[2]),'invalid entry key');return generation(parts[1])};
const markPrefix=s=>'mark:'+s.token+':';
const markKey=(s,k)=>markPrefix(s)+k;
const cancelled=s=>{if(s?.aborted)throw new DOMException('collection paused; resume explicitly','AbortError')};
function checked(s){check(s?.active===true&&UUID.test(s.token)&&phases.includes(s.phase)&&Number.isSafeInteger(s.pages)&&Number.isSafeInteger(s.deleted),'invalid maintenance journal');return s}
function fence(t,s){const live=checked(t.get(GC_KEY));check(live.token===s.token&&live.phase===s.phase&&live.cursor===s.cursor&&live.pages===s.pages,'stale collector')}
async function begin(store){
 return store.atomic([GC_KEY],t=>{
  const old=t.get(GC_KEY);if(old?.active)return checked(old);
  const s={active:true,token:crypto.randomUUID(),phase:phases[0],cursor:null,pages:0,deleted:0,objectsDeleted:0,actionsDeleted:0};
  t.put(GC_KEY,s);return s;
 });
}
function prefix(s){return ({'mark-projects':'project:','mark-pins':'pin:','mark-entries':'entry:','sweep-entries':'entry:','sweep-headers':'header:','sweep-outputs':'out:','sweep-actions':'act:','sweep-objects':'obj:','clear-marks':markPrefix(s)})[s.phase]}
async function step(store,s,limit){
 const keys=await store.scanKeys(prefix(s),s.cursor,limit);
 check(keys.length<=limit&&keys.every(k=>typeof k==='string'&&k.startsWith(prefix(s))),'invalid key page');
 let marks=[],deletions=[],protectedKeys=[];
 if(s.phase==='mark-projects'){
  for(const key of keys){
   const p=await store.read(key);check(p?.format==='next-v1','invalid project metadata');
   if(p.root)marks.push(markKey(s,genTarget(p.root.generation)));
   if(p.pending)marks.push(markKey(s,genTarget(p.pending.generation)));
  }
 }else if(s.phase==='mark-pins'){
  for(const key of keys){
   const pin=await store.read(key);
   // A reader may release its pin during marking. New pins are fenced by maintenance.
   if(pin!==null)marks.push(markKey(s,genTarget(pin.generation)));
  }
 }else if(s.phase==='mark-entries'){
  for(const key of keys){
   const g=entryGen(key);if(await store.read(markKey(s,genTarget(g)))!==true)continue;
   const e=await store.read(key);check(e&&HASH.test(e.digest)&&Number.isSafeInteger(e.bytes)&&e.bytes>0&&(e.action===null||HASH.test(e.action)),'invalid live entry');
   marks.push(markKey(s,'obj:'+e.digest));
   if(e.action!==null){
    const a=await store.read('act:'+e.action);check(a?.digest===e.digest&&a.bytes===e.bytes,'inconsistent live action');
    marks.push(markKey(s,'act:'+e.action));
   }
  }
 }else if(s.phase==='clear-marks'){deletions=keys}
 else{
  for(const key of keys){
   const target=(s.phase==='sweep-entries'||s.phase==='sweep-outputs')?genTarget(entryGen(key)):s.phase==='sweep-headers'?genTarget(key.slice(7)):key;
   if(s.phase==='sweep-actions'||s.phase==='sweep-objects')check(HASH.test(key.slice(4)),'invalid cache key');
   protectedKeys.push(markKey(s,target));
  }
 }
 marks=[...new Set(marks)];
 // Phase/cursor CAS, marker writes and deletion are in a single strict transaction.
 // For sweeping, mark reads are metadata only and object keys are blind deletes.
 const writeOnly=[...new Set([...marks,...keys.filter(()=>s.phase.startsWith('sweep-')||s.phase==='clear-marks')])];
 return store.atomic([GC_KEY,...protectedKeys,...writeOnly],t=>{
  fence(t,s);
  if(s.phase.startsWith('sweep-'))deletions=keys.filter((_,i)=>t.get(protectedKeys[i])!==true);
  for(const k of marks)t.put(k,true);
  for(const k of deletions)t.remove(k);
  const more=keys.length===limit;
  const nextPhase=more?s.phase:phases[phases.indexOf(s.phase)+1];
  const next={...s,active:!!nextPhase,phase:nextPhase??'done',cursor:more?keys[keys.length-1]:null,pages:s.pages+1,
   deleted:s.deleted+(s.phase.startsWith('sweep-')?deletions.length:0),
   objectsDeleted:s.objectsDeleted+(s.phase==='sweep-objects'?deletions.length:0),
   actionsDeleted:s.actionsDeleted+(s.phase==='sweep-actions'?deletions.length:0)};
  t.put(GC_KEY,next);return next;
 },{writeOnly});
}
/** Explicit, resumable cache trim. Retains all current roots, pending frontiers and
 * pinned generations; discards other history and action/object cache entries.
 * No payload materialization. Maintenance blocks new writes/pins until completed.
 * maxPages allows bounded work per call; a process can exit between any two steps.
 */
export async function collectGarbage(store,{pageSize=128,maxPages=Number.MAX_SAFE_INTEGER,signal,onProgress}={}){
 check(Number.isSafeInteger(pageSize)&&pageSize>=1&&pageSize<=512&&Number.isSafeInteger(maxPages)&&maxPages>=1,'invalid collection limits');
 cancelled(signal);let s=await begin(store);
 for(let i=0;i<maxPages&&s.active;i++){
  cancelled(signal);s=await step(store,s,pageSize);await onProgress?.({...s});
 }
 return {...s,done:!s.active};
}
export async function inspectMaintenance(store){return await store.read(GC_KEY)}
