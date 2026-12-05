import {SQLiteStore,StreamEngine} from '../native-sdk.mjs';
import {mkdtemp,rm,mkdir,writeFile,stat} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'next-scale-')),path=join(dir,'scale.sqlite');
const size=50001,budgetBytes=512*1024,opts={chunkBytes:1,budgetBytes,concurrency:16};
const source={size,slice(start,end){return {async arrayBuffer(){const b=new Uint8Array(end-start);for(let i=0;i<b.length;i++)b[i]=(start+i)%251;return b.buffer}}}};
let store,report={pass:false,size,scope:'native disk-backed SQLite; tiny 1-byte chunks stress metadata, not throughput or large-file capacity; cooperative buffers only'};
const t=performance.now();
try{
 store=await SQLiteStore.open(path);let e=new StreamEngine(store,'scale');
 const c=new AbortController();await assert.rejects(()=>e.buildStream(source,{...opts,signal:c.signal,onProgress:r=>{if(r.committed>=4096)c.abort()}}),/AbortError/);
 const pending=await e.inspect();assert.equal(pending.pending.committed,4096);assert.equal(pending.root,null);store.close();store=null;
 store=await SQLiteStore.open(path);e=new StreamEngine(store,'scale');
 const build=await e.buildStream(source,opts);assert.equal(build.initial,4096);assert.equal(build.total,100002);assert.equal(build.digestIndexBytes,0);assert(build.peakManagedBytes<=budgetBytes&&build.published);
 const actual=createHash('sha256');let offset=0;
 await e.visitPublished(budgetBytes,(_,b)=>{assert.equal(b.length,1);assert.equal(b[0],(offset++%251)^165);actual.update(b)});
 assert.equal(offset,size);const oracle=Buffer.alloc(size);for(let i=0;i<size;i++)oracle[i]=(i%251)^165;
 const sha256=actual.digest('hex');assert.equal(sha256,createHash('sha256').update(oracle).digest('hex'));
 const repeat=await e.buildStream(source,opts);assert.equal(repeat.reused,100002);assert.equal(repeat.published,false);assert.equal(repeat.computed,0);
 store.close();store=null;report={...report,pass:true,build,repeat,sha256,dbBytes:(await stat(path)).size,elapsedMs:performance.now()-t};
}catch(e){report={...report,error:String(e),stack:e.stack};process.exitCode=1}
finally{store?.close();await rm(dir,{recursive:true,force:true});await mkdir('next/results',{recursive:true});await writeFile('next/results/stream-scale.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))}
