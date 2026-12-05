import {SQLiteStore,StreamEngine,openFileSource,buildAndExportStream} from '../native-sdk.mjs';
import {mkdtemp,rm,mkdir,writeFile,open,unlink} from 'node:fs/promises';import {createHash} from 'node:crypto';import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'continuum-scan-')),size=128*1048576,chunkBytes=256*1024;
const opts={chunkBytes,budgetBytes:32*1048576,concurrency:4};
let store,source,report={pass:false,bytes:size,trials:5,rows:[],scope:'same native disk SQLite publication and actual stable file; scanConcurrency 1, 4, 8; all arms full source scan, strict verification and fused atomic export; real fsync/link; independent SHA256 oracle outside timings'};
try{
 const src=join(dir,'input.bin'),handle=await open(src,'wx'),oracle=createHash('sha256');
 try{
  for(let i=0;i<size/chunkBytes;i++){
   const input=new Uint8Array(chunkBytes);let x=(i+1)*1234567;
   for(let j=0;j<input.length;j++){x^=x<<13;x^=x>>>17;x^=x<<5;input[j]=x&255}
   let at=0;while(at<input.length){const r=await handle.write(input,at,input.length-at,null);assert(r.bytesWritten>0);at+=r.bytesWritten}
   oracle.update(Uint8Array.from(input,x=>x^165));
  }
  await handle.sync();
 }finally{await handle.close()}
 const expected=oracle.digest('hex');
 store=await SQLiteStore.open(join(dir,'cache.sqlite'));source=await openFileSource(src);
 const engine=new StreamEngine(store,'scan-timing'),cold=await engine.buildStream(source,opts);assert(cold.published);
 const timed=async(arm,trial,record=true,grouped=false,target=report.rows,nativeMetadataHash=false)=>{
  store.nativeMetadataHash=nativeMetadataHash;
  store.groupedReads=grouped;
  const dst=join(dir,'output.bin');const start=performance.now();let build,receipt;
  ({build,receipt}=await buildAndExportStream(engine,source,dst,{...opts,scanConcurrency:arm}));
  const wallMs=performance.now()-start;
  assert(!build.published&&build.computed===0&&build.reused===2*size/chunkBytes&&build.generation===cold.generation);
  assert.equal(receipt.sha256,expected);assert.equal(receipt.bytes,size);
  assert(receipt.fused&&receipt.additionalPayloadReads===0&&build.visitedUnchanged);
  assert(nativeMetadataHash?build.nativeMetadataHashes>0:build.nativeMetadataHashes===0);
  assert.equal(build.scannedBytes,size);assert.equal(build.scanMaxConcurrent,arm);assert.equal(build.verifiedObjects,2*size/chunkBytes);assert(build.peakManagedBytes<=opts.budgetBytes);
  const actual=createHash('sha256');let bytes=0;
  for await(const b of createReadStream(dst)){actual.update(b);bytes+=b.length}
  assert.equal(bytes,size);assert.equal(actual.digest('hex'),expected);await unlink(dst);
  if(record)target.push({arm,trial,grouped,nativeMetadataHash,nativeMetadataHashes:build.nativeMetadataHashes,wallMs,scanMs:build.scanMs,buildMs:build.buildMs,scanMaxConcurrent:build.scanMaxConcurrent,scanBatches:build.scanBatches,verifiedObjects:build.verifiedObjects,scannedBytes:build.scannedBytes,sha256:receipt.sha256});
 };
 const arms=[1,4,8];
 for(const arm of arms)await timed(arm,-1,false);
 for(let i=0;i<5;i++)for(const arm of [...arms.slice(i%3),...arms.slice(0,i%3)])await timed(arm,i);
 const median=(arm,key)=>report.rows.filter(r=>r.arm===arm).map(r=>r[key]).sort((a,b)=>a-b)[2];
 const summary=Object.fromEntries(arms.map(a=>[a,{wallMedianMs:median(a,'wallMs'),scanMedianMs:median(a,'scanMs'),buildMedianMs:median(a,'buildMs')}]));
 // Verify the alternative read path against the exact same stored records,
 // including duplicates, missing keys, an empty request and the 512-key boundary.
 const keys=await store.scanKeys('obj:',null,512);
 assert.equal(keys.length,512);
 for(const probe of [[],['missing:probe'],[keys[1],keys[0],keys[1],'missing:probe'],keys]){
  store.groupedReads=false;const baseline=await store.readMany(probe);
  store.groupedReads=true;const grouped=await store.readMany(probe);
  assert.deepEqual([...grouped],[...baseline]);
 }
 report.groupedRows=[];
 for(const grouped of [false,true])await timed(4,-1,false,grouped);
 for(let i=0;i<5;i++)for(const grouped of i%2?[true,false]:[false,true])await timed(4,i,true,grouped,report.groupedRows);
 const groupedSummary=Object.fromEntries([false,true].map(g=>[g?'grouped':'point',Object.fromEntries(['wallMs','scanMs','buildMs'].map(k=>[k,report.groupedRows.filter(r=>r.grouped===g).map(r=>r[k]).sort((a,b)=>a-b)[2]]))]));
 // Same publication, same payload hashes, only metadata dispatch differs.
 report.metadataRows=[];
 for(const native of [false,true])await timed(4,-1,false,false,report.metadataRows,native);
 for(let i=0;i<5;i++)for(const native of i%2?[true,false]:[false,true])await timed(4,i,true,false,report.metadataRows,native);
 const metadataSummary=Object.fromEntries([false,true].map(g=>[g?'native':'webcrypto',Object.fromEntries(['wallMs','scanMs','buildMs'].map(k=>[k,report.metadataRows.filter(r=>r.nativeMetadataHash===g).map(r=>r[k]).sort((a,b)=>a-b)[2]]))]));
 // Cold native publication must be readable by the default implementation.
 store.nativeMetadataHash=true;const other=new StreamEngine(store,'native-metadata-cold');
 const published=await other.buildStream(source,opts);assert(published.published&&published.nativeMetadataHashes>0);
 assert.equal(published.identity,cold.identity);
 store.nativeMetadataHash=false;const repeat=await other.buildStream(source,opts);
 assert(!repeat.published&&repeat.generation===published.generation&&repeat.verifiedObjects===2*size/chunkBytes);
 // Tampering with a stored object must be rejected even with native metadata hashing.
 const key=keys[0],original=await store.read(key),bad=original.slice();bad[0]^=1;
 await store.atomic([key],t=>t.put(key,bad));
 store.nativeMetadataHash=true;
 try{await assert.rejects(()=>engine.buildStream(source,opts),/object integrity failure/)}
 finally{await store.atomic([key],t=>t.put(key,original))}
 report={...report,pass:true,sha256:expected,summary,groupedSummary,metadataSummary};
}catch(e){report={...report,error:String(e),stack:e.stack};process.exitCode=1}
finally{await source?.close();store?.close();await rm(dir,{recursive:true,force:true});await mkdir('next/results',{recursive:true});await writeFile('next/results/native-scan.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))}
