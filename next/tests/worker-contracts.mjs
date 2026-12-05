import {NextEngine,digest} from '../engine.mjs';
import {planChunks} from '../chunks.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
export async function workerSuite(store,pool){
 const rows=[],test=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 await test('Real workers execute independent binary kernels',async()=>{
  const inputs=Array.from({length:4},(_,k)=>new Uint8Array(65536).fill(k+1));
  const r=await Promise.all(inputs.map(x=>pool.run('xor',{mask:165},[x],x.length)));
  check(r.every((x,i)=>x.every(v=>v===((i+1)^165))),'output oracle');
  check(inputs.every((x,i)=>x.length===65536&&x.every(v=>v===i+1)),'input detached or mutated');
  check(pool.stats().peakActive>=2,'no concurrent dispatch');return {pool:pool.stats()};
 });
 await test('Worker and local cache identities agree; one-chunk edit',async()=>{
  const chunk=65536,count=16,parts=Array.from({length:count},(_,i)=>new Uint8Array(chunk).fill(i));
  const e=new NextEngine(store,'worker-build'),options={budgetBytes:8*1048576,concurrency:4};
  const p=await planChunks(new Blob(parts),{chunkBytes:chunk,pool});
  const r=await e.build(p,options);check(r.computed===count&&r.staged===count&&r.maxConcurrent===4,'fresh worker counts: '+JSON.stringify(r));
  const receipt=async edited=>{let index=0;await e.visitPublished(options.budgetBytes,(_,b)=>{const k=index++;for(let i=0;i<b.length;i++)check(b[i]===((edited&&k===3&&i===123?99:k)^165),'byte oracle')});check(index===count,'output count')};
  await receipt(false);
  const local=await planChunks(new Blob(parts),{chunkBytes:chunk});
  // Scratch reservation is part of plan identity, not action identity. Switching executor
  // can publish a new generation, but it must not recompute or reload bytes.
  const warm=await e.build(local,options);check(warm.computed===0&&warm.staged===0&&warm.reused===2*count,'portable cache');
  const edited=parts.map((b,i)=>i===3?b.slice():b);edited[3][123]=99;
  const q=await planChunks(new Blob(edited),{chunkBytes:chunk,pool});
  const er=await e.build(q,options);check(er.computed===1&&er.staged===1&&er.reused===2*count-2,'edit counts');await receipt(true);
  return {fresh:r,localReuse:warm,edit:er,pool:pool.stats()};
 });
 await test('Cancelled and invalid worker requests fail without detaching inputs',async()=>{
  const b=new Uint8Array([1,2,3]),controller=new AbortController();controller.abort();
  try{await pool.run('copy',{},[b],3,controller.signal);throw Error('expected abort')}catch(e){check(e.name==='AbortError','wrong cancellation')}
  try{await pool.run('unknown',{},[b],3);throw Error('expected invalid kernel')}catch(e){check(String(e).includes('unknown kernel'),'wrong failure')}
  const r=await pool.run('copy',{},[b],3);check(await digest(r)===await digest(b),'pool did not recover from operator error');
 });
 return rows;
}
