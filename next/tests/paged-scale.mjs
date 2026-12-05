import {PagedGraphEngine,SQLiteStore,digest} from '../native-sdk.mjs';
import {open,mkdtemp,rm,mkdir,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
// Repeating groups deliberately stress descriptor/frontier metadata rather than
// unique payload capacity. Each group is a five-node branching DAG.
const count=Number(process.env.NEXT_PAGED_NODES??100000);
assert([20000,100000,1000000].includes(count));
const compareHash=process.env.NEXT_PAGED_HASH_COMPARE==='1';
const groups=count/5,recordBytes=16,budgetBytes=256*1024,concurrency=Number(process.env.NEXT_PAGED_CONCURRENCY??1);
assert([1,4].includes(concurrency));
const dir=await mkdtemp(join(tmpdir(),'continuum-paged-scale-')),file=join(dir,'plan.bin'),db=join(dir,'graph.sqlite');
let store,handle,report={pass:false,count,groups,budgetBytes,concurrency,scope:'Actual fixed-record disk-backed branching DAG; repeated payload values, bounded ready-window checkpoint engine; managed buffers, not RSS; close/reopen after cancellation, not abrupt power loss',rows:[]};
const source=(g,which)=>Uint8Array.of(g&255,(g>>>8)&15,which,((g*17)+which)&255);
const time=async(phase,fn)=>{const t=performance.now(),r=await fn();report.rows.push({phase,elapsedMs:performance.now()-t,...r});console.log(JSON.stringify(report.rows.at(-1)));return r};
try{
 handle=await open(file,'wx');
 // Write at most 4096 descriptors at a time, never retain the full plan.
 for(let start=0;start<count;start+=4096){
  const n=Math.min(4096,count-start),b=Buffer.alloc(n*recordBytes);
  for(let j=0;j<n;j++){
   const i=start+j,k=i%5,base=i-k,at=j*recordBytes;
   b.writeUInt32LE(i,at);b.writeInt32LE(k<2?-1:k===2?base:k===3?base:base+2,at+4);
   b.writeInt32LE(k===2?base+1:k===4?base+3:-1,at+8);b.writeUInt32LE(k,at+12);
  }
  let at=0;while(at<b.length){const r=await handle.write(b,at,b.length-at,start*recordBytes+at);assert(r.bytesWritten>0);at+=r.bytesWritten}
 }
 await handle.sync();await handle.close();handle=await open(file,'r');
 const snapshot=await handle.stat();
 const p={count,outputCount:groups,output:i=>i*5+4,async assertStable(){const s=await handle.stat();assert.equal(s.size,snapshot.size);assert.equal(s.mtimeMs,snapshot.mtimeMs)},async node(i){
  const b=Buffer.alloc(recordBytes);let at=0;while(at<b.length){const r=await handle.read(b,at,b.length-at,i*recordBytes+at);assert(r.bytesRead>0);at+=r.bytesRead}
  assert.equal(b.readUInt32LE(0),i);const a=b.readInt32LE(4),d=b.readInt32LE(8),k=b.readUInt32LE(12);
  assert.equal(k,i%5);
  if(k<2){const value=source(Math.floor(i/5)%4096,k);return {kind:'source',bytes:4,sha256:await digest(value),load(out){out.set(value)}}}
  return {kind:'compute',bytes:4,deps:d<0?[a]:[a,d],operator:k===3?'scale.invert':'scale.add',version:'1',config:'{}',compute(inputs,out){for(let j=0;j<4;j++)out[j]=k===3?255-inputs[0][j]:inputs[0][j]+inputs[1][j]}};
 }};
 store=await SQLiteStore.open(db);let e=new PagedGraphEngine(store,'scale'),cut=4096,checkpoint=0;
 await time('interrupted-initial',async()=>{
  const c=new AbortController();await assert.rejects(()=>e.buildPaged(p,{budgetBytes,concurrency,signal:c.signal,onProgress:r=>{if(r.committed>=cut){checkpoint=r.committed;c.abort()}}}),/AbortError/);
  const s=await e.inspect();assert(checkpoint>=cut&&checkpoint<cut+concurrency);assert.equal(s.pending.committed,checkpoint);assert.equal(s.root,null);return {checkpoint};
 });
 store.close();store=await SQLiteStore.open(db);e=new PagedGraphEngine(store,'scale');
 const r=await time('resume',()=>e.buildPaged(p,{budgetBytes,concurrency}));
 assert(r.published&&r.initial===checkpoint&&r.total===count&&r.staged+r.computed+r.reused===count-checkpoint);
 assert(concurrency===1?r.maxConcurrent===1:r.maxConcurrent>=2&&r.maxConcurrent<=concurrency);
 assert(r.digestIndexBytes===0&&r.residentPlanNodes===0&&r.peakManagedBytes<=budgetBytes);
 await time('verified-export',async()=>{
  const actual=createHash('sha256'),oracle=createHash('sha256');let i=0;
  await e.visitPublished(budgetBytes,(entry,b)=>{
   assert.equal(entry.id,'node-'+(i*5+4));const expected=Uint8Array.from(source(i%4096,1),x=>(x+255)&255);
   assert.deepEqual(b,expected);actual.update(b);oracle.update(expected);i++;
  });
  assert.equal(i,groups);const sha256=actual.digest('hex');assert.equal(sha256,oracle.digest('hex'));return {outputs:i,bytes:i*4,sha256};
 });
 const warm=await time('unchanged',()=>e.buildPaged(p,{budgetBytes,concurrency,verifyWindow:8}));
 assert(!warm.published&&warm.computed===0&&warm.staged===0&&warm.reused===count&&warm.verifiedObjects===count&&warm.digestIndexBytes===0&&warm.peakManagedBytes<=budgetBytes);
 assert.equal(warm.generation,r.generation);
 assert(warm.verificationBatches<count&&warm.verifiedPayloadReads<=count);
 if(count===100000&&concurrency===1){
  const timings=[];
  for(let trial=0;trial<3;trial++)for(const verifyWindow of trial%2?[8,1]:[1,8]){
   const t=performance.now(),x=await e.buildPaged(p,{budgetBytes,concurrency,verifyWindow});
   assert(!x.published&&x.identity===warm.identity&&x.generation===warm.generation&&x.verifiedObjects===count&&x.reused===count&&x.peakManagedBytes<=budgetBytes);
   timings.push({trial,verifyWindow,elapsedMs:performance.now()-t,verificationBatches:x.verificationBatches,verifiedPayloadReads:x.verifiedPayloadReads});
  }
  const median=a=>[...a].sort((x,y)=>x-y)[1];
  report.verificationComparison={timings,summary:Object.fromEntries([1,8].map(w=>[w,median(timings.filter(x=>x.verifyWindow===w).map(x=>x.elapsedMs))]))};
  console.log('VERIFICATION COMPARISON',JSON.stringify(report.verificationComparison));
 }
 if(compareHash){
  const timings=[];
  for(let trial=0;trial<5;trial++)for(const nativeMetadataHash of trial%2?[true,false]:[false,true]){
   store.close();store=await SQLiteStore.open(db,{nativeMetadataHash});e=new PagedGraphEngine(store,'scale');
   const t=performance.now(),x=await e.buildPaged(p,{budgetBytes,concurrency,verifyWindow:8});
   assert(!x.published&&x.identity===warm.identity&&x.generation===warm.generation&&x.verifiedObjects===count&&x.peakManagedBytes<=budgetBytes);
   assert(nativeMetadataHash?x.nativeMetadataHashes>count:x.nativeMetadataHashes===0);
   timings.push({trial,nativeMetadataHash,elapsedMs:performance.now()-t,nativeMetadataHashes:x.nativeMetadataHashes,verificationBatches:x.verificationBatches,verifiedPayloadReads:x.verifiedPayloadReads});
  }
  const median=a=>[...a].sort((x,y)=>x-y)[2];
  report.metadataComparison={timings,summary:Object.fromEntries([false,true].map(w=>[w,median(timings.filter(x=>x.nativeMetadataHash===w).map(x=>x.elapsedMs))]))};
  console.log('METADATA COMPARISON',JSON.stringify(report.metadataComparison));
 }
 store.close();store=null;report={...report,pass:true,descriptorBytes:(await stat(file)).size,dbBytes:(await stat(db)).size};
}catch(e){report={...report,error:String(e),stack:e.stack};process.exitCode=1}
finally{await handle?.close();store?.close();await rm(dir,{recursive:true,force:true});await mkdir('next/results',{recursive:true});await writeFile('next/results/paged-scale.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))}
