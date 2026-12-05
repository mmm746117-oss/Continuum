import {BrowserStore} from './idb.mjs';
import {BlobBrowserStore} from './idb-blob.mjs';
import {OpfsStore,opfsCapabilities} from './opfs.mjs';
import {NextEngine} from './engine.mjs';
import {planChunks} from './chunks.mjs';
const classes=Object.freeze({idb:BrowserStore,blob:BlobBrowserStore,opfs:OpfsStore});
const check=(v,m)=>{if(!v)throw Error(m)};
const integer=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const abort=s=>{if(s?.aborted)throw new DOMException('storage calibration cancelled','AbortError')};
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
// Portable, explicit store locator: never changes merely because a
// subsequent calibration recommends a different backend.
export function browserStoreLocator(name,backend='idb'){
 check(typeof name==='string'&&/^[A-Za-z0-9._-]{1,64}$/.test(name)&&! /^(opfs-v1-|blob-v1-|cal-v1-)/.test(name),'invalid/reserved store name');
 check(Object.hasOwn(classes,backend),'unknown browser storage backend');
 return Object.freeze({format:'continuum-browser-store-v1',name,backend});
}
export async function openBrowserStore(locator){
 check(locator?.format==='continuum-browser-store-v1','explicit store locator required');
 const {name,backend}=browserStoreLocator(locator.name,locator.backend);
 // No fallback: absent or unavailable chosen backend is an error.
 return classes[backend].open(name);
}
/** Compare matched, successful measurements only; near ties retain IDB.
 * Missing baseline is a calibration failure, not a reason to switch blindly.
 */
export function recommendStorage(rows,{margin=0.15,exportWeight=1}={}){
 check(Array.isArray(rows)&&Number.isFinite(margin)&&margin>=0&&margin<1&&Number.isFinite(exportWeight)&&exportWeight>=0&&exportWeight<=10,'invalid storage policy');
 const seen=new Set(),eligible=[];
 for(const r of rows){
  check(Object.hasOwn(classes,r.backend)&&!seen.has(r.backend),'invalid/duplicate storage candidate');seen.add(r.backend);
  if(r.status!=='qualified')continue;
  check(Number.isFinite(r.warmMedianMs)&&r.warmMedianMs>=0&&Number.isFinite(r.exportMedianMs)&&r.exportMedianMs>=0,'invalid timing');
  eligible.push({backend:r.backend,scoreMs:r.warmMedianMs+exportWeight*r.exportMedianMs});
 }
 const baseline=eligible.find(r=>r.backend==='idb');check(baseline,'IndexedDB baseline not qualified');
 let chosen=baseline;
 if(baseline.scoreMs>0)for(const r of eligible){
  if(r.scoreMs>0&&r.scoreMs<chosen.scoreMs&&r.scoreMs<=baseline.scoreMs*(1-margin))chosen=r;
 }
 return {backend:chosen.backend,scoreMs:chosen.scoreMs,baselineScoreMs:baseline.scoreMs,margin,exportWeight,reason:chosen.backend==='idb'?'default or no material measured gain':'measured improvement'};
}
function deleteDatabase(name){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.deleteDatabase('continuum-next-v1-'+name);
  req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('calibration cleanup blocked'));
 });
}
async function cleanup(backend,name){
 const db=backend==='idb'?name:backend+'-v1-'+name;
 await deleteDatabase(db);
 if(backend==='opfs'){
  try{
   const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('continuum-next-opfs-v1');
   await dir.removeEntry(name+'.bin');
  }catch(e){if(e.name!=='NotFoundError')throw e}
 }
}
function fixture(count,size){
 return new Blob(Array.from({length:count},(_,i)=>{
  const b=new Uint8Array(size);let x=(i+1)*1234567;
  for(let j=0;j<size;j++){x^=x<<13;x^=x>>>17;x^=x<<5;b[j]=x&255}
  return b;
 }));
}
/** Explicit calibration only; random temporary stores, no user payloads.
 * Measure actual strict warm build and verified traversal in rotated trials.
 * Does not migrate or automatically choose an existing store.
 */
