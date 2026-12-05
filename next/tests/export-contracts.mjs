import {NextEngine,digest} from '../engine.mjs';
import {sameBytes} from '../store.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection')}
export async function exportSuite(store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const n=97,bytes=4099,budget=8*1048576;
 const nodes=[];
 for(let i=0;i<n;i++){
  const b=Uint8Array.from({length:bytes},(_,j)=>(i%11+j*31)&255);
  nodes.push({kind:'source',id:'out-'+i,bytes,sha256:await digest(b),load(out){out.set(b)}});
 }
 const e=new NextEngine(store,'export-suite');
 await e.build({nodes,outputs:nodes.map(n=>n.id).reverse()},{budgetBytes:budget,concurrency:4});
 const read=async(batchSize,budgetBytes=budget,mutate=false,signal)=>{
  let index=n-1;
  const r=await e.visitPublished(budgetBytes,(entry,b)=>{
   check(entry.id==='out-'+index&&b.every((v,j)=>v===((index%11+j*31)&255)),'incorrect export order/bytes');
   index--;if(mutate)b.fill(0);
  },signal,{batchSize});
  check(index===-1,'output count');check(r.peakManagedBytes<=budgetBytes,'export reservation');return r;
 };
 await run('Batched reads preserve order and reduce storage round trips',async()=>{
  const serial=await read(1),batched=await read(32,budget,true);
  check(serial.readBatches===2*n&&batched.readBatches<=8,'unexpected read counts');
  check(batched.verifiedObjects<serial.verifiedObjects,'duplicate digest not reused');
  return {serial,batched};
 });
 await run('Tiny managed budget splits payload batches safely',async()=>{
  const limit=6*bytes+8192,r=await read(32,limit);
  check(r.readBatches===n+Math.ceil(n/32),'payload window split');
  await reject(()=>read(32,limit-1),/invalid output\/reservation/);
  return {limit,readBatches:r.readBatches,peakManagedBytes:r.peakManagedBytes};
 });
 await run('Corrupt object and cancellation fail closed, release pin',async()=>{
  const k='obj:'+nodes[0].sha256,old=await store.read(k),bad=old.slice();bad[0]^=1;
  await store.atomic([k],t=>t.put(k,bad));
  try{await reject(()=>read(32),/object integrity failure/)}finally{await store.atomic([k],t=>t.put(k,old))}
  const c=new AbortController();let visited=0;
  await reject(()=>e.visitPublished(budget,()=>{visited++;c.abort()},c.signal),/AbortError/);
  check(visited===1&&(await store.scanKeys('pin:')).length===0,'pin or cancellation');
  await read(32);
 });
 await run('Wordwise equality handles alignment, tails and different lengths',async()=>{
  for(let len=0;len<40;len++)for(let a=0;a<4;a++)for(let b=0;b<4;b++){
   const x=new Uint8Array(len+a).subarray(a),y=new Uint8Array(len+b).subarray(b);x.fill(251);y.fill(251);
   check(sameBytes(x,y),'equal rejected');
   if(len){y[len-1]^=1;check(!sameBytes(x,y),'tail mismatch accepted');y[len-1]^=1;y[0]^=1;check(!sameBytes(x,y),'head mismatch accepted')}
  }
  check(!sameBytes(new Uint8Array(2),new Uint8Array(3)),'length mismatch');
 });
 await run('Matched 16 MiB export timing, serial versus bounded batches',async()=>{
  const count=64,size=256*1024,budgetBytes=32*1048576,nodes=[];
  function fixture(i){
   const b=new Uint8Array(size);let seed=(i+1)*1234567;
   for(let j=0;j<b.length;j++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;b[j]=seed&255}
   return b;
  }
  for(let i=0;i<count;i++)nodes.push({kind:'source',id:'file-'+i,bytes:size,sha256:await digest(fixture(i)),load(out){out.set(fixture(i))}});
  const engine=new NextEngine(store,'export-timing');await engine.build({nodes,outputs:nodes.map(x=>x.id)},{budgetBytes,concurrency:4});
  const timed=async batchSize=>{
   let i=0;const start=performance.now();
   const r=await engine.visitPublished(budgetBytes,(e,b)=>{check(e.id==='file-'+i&&e.digest===nodes[i].sha256&&b.length===size,'export receipt mismatch');i++},undefined,{batchSize});
   check(i===count&&r.peakManagedBytes<=budgetBytes,'export benchmark budget/count');
   return {ms:performance.now()-start,readBatches:r.readBatches,verifiedObjects:r.verifiedObjects,peakManagedBytes:r.peakManagedBytes};
  };
  // Warm both paths, then rotate execution order. All samples verify full payload hashes.
  await timed(1);await timed(32);
  const serial=[],batched=[];
  for(let i=0;i<5;i++)for(const s of i%2?[32,1]:[1,32])(s===1?serial:batched).push(await timed(s));
  check(serial.every(x=>x.readBatches===128&&x.verifiedObjects===64)&&batched.every(x=>x.readBatches===6&&x.verifiedObjects===64),'read-count regression');
  let i=0;await engine.visitPublished(budgetBytes,(_,b)=>{check(sameBytes(b,fixture(i++)),'full export oracle')});
  check(i===count,'full export count');
  const median=xs=>xs.map(x=>x.ms).sort((a,b)=>a-b)[2];
  return {inputBytes:count*size,serial,batched,serialMedianMs:median(serial),batchedMedianMs:median(batched),scope:'same pinned generation, full SHA256 verification, warm storage, no external file write; batchSize=1 versus 32; timing non-gating'};
 });
 return rows;
}
