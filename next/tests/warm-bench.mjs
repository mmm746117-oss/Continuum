import {NextEngine,StreamEngine,planChunks,digest} from '../sdk.mjs';
import {NextEngine as OldGraph} from './warm-baseline/engine.mjs';
import {StreamEngine as OldStream} from './warm-baseline/stream-engine.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
export async function compareWarm(store){
 const rows=[],summary={};
 for(const [caseName,chunkBytes,count] of [['metadata-heavy',1024,1024],['binary-heavy',256*1024,128]]){
  const blob=new Blob(Array.from({length:count},(_,i)=>{
   const b=new Uint8Array(chunkBytes);let x=(i+1)*1234567;
   for(let j=0;j<b.length;j++){x^=x<<13;x^=x>>>17;x^=x<<5;b[j]=x&255}return b;
  }));
  const opts={chunkBytes,budgetBytes:32*1048576,concurrency:4};
  const plan=await planChunks(blob,opts);
  for(const mode of ['graph','stream']){
   const project=caseName+'-'+mode;
   const current=mode==='graph'?new NextEngine(store,project):new StreamEngine(store,project);
   const baseline=mode==='graph'?new OldGraph(store,project):new OldStream(store,project);
   const build=e=>mode==='graph'?e.build(plan,opts):e.buildStream(blob,opts);
   const cold=await build(current);check(cold.published,'cold publication');
   const checkWarm=r=>check(!r.published&&r.computed===0&&r.staged===0&&r.reused===2*count&&r.peakManagedBytes<=opts.budgetBytes,'warm counts or budget');
   checkWarm(await build(baseline));checkWarm(await build(current));
   for(let trial=0;trial<5;trial++){
    for(const arm of trial%2?['optimized','baseline']:['baseline','optimized']){
     const e=arm==='baseline'?baseline:current,before=await e.inspect(),start=performance.now(),r=await build(e),wallMs=performance.now()-start;
     checkWarm(r);const after=await e.inspect();check(after.root.generation===cold.generation,'root changed');
     check(after.epoch-before.epoch===(arm==='baseline'?1:0),'unexpected epoch change');
     rows.push({caseName,mode,arm,trial,wallMs,scanMs:r.scanMs??null,buildMs:r.buildMs??null,verifiedObjects:r.verifiedObjects,verificationBatches:r.verificationBatches,peakManagedBytes:r.peakManagedBytes});
    }
   }
   // Independently compute expected bytes from the original fixture, then
   // compare each actual output chunk; not part of the timed build.
   let offset=0;
   await current.visitPublished(opts.budgetBytes,async(_,out)=>{
    const input=new Uint8Array(await blob.slice(offset,offset+out.length).arrayBuffer());
    check(out.length===chunkBytes&&out.every((x,i)=>x===(input[i]^165)),'output oracle mismatch');
    offset+=out.length;
   });
   check(offset===blob.size,'output length');
   const group=rows.filter(r=>r.caseName===caseName&&r.mode===mode),old=group.filter(r=>r.arm==='baseline'),next=group.filter(r=>r.arm==='optimized');
   summary[caseName+':'+mode]={bytes:blob.size,nodes:count*2,baselineMedianMs:median(old.map(r=>r.wallMs)),optimizedMedianMs:median(next.map(r=>r.wallMs)),baselineVerificationBatches:old[0].verificationBatches,optimizedVerificationBatches:next[0].verificationBatches,baselineVerifiedObjects:old[0].verifiedObjects,optimizedVerifiedObjects:next[0].verifiedObjects};
  }
 }
 return {pass:true,baselineCommit:'26ffde1b8a80708e003c0c1d0fbcae73050bb348',scope:'Five rotated trials per case/mode/arm, same publication and store, full strict checks; graph excludes plan scan, stream includes scan; output oracle outside timed region; no performance threshold',rows,summary};
}
