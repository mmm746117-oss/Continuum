import {Continuum,planBlobTransform,exportPublished,StreamSHA256} from '../dist/core/index.js';
const chunk=768*1024,size=512*1048576,count=Math.ceil(size/chunk),budgetBytes=8*1048576;
const assert=(v,m)=>{if(!v)throw Error(m)};
const namespace='large-'+crypto.randomUUID(),c=new Continuum(namespace);
const phase={};const start=performance.now();
const erase=()=>new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase('continuum-core-v1-'+namespace);r.onsuccess=resolve;r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('database cleanup blocked'))});
try{
 // Reuse immutable backing Blob segments. No entire-file JS byte buffer, but browser Blob storage is excluded.
 const patterns=Array.from({length:16},(_,i)=>{const a=new Uint8Array(chunk);a.fill(i);return new Blob([a])});
 const parts=Array.from({length:count},(_,i)=>patterns[i%16].slice(0,Math.min(chunk,size-i*chunk)));
 const source=new Blob(parts),transform={operator:'xor',version:'1',config:'165',transform(input,out){for(let i=0;i<input.length;i++)out[i]=input[i]^165}};
 const prepare=blob=>planBlobTransform(blob,transform,{budgetBytes,chunkBytes:chunk});
 let t=performance.now();const p=await prepare(source);phase.scanMs=performance.now()-t;
 const cut=257,controller=new AbortController();let cancelled=false;
 t=performance.now();
 try{await c.build(p.plan,{budgetBytes,signal:controller.signal,onProgress:q=>{if(q.committed===cut)controller.abort()}})}catch(e){if(e.name!=='AbortError')throw e;cancelled=true}
 phase.beforeCutMs=performance.now()-t;
 assert(cancelled,'cancel not reached');
 const checkpoint=await c.inspect();assert(checkpoint.pending?.entries.length===cut&&checkpoint.root===null,'checkpoint');
 t=performance.now();const r=await c.build(p.plan,{budgetBytes});phase.resumeMs=performance.now()-t;
 assert(r.initial===cut&&r.computed===count-Math.floor(cut/2)&&r.staged===count-Math.ceil(cut/2),'resume counts');
 const summarize=m=>({initial:m.initial,staged:m.staged,computed:m.computed,reused:m.reused,peakManagedBytes:m.peakManagedBytes});
 // Hash at the destination separately from Core receipt; never collect whole output.
 async function exportChecked(){const sinkHash=new StreamSHA256();let delivered=0,maxChunk=0;const receipt=await exportPublished(c,new WritableStream({write(b){sinkHash.update(b);delivered+=b.length;maxChunk=Math.max(maxChunk,b.length)}}),budgetBytes);assert(receipt.bytes===size&&delivered===size&&maxChunk===chunk&&receipt.sha256===sinkHash.digestHex(),'export receipt mismatch');return {bytes:delivered,sha256:receipt.sha256,maxChunk}}
 t=performance.now();const base=await exportChecked();phase.exportMs=performance.now()-t;
 const changed=[...parts],edit=new Uint8Array(chunk);edit.fill(17%16);edit[123]=99;changed[17]=new Blob([edit]);
 t=performance.now();const ep=await prepare(new Blob(changed));phase.editScanMs=performance.now()-t;
 t=performance.now();const er=await c.build(ep.plan,{budgetBytes});phase.editBuildMs=performance.now()-t;
 assert(er.staged===1&&er.computed===1&&er.reused===2*count-2,'edit counts');
 t=performance.now();const edited=await exportChecked();phase.editExportMs=performance.now()-t;
 t=performance.now();const repeat=await c.build(ep.plan,{budgetBytes});phase.repeatMs=performance.now()-t;
 assert(repeat.staged===0&&repeat.computed===0&&repeat.reused===2*count&&!repeat.published,'repeat counts');
 let after=null,deleted=0;do{const q=await c.cleanup(after,128);deleted+=q.deleted;after=q.nextAfter}while(after!==null);assert(deleted===2,'cleanup count');
 const cap=await navigator.storage?.estimate?.().catch(()=>null);
 await erase();
 window.largeResult={pass:true,bytes:size,chunks:count,chunkBytes:chunk,nodes:count*2,checkpoint:cut,sourceSha256:p.sourceSha256,editedSourceSha256:ep.sourceSha256,base,edited,scanPeak:p.peakManagedBytes,build:summarize(r),edit:summarize(er),repeat:summarize(repeat),deleted,namespaceDeleted:true,storageEstimate:cap,elapsedMs:performance.now()-start,phase,scope:'synthetic XOR Blob transform, cooperative managed buffer reservations, not total memory or original terrain flagship'};
}catch(e){try{await erase()}catch{}window.largeResult={pass:false,error:String(e),stack:e.stack,phase}}
