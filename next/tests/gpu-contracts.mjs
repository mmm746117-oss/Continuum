import {GpuExecutor,BrowserStore,StreamEngine,NextEngine,planChunks} from '../browser-sdk.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const expected=(name,a,b,mask=165)=>Uint8Array.from(a,(x,i)=>name==='copy'?x:name==='invert'?255-x:name==='xor'?x^mask:name==='parity'?x&1:(x+b[i])&255);
async function rejects(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection: '+re)}
export async function gpuSuite(){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const adapter=await navigator.gpu?.requestAdapter();check(adapter,'required WebGPU adapter unavailable');
 const info=adapter.info;const deviceInfo=info?{vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description,isFallbackAdapter:info.isFallbackAdapter}:null;
 const executor=await GpuExecutor.open({adapter,maxBytes:1024*1024,deviceLimitBytes:8*1048576}),store=await BrowserStore.open('gpu-'+crypto.randomUUID());
 try{
 await run('Actual WGSL byte kernels, tail padding and lane carry',async()=>{
  let vectors=0;
  for(const n of [1,3,4,5,15,16,17,255,257,65537,1048576]){
   const a=Uint8Array.from({length:n},(_,i)=>(i*17+253)&255),b=Uint8Array.from({length:n},(_,i)=>(i*31+251)&255);
   for(const name of ['copy','invert','xor','parity','add']){
    for(const mask of name==='xor'?[0,1,165,255]:[165]){
     const actual=await executor.run(name,{mask},name==='add'?[a,b]:[a],n);
     check(equal(actual,expected(name,a,b,mask)),'GPU mismatch '+name+' '+n);vectors++;
    }
   }
  }
  return {vectors,deviceInfo,stats:executor.stats()};
 });
 await run('Fixed device budget, queue cancellation and input shape',async()=>{
  await rejects(()=>GpuExecutor.open({adapter,maxBytes:1024,deviceLimitBytes:1}),/resident buffer budget/);
  const a=new Uint8Array(257).fill(91),c=new AbortController();
  const first=executor.run('xor',{mask:165},[a],a.length),second=executor.run('copy',{},[a],a.length,c.signal);
  c.abort();await rejects(()=>second,/AbortError/);check(equal(await first,expected('xor',a)));
  await rejects(()=>executor.run('copy',{},[a],a.length+1),/shape mismatch/);
 });
 await run('GPU streaming publication and CPU cache reuse',async()=>{
  const a=Uint8Array.from({length:65536+17},(_,i)=>(i*17+(i>>>12))&255),blob=new Blob([a]),opts={chunkBytes:4096,budgetBytes:8*1048576,concurrency:4};
  const e=new StreamEngine(store,'gpu-stream'),r=await e.buildStream(blob,{...opts,pool:executor});check(r.published&&r.computed===17);
  const c=new NextEngine(store,'cpu-graph'),cr=await c.build(await planChunks(blob,opts),opts);check(cr.computed===0&&cr.reused===34);
  let offset=0;await e.visitPublished(opts.budgetBytes,(_,b)=>{for(const x of b)check(x===(a[offset++]^165),'GPU output oracle')});check(offset===a.length);
  const changed=a.slice();changed[4096+3]^=1;const edit=await e.buildStream(new Blob([changed]),{...opts,pool:executor});check(edit.computed===1&&edit.staged===1);
  return {first:r,shared:cr,edit};
 });
 await run('Transfer-inclusive GPU microbenchmark',async()=>{
  const measurements=[];
  for(const n of [4096,65536,1048576]){
   const a=new Uint8Array(n).fill(173),want=expected('xor',a),rounds=16,js=[],gpu=[];
   for(let t=0;t<3;t++){
    for(const arm of t%2?['gpu','js']:['js','gpu']){
     const start=performance.now();let r;
     for(let j=0;j<rounds;j++)r=arm==='gpu'?await executor.run('xor',{mask:165},[a],n):expected('xor',a);
     check(equal(r,want));(arm==='gpu'?gpu:js).push(performance.now()-start);
    }
   }
   measurements.push({bytes:n,rounds,js,gpu});
  }
  return {measurements,scope:'headless software WebGPU, upload/compute/readback, no physical GPU speed claim'};
 });
 }finally{await executor.close();store.close()}
 return rows;
}
