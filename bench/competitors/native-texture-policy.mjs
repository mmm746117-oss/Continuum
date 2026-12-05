// Deterministic synthetic grayscale texture filtering. Same separable integer
// Gaussian kernel for both arms; output hashes verified by a separate direct pass.
// No claim of crash-equivalence: direct execution has no persistent checkpoints.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,stat,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteStore,NextEngine,digest,collectGarbage} from 'continuum-next-experimental/native';
const W=512,H=512,N=W*H,count=8,radius=24,weights=Int32Array.from({length:2*radius+1},(_,i)=>Math.round(256*Math.exp(-((i-radius)**2)/(2*8**2)))),sum=weights.reduce((a,b)=>a+b,0);
function filter(src,out){
 const temp=new Uint8Array(N);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  let v=0;for(let j=-radius;j<=radius;j++)v+=src[y*W+Math.max(0,Math.min(W-1,x+j))]*weights[j+radius];
  temp[y*W+x]=Math.floor((v+sum/2)/sum);
 }
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  let v=0;for(let j=-radius;j<=radius;j++)v+=temp[Math.max(0,Math.min(H-1,y+j))*W+x]*weights[j+radius];
  out[y*W+x]=Math.floor((v+sum/2)/sum);
 }
}
function texture(i){
 let s=1234567+i*101;
 return Uint8Array.from({length:N},(_,j)=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s+((j%W)>>3)+((j/W)|0))&255});
}
const original=Array.from({length:count},(_,i)=>texture(i)),edit=original.map((b,i)=>i===3?b.slice():b);
for(let y=100;y<132;y++)edit[3].fill(255,y*W+100,y*W+132);
function direct(inputs){const h=createHash('sha256');for(const b of inputs){const out=new Uint8Array(N);filter(b,out);h.update(out)}return h.digest('hex')}
const reference=[direct(original),direct(edit)];assert.notEqual(...reference);
async function plan(inputs){
 const nodes=await Promise.all(inputs.map(async (b,i)=>({kind:'source',id:'in-'+i,bytes:N,sha256:await digest(b),load(out){out.set(b)}})));
 for(let i=0;i<count;i++)nodes.push({kind:'compute',id:'out-'+i,bytes:N,deps:['in-'+i],operator:'texture.gaussian.separable.u8',version:'1',config:JSON.stringify({width:W,height:H,weights:[...weights]}),scratchBytes:N,compute([b],out){filter(b,out)}});
 return {nodes,outputs:inputs.map((_,i)=>'out-'+i)};
}
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const rows=[],storage=[];
const arms=[{id:'portable-c1',concurrency:1},{id:'native-c1',concurrency:1,nativeMetadataHash:true},{id:'native-c4',concurrency:4,nativeMetadataHash:true},{id:'native-c8',concurrency:8,nativeMetadataHash:true},{id:'grouped-c4',concurrency:4,nativeMetadataHash:true,groupedReads:true}];
async function sizes(path){const out={};for(const suffix of ['','-wal','-shm']){try{out[suffix||'db']=(await stat(path+suffix)).size}catch(e){if(e.code!=='ENOENT')throw e;out[suffix||'db']=0}}return {...out,total:Object.values(out).reduce((a,b)=>a+b,0)}}
for(let trial=0;trial<5;trial++){
 const dir=await mkdtemp(join(tmpdir(),'continuum-texture-policy-'));let store;
 try{
  for(const cfg of [...arms.slice(trial),...arms.slice(0,trial)]){
   const arm=cfg.id,path=join(dir,arm+'.sqlite');
   store=await SQLiteStore.open(path,{nativeMetadataHash:!!cfg.nativeMetadataHash,groupedReads:!!cfg.groupedReads});
   assert.equal(store.db.prepare('PRAGMA synchronous').get().synchronous,2);
   assert.equal(store.db.prepare('PRAGMA journal_mode').get().journal_mode,'wal');
   const engine=new NextEngine(store,'texture');
   let commits=0,commitMs=0;
   const atomic=store.atomic.bind(store);
   store.atomic=async(...args)=>{const t=performance.now();try{return await atomic(...args)}finally{commits++;commitMs+=performance.now()-t}};

   for(const [phase,g] of [['cold',0],['warm',0],['edit',1],['warm-edit',1],['revert',0]]){
    commits=0;commitMs=0;
    const inputs=g?edit:original,started=performance.now();let hash,result=null,planMs=0,buildMs=0,exportMs=0;
    if(engine){
     const p=await plan(inputs);planMs=performance.now()-started;const t=performance.now();
     result=await engine.build(p,{budgetBytes:32*1048576,concurrency:cfg.concurrency});buildMs=performance.now()-t;
     const h=createHash('sha256'),v=performance.now();let n=0;
     await engine.visitPublished(32*1048576,(_,b)=>{h.update(b);n++});exportMs=performance.now()-v;assert.equal(n,count);hash=h.digest('hex');
     assert.equal(result.computed,phase==='cold'?count:phase==='edit'?1:0);
    }
    const wallMs=performance.now()-started;assert.equal(hash,reference[g]);
    rows.push({trial,arm,phase,wallMs,planMs,buildMs,exportMs,hash,computed:result?.computed??count,peakManagedBytes:result?.peakManagedBytes??null,commits,commitMs,batches:result.batches,nativeMetadataHashes:result.nativeMetadataHashes});
   }
   if(engine){
    const before=await sizes(path),gc=await collectGarbage(store),afterGc=await sizes(path),compact=store.compact(),afterCompact=await sizes(path);
    assert(gc.done&&compact.checkpointComplete);const h=createHash('sha256');await engine.visitPublished(32*1048576,(_,b)=>h.update(b));assert.equal(h.digest('hex'),reference[0]);
    storage.push({trial,arm,before,afterGc,afterCompact,objectsDeleted:gc.objectsDeleted,compact});
    store.close();store=null;
   }
  }
 }finally{store?.close();await rm(dir,{recursive:true,force:true})}
}
const summary={};for(const {id:arm} of arms)for(const phase of ['cold','warm','edit','warm-edit','revert']){
 const group=rows.filter(r=>r.arm===arm&&r.phase===phase);assert.equal(group.length,5);
 summary[arm+':'+phase]={medianMs:median(group.map(r=>r.wallMs)),computed:group[0].computed,medianCommitMs:median(group.map(r=>r.commitMs)),commits:group[0].commits,batches:group[0].batches,medianPeakManagedBytes:median(group.map(r=>r.peakManagedBytes)),nativeMetadataHashes:group[0].nativeMetadataHashes};
}
assert.equal(rows.length,125);const result={pass:true,scope:'synthetic 8 grayscale 512x512 textures, identical separable Gaussian convolution and output SHA-256, 5 rotated trials, five Continuum configurations, WAL FULL unchanged, same durable verified graph; larger ready windows may replay more work on interruption; atomic calls include pin and read/decision/write time, not pure fsync timing, setup/open excluded from timed phase, source identity scan included, managed budget is not RSS',inputBytes:count*N,reference,rows,storage,summary};
await mkdir('../../next/results',{recursive:true});await writeFile('../../next/results/texture-policy.json',JSON.stringify(result,null,2));
console.log('POLICY SUMMARY',JSON.stringify(summary));console.log('POLICY STORAGE',JSON.stringify(storage.map(({before,afterGc,afterCompact,objectsDeleted})=>({before,afterGc,afterCompact,objectsDeleted}))));
