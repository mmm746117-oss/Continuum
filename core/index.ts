import {prepare,sha256,type Prepared} from './plan.js';
import {open,inspect,claim,append,publish,confirmRoot,discard,payload,pinRoot,releasePin,cleanup,type CleanupResult,type State} from './store.js';
import type {Plan,BuildOptions,BuildResult,Manifest,Entry,Progress,Node} from './types.js';
export type {SourceNode,ComputeNode,Node,Plan,BuildOptions,BuildResult,Manifest,Entry,Progress} from './types.js';
export {sha256} from './plan.js';
export {StreamSHA256} from './stream-hash.js';
export {planBlobTransform,exportPublished} from './blob.js';
export {planAssetPack} from './zip.js';
export type {AssetInput,AssetPackOptions,AssetRecord} from './zip.js';
export type {BlobTransform,BlobPlanOptions} from './blob.js';
export type {CleanupResult} from './store.js';

class Budget {
 peak=0;private live=0;
 constructor(readonly limit:number){if(!Number.isSafeInteger(limit)||limit<1)throw Error('invalid managed budget')}
 async with<T>(n:number,fn:()=>Promise<T>):Promise<T>{
  if(!Number.isSafeInteger(n)||n<0||this.live||n>this.limit)throw Error('managed reservation rejected: '+n);
  this.live=n;this.peak=Math.max(this.peak,n);try{return await fn()}finally{this.live=0}
 }
}
function cancelled(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('build cancelled','AbortError')}
function match(e:Entry|undefined,n:Node,p:Prepared){return !!e&&e.id===n.id&&e.bytes===n.bytes&&e.fingerprint===p.fingerprints.get(n.id)&&typeof e.key==='string'&&/^[a-f0-9]{64}$/.test(e.digest)}
async function checked(db:IDBDatabase,e:Entry){const p=await payload(db,e);if(await sha256(p.bytes)!==e.digest)throw Error('payload integrity failure: '+e.id);return p.bytes}
function checkSource(n:Node,e:Entry){if(n.kind==='source'&&n.sha256!==e.digest)throw Error('source digest mismatch: '+n.id)}
/** A bounded, serial DAG builder. One namespace per logical artifact. Not a production SDK. */
export class Continuum {
 constructor(readonly namespace:string){}
 async inspect():Promise<State>{const db=await open(this.namespace);try{return await inspect(db)}finally{db.close()}}
 /** Explicitly abandon an unfinished plan; immutable records remain until cleanup. */
 async discardPending(identity:string):Promise<boolean>{const db=await open(this.namespace);try{return await discard(db,identity)}finally{db.close()}}
 /** Sweep a bounded page of unreachable payloads. Repeat with nextAfter until null. */
 async cleanup(after:string|null=null,maxKeys=128):Promise<CleanupResult>{
  const db=await open(this.namespace);try{return await cleanup(db,after,maxKeys)}finally{db.close()}
 }
 async build(plan:Plan,options:BuildOptions):Promise<BuildResult>{
  const budget=new Budget(options.budgetBytes),p=await prepare(plan),signal=options.signal;
  cancelled(signal);
  const db=await open(this.namespace);
  let staged=0,computed=0,reused=0;
  try{
   let s=await claim(db,p.identity);
   const initial=s.pending?.entries.length??p.nodes.length;
   const progress=(committed:number):Progress=>({committed,total:p.nodes.length,staged,computed,reused,peakManagedBytes:budget.peak});
   async function verifyEntry(n:Node,e:Entry|undefined){if(!match(e,n,p))throw Error('entry identity mismatch: '+n.id);checkSource(n,e!);await budget.with(3*n.bytes+4096,async()=>{cancelled(signal);await checked(db,e!)})}
   if(!s.pending){
    const root=s.root;
    if(!root||root.entries.length!==p.nodes.length||JSON.stringify(root.outputs)!==JSON.stringify(p.outputs))throw Error('invalid published manifest');
    for(let i=0;i<p.nodes.length;i++)await verifyEntry(p.nodes[i],root.entries[i]);
    cancelled(signal);await confirmRoot(db,s);
    reused=p.nodes.length;
    return {...progress(p.nodes.length),initial,manifest:structuredClone(root),published:false};
   }
   const entries=s.pending.entries;
   if(entries.length>p.nodes.length)throw Error('invalid frontier');
   const byId=new Map<string,Entry>();
   for(let i=0;i<entries.length;i++){await verifyEntry(p.nodes[i],entries[i]);byId.set(entries[i].id,entries[i])}
   const previous=new Map((s.root?.entries??[]).map(e=>[e.id,e]));
   for(let i=initial;i<p.nodes.length;i++){
    cancelled(signal);
    const n=p.nodes[i],old=previous.get(n.id);
    if(match(old,n,p)){
     await verifyEntry(n,old);cancelled(signal);
     s=await append(db,s,old!);byId.set(n.id,old!);reused++;
    }else{
     const deps=n.kind==='compute'?n.deps.map(id=>{const e=byId.get(id);if(!e)throw Error('missing dependency');return e}):[];
     const reservation=4*(n.bytes+deps.reduce((sum,e)=>sum+e.bytes,0))+(n.kind==='compute'?(n.scratchBytes??0):0)+4096;
     await budget.with(reservation,async()=>{
      cancelled(signal);
      const out=new Uint8Array(n.bytes);
      if(n.kind==='source')await n.load(out,signal);
      else{const inputs:Uint8Array[]=[];for(const e of deps)inputs.push(await checked(db,e));await n.compute(inputs,out,signal)}
      cancelled(signal);
      if(out.byteLength!==n.bytes)throw Error('output buffer detached or resized');
      const digest=await sha256(out);
      if(n.kind==='source'&&digest!==n.sha256)throw Error('source digest mismatch: '+n.id);
      cancelled(signal);
      const entry:Entry={id:n.id,fingerprint:p.fingerprints.get(n.id)!,key:s.pending!.token+':'+n.id,bytes:n.bytes,digest};
      s=await append(db,s,entry,{bytes:out,digest});byId.set(n.id,entry);
      if(n.kind==='source')staged++;else computed++;
     });
    }
    await options.onProgress?.(progress(i+1));
   }
   // Verify every node, including cached and already committed nodes, before switching root.
   const manifest:Manifest={identity:p.identity,entries:s.pending!.entries,outputs:p.outputs};
   for(let i=0;i<p.nodes.length;i++)await verifyEntry(p.nodes[i],manifest.entries[i]);
   cancelled(signal);
   await publish(db,s,manifest);
   return {...progress(p.nodes.length),initial,manifest:structuredClone(manifest),published:true};
  }finally{db.close()}
 }
 /** Pin a manifest once, then visit output chunks serially. Callback must not retain buffers. */
 async visitPublished(budgetBytes:number,visit:(entry:Readonly<Entry>,bytes:Uint8Array)=>void|Promise<void>,signal?:AbortSignal):Promise<Manifest>{
  const budget=new Budget(budgetBytes),db=await open(this.namespace);
  let token:string|undefined;
  try{
   cancelled(signal);const pin=await pinRoot(db);token=pin.token;const root=pin.manifest;
   const map=new Map(root.entries.map(e=>[e.id,e]));
   for(const id of root.outputs){
    cancelled(signal);const e=map.get(id);if(!e)throw Error('missing manifest output');
    await budget.with(3*e.bytes+4096,async()=>{const b=await checked(db,e);cancelled(signal);await visit(Object.freeze({...e}),b)});
   }
   return structuredClone(root);
  }finally{try{if(token)await releasePin(db,token)}finally{db.close()}}
 }
}
