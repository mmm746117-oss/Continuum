import {WasmExecutor,StreamEngine,NextEngine,planChunks,selectExecution,buildFile} from '../sdk.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const oracle=(name,a,b,mask=165)=>{const out=new Uint8Array(a.length);switch(name){
 case 'copy':out.set(a);break;
 case 'invert':for(let i=0;i<a.length;i++)out[i]=255-a[i];break;
 case 'xor':for(let i=0;i<a.length;i++)out[i]=a[i]^mask;break;
 case 'parity':for(let i=0;i<a.length;i++)out[i]=a[i]&1;break;
 case 'add':for(let i=0;i<a.length;i++)out[i]=(a[i]+b[i])&255;break;
 default:throw Error('bad oracle');
}return out};
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
async function rejects(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection: '+re)}
export async function wasmSuite(moduleBytes,store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const executor=await WasmExecutor.open(moduleBytes,{maxBytes:1024*1024,memoryLimitBytes:16*1048576});
 try{
 await run('All SIMD kernels match independent scalar oracle including odd tails',async()=>{
  let vectors=0;
  for(const n of [1,15,16,17,31,257,65537,1048576]){
   const a=new Uint8Array(n),b=new Uint8Array(n);
   for(let i=0;i<n;i++){a[i]=(i*13+(i>>>8))&255;b[i]=(i*29+71)&255}
   for(const name of ['copy','invert','xor','parity','add']){
    for(const mask of name==='xor'?[0,1,165,255]:[165]){
     const r=await executor.run(name,{mask},name==='add'?[a,b]:[a],n);
     check(equal(r,oracle(name,a,b,mask)),'oracle mismatch '+name+' '+n+' '+mask);vectors++;
    }
   }
  }
  return {vectors,memory:executor.stats()};
 });
 await run('Capacity, cancellation and resident memory limits reject',async()=>{
  const a=new Uint8Array(8),controller=new AbortController();controller.abort();
  await rejects(()=>executor.run('copy',{},[a],8,controller.signal),/AbortError/);
  await rejects(()=>executor.run('copy',{},[a],1048577),/shape mismatch/);
  await rejects(()=>WasmExecutor.open(moduleBytes,{maxBytes:1024,memoryLimitBytes:1}),/resident memory exceeds/);
  check(equal(await executor.run('copy',{},[a],8),a));
 });
 await run('Same action identities across graph, stream and WASM',async()=>{
  const input=new Uint8Array(64*1024+17);for(let i=0;i<input.length;i++)input[i]=(i*7+(i>>>12))&255;
  const opts={chunkBytes:4096,budgetBytes:8*1048576,concurrency:4},blob=new Blob([input]);
  const a=new NextEngine(store,'wasm-graph');const built=await a.build(await planChunks(blob,{...opts,pool:executor}),opts);
  check(built.computed===17&&built.published,'WASM build metrics');
  const b=new StreamEngine(store,'wasm-stream'),r=await b.buildStream(blob,opts);check(r.computed===0&&r.staged===0&&r.reused===34,'cross executor reuse');
  const edited=input.slice();edited[4096+3]^=1;
  const x=await b.buildStream(new Blob([edited]),{...opts,pool:executor});check(x.computed===1&&x.staged===1,'edit metrics');
  let offset=0;await b.visitPublished(opts.budgetBytes,(_,bytes)=>{for(const n of bytes)check(n===(edited[offset++]^165),'incorrect published bytes')});check(offset===edited.length);
  return {built,shared:r,edit:x};
 });
 await run('Deterministic execution policy and explicit mode overrides',async()=>{
  check(selectExecution(100,{chunkBytes:10,residentNodeLimit:20}).mode==='graph');
  check(selectExecution(101,{chunkBytes:10,residentNodeLimit:20}).mode==='stream');
  check(selectExecution(100001,{chunkBytes:1}).mode==='stream');
  check(selectExecution(100,{chunkBytes:10,mode:'stream'}).mode==='stream');
  await rejects(async()=>selectExecution(100001,{chunkBytes:1,mode:'graph'}),/graph node limit/);
  const source=new Blob([new Uint8Array(33).fill(17)]),r=await buildFile(store,'auto-mode',source,{chunkBytes:8,residentNodeLimit:8,budgetBytes:65536,concurrency:2});
  check(r.selection.mode==='stream'&&r.result.mode==='stream-v1'&&r.result.total===10);
 });
 await run('Copy-inclusive kernel microbenchmark (not engine throughput)',async()=>{
  const measurements=[];
  for(const n of [4096,65536,1048576]){
   const a=new Uint8Array(n),b=new Uint8Array(n);for(let i=0;i<n;i++){a[i]=(i*13)&255;b[i]=(i*23)&255}
   const rounds=Math.max(8,Math.floor(8388608/n)),expected=oracle('xor',a,b),js=[],wasm=[];
   for(let t=0;t<5;t++){
    const arms=t%2?['wasm','js']:['js','wasm'];
    for(const arm of arms){
     const start=performance.now();let r;
     for(let k=0;k<rounds;k++)r=arm==='js'?oracle('xor',a,b):await executor.run('xor',{mask:165},[a],n);
     const ms=performance.now()-start;check(equal(r,expected),'benchmark oracle');
     (arm==='js'?js:wasm).push(ms);
    }
   }
   measurements.push({bytes:n,rounds,jsMedianMs:median(js),wasmMedianMs:median(wasm),js,wasm});
  }
  return {measurements,memory:executor.stats(),scope:'single-thread XOR, allocation and input/output copies included; no disk or engine timing'};
 });
 }finally{await executor.close()}
 return rows;
}
