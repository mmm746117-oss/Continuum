import {SQLiteStore,PagedGraphEngine,digest} from '../native-sdk.mjs';
import {crashPaged} from './paged-crash.mjs';
import {pagedSuite} from './paged-contracts.mjs';
import {mkdtemp,rm,mkdir,writeFile,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'continuum-paged-')),path=join(dir,'db.sqlite');
let store,handle,rows=[];
try{
 store=await SQLiteStore.open(path);rows=await pagedSuite(store);
 // Independent fixed-record disk descriptor provider. A chain with skip
 // edges and periodic outputs; no descriptor or digest array in memory.
 const file=join(dir,'plan.bin'),count=1024,recordBytes=12,budgetBytes=65536;
 handle=await open(file,'wx+');
 for(let i=0;i<count;i++){
  const record=Buffer.alloc(recordBytes);record.writeUInt32LE(i,0);
  record.writeInt32LE(i<2?-1:i-1,4);record.writeInt32LE(i<2?-1:i-2,8);
  const w=await handle.write(record,0,recordBytes,i*recordBytes);assert.equal(w.bytesWritten,recordBytes);
 }
 await handle.sync();await handle.close();handle=await open(file,'r');
 const p={count,outputCount:count/128,output:i=>(i+1)*128-1,async node(i){
  const record=Buffer.alloc(recordBytes),r=await handle.read(record,0,recordBytes,i*recordBytes);assert.equal(r.bytesRead,recordBytes);assert.equal(record.readUInt32LE(0),i);
  const a=record.readInt32LE(4),b=record.readInt32LE(8);
  if(a===-1){const value=Uint8Array.of(i+1);return {kind:'source',bytes:1,sha256:await digest(value),load(out){out.set(value)}}}
  return {kind:'compute',bytes:1,deps:[a,b],operator:'disk.add',version:'1',config:'{}',compute([x,y],out){out[0]=x[0]+y[0]}};
 }};
 let e=new PagedGraphEngine(store,'disk-paged');const ctl=new AbortController();
 await assert.rejects(()=>e.buildPaged(p,{budgetBytes,signal:ctl.signal,onProgress:r=>{if(r.committed===257)ctl.abort()}}),/AbortError/);
 assert.equal((await e.inspect()).pending.committed,257);
 store.close();store=await SQLiteStore.open(path);e=new PagedGraphEngine(store,'disk-paged');
 const r=await e.buildPaged(p,{budgetBytes});assert.equal(r.initial,257);assert(r.published&&r.digestIndexBytes===0&&r.peakManagedBytes<=budgetBytes);
 let a=1,b=2,index=0,visited=0;
 await e.visitPublished(budgetBytes,(_,data)=>{const target=(++visited)*128-1;while(index<target){[a,b]=[b,(a+b)&255];index++}assert.equal(data[0],a)});
 assert.equal(visited,p.outputCount);
 const warm=await e.buildPaged(p,{budgetBytes});assert(!warm.published&&warm.reused===count&&warm.verifiedObjects===count);
 rows.push({label:'Disk-backed indexed DAG with nonlocal dependency lookups and reopen recovery',pass:true,descriptorBytes:count*recordBytes,metrics:r,warm});
 store.close();store=await SQLiteStore.open(path,{nativeMetadataHash:true});e=new PagedGraphEngine(store,'disk-paged');
 const native=await e.buildPaged(p,{budgetBytes});
 assert.equal(native.identity,warm.identity);assert.equal(native.generation,warm.generation);assert.equal(native.verifiedObjects,count);
 assert(native.nativeMetadataHashes>count&&warm.nativeMetadataHashes===0&&!native.published);
 const fresh=new PagedGraphEngine(store,'disk-native-hash');const cold=await fresh.buildPaged(p,{budgetBytes});
 assert(cold.published&&cold.identity===warm.identity&&cold.nativeMetadataHashes>count);
 store.close();store=await SQLiteStore.open(path);const reopened=new PagedGraphEngine(store,'disk-native-hash');
 const back=await reopened.buildPaged(p,{budgetBytes});assert.equal(back.identity,cold.identity);assert.equal(back.generation,cold.generation);assert.equal(back.nativeMetadataHashes,0);
 let seen=0;await reopened.visitPublished(budgetBytes,()=>seen++);assert.equal(seen,p.outputCount);
 const invalid={read:k=>store.read(k),readMany:k=>store.readMany(k),atomic:(...a)=>store.atomic(...a),hashMetadata:()=>123};
 await assert.rejects(()=>new PagedGraphEngine(invalid,'invalid-native-hash').buildPaged(p,{budgetBytes}),/invalid native metadata hash/);
 assert.equal((await new PagedGraphEngine(store,'invalid-native-hash').inspect()).epoch,0);
 rows.push({label:'Native metadata SHA256 cross-mode cold and warm identity, strict hash validation',pass:true,native,cold,back});
 rows.push(await crashPaged(join(dir,'crash.sqlite')));
}catch(e){rows.push({label:'Native paged graph',pass:false,error:String(e),stack:e.stack})}
finally{await handle?.close();store?.close();await rm(dir,{recursive:true,force:true})}
await mkdir('next/results',{recursive:true});await writeFile('next/results/native-paged.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));assert.equal(rows.length,11);assert(rows.every(r=>r.pass));
