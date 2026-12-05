import {SQLiteStore,StreamEngine,openFileSource,exportFile,buildAndExportStream} from '../native-sdk.mjs';
import {mkdtemp,rm,mkdir,writeFile,open,unlink} from 'node:fs/promises';import {createHash} from 'node:crypto';import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'continuum-fused-')),size=64*1048576,chunkBytes=256*1024;
const opts={chunkBytes,budgetBytes:32*1048576,concurrency:4};
let store,source,report={pass:false,bytes:size,trials:5,rows:[],scope:'same native disk SQLite publication; separate strict build+atomic export vs fused strict warm export, real fsync/link, independent SHA256 output oracle outside timings'};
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
 const engine=new StreamEngine(store,'fused-timing'),cold=await engine.buildStream(source,opts);assert(cold.published);
 const timed=async(arm,trial,record=true)=>{
  const dst=join(dir,'output.bin');const start=performance.now();let build,receipt;
  if(arm==='separate'){
   build=await engine.buildStream(source,opts);
   receipt=await exportFile(engine,dst,{...opts,expectedGeneration:build.generation});
  }else ({build,receipt}=await buildAndExportStream(engine,source,dst,opts));
  const wallMs=performance.now()-start;
  assert(!build.published&&build.computed===0&&build.reused===2*size/chunkBytes&&build.generation===cold.generation);
  assert.equal(receipt.sha256,expected);assert.equal(receipt.bytes,size);
  if(arm==='fused')assert(receipt.fused&&receipt.additionalPayloadReads===0&&build.visitedUnchanged);
  else assert.equal(receipt.verifiedObjects,size/chunkBytes);
  const actual=createHash('sha256');let bytes=0;
  for await(const b of createReadStream(dst)){actual.update(b);bytes+=b.length}
  assert.equal(bytes,size);assert.equal(actual.digest('hex'),expected);await unlink(dst);
  if(record)report.rows.push({arm,trial,wallMs,scanMs:build.scanMs,buildMs:build.buildMs,additionalVerifiedObjects:arm==='fused'?0:receipt.verifiedObjects,sha256:receipt.sha256});
 };
 await timed('separate',-1,false);await timed('fused',-1,false);
 for(let i=0;i<5;i++)for(const arm of i%2?['fused','separate']:['separate','fused'])await timed(arm,i);
 const median=arm=>report.rows.filter(r=>r.arm===arm).map(r=>r.wallMs).sort((a,b)=>a-b)[2];
 report={...report,pass:true,sha256:expected,separateMedianMs:median('separate'),fusedMedianMs:median('fused')};
}catch(e){report={...report,error:String(e),stack:e.stack};process.exitCode=1}
finally{await source?.close();store?.close();await rm(dir,{recursive:true,force:true});await mkdir('next/results',{recursive:true});await writeFile('next/results/fused-warm.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))}
