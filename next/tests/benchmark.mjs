import {Continuum,StreamSHA256} from '../../dist/core/index.js';
import {NextEngine} from '../engine.mjs';
import {BrowserStore} from '../idb.mjs';
import {browserPool} from '../pool-browser.mjs';
import {planChunks} from '../chunks.mjs';
const chunk=256*1024,count=128,budgetBytes=32*1048576,rows=[];
const check=(v,m)=>{if(!v)throw Error(m)};
const parts=Array.from({length:count},(_,i)=>{const x=new Uint8Array(chunk);for(let j=0;j<x.length;j++)x[j]=(i*17+j*31+(j>>>8))&255;return x});
const changed=parts.slice();changed[17]=parts[17].slice();changed[17][123]^=1;
const blobs=[new Blob(parts),new Blob(changed)];
function oracle(p){const h=new StreamSHA256();for(const b of p){const out=new Uint8Array(b.length);for(let i=0;i<b.length;i++)out[i]=b[i]^165;h.update(out)}return h.digestHex()}
const hashes=[oracle(parts),oracle(changed)];
const now=()=>performance.now();
try{
 for(let trial=0;trial<3;trial++){
  const arms=['alpha','next-inline','next-workers'];
  for(const arm of [...arms.slice(trial),...arms.slice(0,trial)]){
   let store,pool;
   const name='match-'+trial+'-'+arm+'-'+crypto.randomUUID();
   try{
    if(arm!=='alpha')store=await BrowserStore.open(name);
    if(arm==='next-workers')pool=browserPool(4);
    const engine=arm==='alpha'?new Continuum(name):new NextEngine(store,name);
    for(const [phase,idx] of [['cold',0],['edit',1],['repeat',1]]){
     let t=now();const plan=await planChunks(blobs[idx],{chunkBytes:chunk,budgetBytes,pool});const scanMs=now()-t;
     t=now();const r=await engine.build(plan,{budgetBytes,concurrency:4});const buildMs=now()-t;
     const hash=new StreamSHA256();let bytes=0;t=now();
     await engine.visitPublished(budgetBytes,(_,b)=>{hash.update(b);bytes+=b.length});
     const exportMs=now()-t,sha256=hash.digestHex();
     check(bytes===count*chunk&&sha256===hashes[idx],'incorrect '+arm+' '+phase);
     if(phase==='edit')check(r.computed===1,'edit recomputation mismatch');
     if(phase==='repeat')check(r.computed===0&&!r.published,'repeat mismatch');
     rows.push({trial,arm,phase,bytes,sha256,scanMs,buildMs,exportMs,staged:r.staged,computed:r.computed,reused:r.reused,peakManagedBytes:r.peakManagedBytes,published:r.published,maxConcurrent:r.maxConcurrent??1});
    }
   }finally{await pool?.close();store?.close()}
  }
  // Non-durable direct streaming is an overhead reference, not an equivalent competitor.
  for(const [phase,idx] of [['cold',0],['edit',1],['repeat',1]]){
   const h=new StreamSHA256();let bytes=0;const t=now();
   for(let offset=0;offset<blobs[idx].size;offset+=chunk){const input=new Uint8Array(await blobs[idx].slice(offset,offset+chunk).arrayBuffer()),out=new Uint8Array(input.length);for(let i=0;i<input.length;i++)out[i]=input[i]^165;h.update(out);bytes+=out.length}
   const sha256=h.digestHex();check(sha256===hashes[idx]&&bytes===count*chunk,'direct oracle');
   rows.push({trial,arm:'direct-stream',phase,bytes,sha256,totalMs:now()-t,scope:'no persistence, no recovery, no cache'});
  }
 }
 window.benchmark={pass:true,scope:'desktop Chromium synthetic fixed-size XOR; same source plan and full publication/export verification for durable arms; direct stream non-equivalent',budgetBytes,chunk,count,rows};
}catch(e){window.benchmark={pass:false,error:String(e),stack:e.stack,rows}}