export async function calibrateBrowserStorage({candidates=['idb','blob','opfs'],chunkBytes=256*1024,chunks=32,budgetBytes=32*1048576,trials=5,margin=0.15,exportWeight=1,signal}={}){
 check(Array.isArray(candidates)&&candidates.includes('idb')&&new Set(candidates).size===candidates.length&&candidates.every(x=>Object.hasOwn(classes,x)),'invalid candidates');
 check(integer(chunkBytes,1024,4*1048576)&&integer(chunks,2,128)&&chunks*chunkBytes<=32*1048576&&integer(trials,3,9)&&trials%2===1&&integer(budgetBytes,1,Number.MAX_SAFE_INTEGER)&&12*chunkBytes+8192<=budgetBytes,'invalid calibration workload or budget');
 // Validate policy before allocating temporary stores.
 recommendStorage([{backend:'idb',status:'qualified',warmMedianMs:1,exportMedianMs:1}],{margin,exportWeight});
 abort(signal);const blob=fixture(chunks,chunkBytes),opts={chunkBytes,budgetBytes,concurrency:4,signal};
 const plan=await planChunks(blob,opts),rows=[],active=[],cleanupFailures=[];
 async function verify(e){
  let offset=0;
  await e.visitPublished(budgetBytes,async(_,b)=>{
   abort(signal);const input=new Uint8Array(await blob.slice(offset,offset+b.length).arrayBuffer());
   check(input.length===b.length&&b.every((v,i)=>v===(input[i]^165)),'calibration byte oracle failed');offset+=b.length;
  },signal);
  check(offset===blob.size,'calibration output count');
 }
 async function sample(c,record){
  abort(signal);const t=performance.now(),r=await c.engine.build(plan,opts),warmMs=performance.now()-t;
  check(!r.published&&r.computed===0&&r.reused===2*chunks&&r.verifiedObjects===2*chunks&&r.peakManagedBytes<=budgetBytes,'calibration warm metrics');
  let bytes=0;const start=performance.now(),out=await c.engine.visitPublished(budgetBytes,(_,b)=>{bytes+=b.length},signal),exportMs=performance.now()-start;
  check(bytes===blob.size&&out.verifiedObjects===chunks,'calibration export metrics');
  if(record)c.row.samples.push({warmMs,exportMs});
 }
 try{
  for(const backend of candidates){
   abort(signal);const row={backend,status:'pending',samples:[]};rows.push(row);
   if(backend==='opfs'&&!Object.values(opfsCapabilities()).every(Boolean)){row.status='unsupported';row.capabilities=opfsCapabilities();continue}
   const name='cal-v1-'+crypto.randomUUID(),c={backend,name,row,store:null,engine:null};active.push(c);
   try{
    c.store=await classes[backend].open(name);c.engine=new NextEngine(c.store,'calibration');
    const t=performance.now(),r=await c.engine.build(plan,opts);row.coldMs=performance.now()-t;
    check(r.published&&r.computed===chunks,'calibration cold metrics');await verify(c.engine);
    await sample(c,false);row.status='ready';
   }catch(e){abort(signal);row.status='failed';row.error=String(e)}
  }
  for(let i=0;i<trials;i++){
   const order=[...active.slice(i%active.length),...active.slice(0,i%active.length)];
   for(const c of order){if(c.row.status!=='ready')continue;
    try{await sample(c,true)}catch(e){abort(signal);c.row.status='failed';c.row.error=String(e)}
   }
  }
  for(const c of active)if(c.row.status==='ready'){
   try{
    await verify(c.engine);check(c.row.samples.length===trials,'missing calibration samples');
    c.row.warmMedianMs=median(c.row.samples.map(x=>x.warmMs));c.row.exportMedianMs=median(c.row.samples.map(x=>x.exportMs));c.row.status='qualified';
   }catch(e){abort(signal);c.row.status='failed';c.row.error=String(e)}
  }
 }finally{
  for(const c of active){
   try{await c.store?.close();await cleanup(c.backend,c.name)}
   catch(e){cleanupFailures.push({backend:c.backend,temporaryName:c.name,error:String(e)})}
  }
 }
 abort(signal);
 const recommendation=recommendStorage(rows,{margin,exportWeight});
 return {format:'continuum-storage-calibration-v1',bytes:blob.size,chunks,chunkBytes,trials,rows,recommendation,cleanupFailures,scope:'synthetic pre-scanned graph, strict verification, verified output traversal; machine/session specific; no external sink or existing-store migration'};
}
