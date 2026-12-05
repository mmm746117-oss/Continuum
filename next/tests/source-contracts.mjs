import {StreamEngine,createImmutableSource,clearSourceScan,planChunks,NextEngine} from '../sdk.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection')}
export async function sourceSuite(store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const bytes=Uint8Array.from({length:64*1024+17},(_,i)=>(i*31+(i>>>10)*17)&255),expected=bytes.slice(),source=createImmutableSource([bytes]),e=new StreamEngine(store,'snapshot');
 const opts={chunkBytes:1024,budgetBytes:8*1048576,concurrency:4,reuseSourceScan:true};
 bytes.fill(0);
 await run('Owned snapshot copies inputs; repeated identity avoids source read, not CAS verification',async()=>{
  const cold=await e.buildStream(source,opts),warm=await e.buildStream(source,opts);
  check(cold.scannedBytes===source.size&&!cold.sourceScanReused&&warm.scannedBytes===0&&warm.sourceScanReused);
  check(warm.reused===cold.total&&!warm.published&&warm.verifiedObjects===cold.verifiedObjects&&warm.digestIndexBytes===0);
  let offset=0;await e.visitPublished(opts.budgetBytes,(_,b)=>{for(const v of b)check(v===(expected[offset++]^165),'byte oracle')});check(offset===expected.length);
  return {cold,warm};
 });
 await run('Fresh snapshot, layout or kernel invalidates cached identity; default rescans',async()=>{
  const fresh=createImmutableSource([expected]),other=new StreamEngine(store,'snapshot-other');
  const a=await other.buildStream(fresh,opts);check(!a.sourceScanReused&&a.scannedBytes===fresh.size);
  const b=await other.buildStream(fresh,{...opts,params:{mask:3}});check(!b.sourceScanReused&&b.scannedBytes===fresh.size);
  const c=await other.buildStream(fresh,{...opts,params:{mask:3},chunkBytes:2048});check(!c.sourceScanReused);
  const d=await e.buildStream(source,{...opts,reuseSourceScan:false});check(!d.sourceScanReused&&d.scannedBytes===source.size);
  clearSourceScan(source);check(!(await e.buildStream(source,opts)).sourceScanReused);
 });
 await run('Mutable adapters cannot reuse source identities',async()=>{
  let data=expected.slice(),reads=0;const adapter={size:data.length,slice(a,b){return {async arrayBuffer(){reads++;return data.slice(a,b).buffer}}}};
  const m=new StreamEngine(store,'snapshot-adapter');await m.buildStream(adapter,opts);reads=0;
  const warm=await m.buildStream(adapter,opts);check(!warm.sourceScanReused&&warm.scannedBytes===data.length&&reads===Math.ceil(data.length/opts.chunkBytes));
  data[17]^=1;const edit=await m.buildStream(adapter,opts);check(edit.published&&edit.computed===1&&!edit.sourceScanReused);
 });
 await run('Cached scan does not mask corruption or cancellation',async()=>{
  const root=(await e.inspect()).root,entry=await store.read('entry:'+root.generation+':1'),k='obj:'+entry.digest,old=await store.read(k),bad=old.slice();bad[0]^=1;
  await store.atomic([k],t=>t.put(k,bad));
  try{await reject(()=>e.buildStream(source,opts),/object integrity failure/)}finally{await store.atomic([k],t=>t.put(k,old))}
  const c=new AbortController();c.abort();await reject(()=>e.buildStream(source,{...opts,signal:c.signal}),/AbortError/);
  check((await e.buildStream(source,opts)).sourceScanReused);
 });
 await run('Paired strict warm timings with and without source scan reuse',async()=>{
  const size=8*1048576,chunkBytes=256*1024,budgetBytes=32*1048576,parts=[];
  for(let i=0;i<size/chunkBytes;i++){
   const b=new Uint8Array(chunkBytes);let x=(i+1)*1234567;
   for(let j=0;j<b.length;j++){x^=x<<13;x^=x>>>17;x^=x<<5;b[j]=x&255}
   parts.push(b);
  }
  const immutable=createImmutableSource(parts),engine=new StreamEngine(store,'snapshot-timing'),opts={chunkBytes,budgetBytes,concurrency:4};
  const cold=await engine.buildStream(immutable,{...opts,reuseSourceScan:true});check(cold.published);
  const samples=[];
  async function timed(reuseSourceScan,trial){
   const start=performance.now(),r=await engine.buildStream(immutable,{...opts,reuseSourceScan}),wallMs=performance.now()-start;
   check(r.generation===cold.generation&&!r.published&&r.computed===0&&r.reused===64&&r.verifiedObjects===64);
   check(r.scannedBytes===(reuseSourceScan?0:size)&&r.sourceScanReused===reuseSourceScan&&r.peakManagedBytes<=budgetBytes);
   if(trial>=0)samples.push({trial,reuseSourceScan,wallMs,scanMs:r.scanMs,buildMs:r.buildMs,scannedBytes:r.scannedBytes,verifiedObjects:r.verifiedObjects});
  }
  await timed(false,-1);await timed(true,-1);
  for(let trial=0;trial<5;trial++)for(const reuse of trial%2?[true,false]:[false,true])await timed(reuse,trial);
  let i=0;await engine.visitPublished(budgetBytes,(_,b)=>{check(b.length===parts[i].length&&b.every((x,j)=>x===(parts[i][j]^165)),'output oracle');i++});check(i===parts.length);
  const median=(reuse,key)=>samples.filter(x=>x.reuseSourceScan===reuse).map(x=>x[key]).sort((a,b)=>a-b)[2];
  return {inputBytes:size,trials:5,samples,fullScanMedianMs:median(false,'wallMs'),reusedScanMedianMs:median(true,'wallMs'),fullScanPhaseMedianMs:median(false,'scanMs'),reusedScanPhaseMedianMs:median(true,'scanMs'),scope:'same owned snapshot and publication, full strict verification in both arms; excludes snapshot creation and external export; timing not gating'};
 });
 await run('Bounded concurrent scanning preserves identity and ordered progress',async()=>{
  const b=new Uint8Array(19*1024+7);for(let i=0;i<b.length;i++)b[i]=(i*31+(i>>>10)*17)&255;
  let active=0,max=0;
  const source={size:b.length,slice(start,end){return {async arrayBuffer(){active++;max=Math.max(max,active);try{await new Promise(r=>setTimeout(r,0));return b.slice(start,end).buffer}finally{active--}}}}};
  const opts={chunkBytes:1024,budgetBytes:8*1048576,concurrency:4};
  const e=new StreamEngine(store,'parallel-scan'),first=await e.buildStream(source,opts);
  max=0;const progress=[],warm=await e.buildStream(source,{...opts,scanConcurrency:4,onScan:(n,total)=>{check(total===b.length);progress.push(n)}});
  check(first.identity===warm.identity&&first.generation===warm.generation&&!warm.published&&warm.scannedBytes===b.length);
  check(warm.scanMaxConcurrent===4&&warm.scanBatches===5&&max===4&&active===0,'scan parallelism');
  check(progress.length===20&&progress.every((n,i)=>n===Math.min(b.length,(i+1)*1024)),'ordered progress');
  const p=await planChunks(source,{...opts,scanConcurrency:4}),q=await planChunks(source,opts);
  check(p.scan.maxConcurrent===4&&q.scan.maxConcurrent===1);
  const g=new NextEngine(store,'parallel-graph');const a=await g.build(p,opts),z=await g.build(q,opts);check(a.identity===z.identity&&!z.published);
  const cancel=new AbortController();await reject(()=>e.buildStream(source,{...opts,scanConcurrency:4,signal:cancel.signal,onScan:()=>cancel.abort()}),/AbortError/);check(active===0,'unsettled read');
  let inflight=0;const faulty={size:b.length,slice(start,end){return {async arrayBuffer(){inflight++;try{if(start===0)throw Error('injected scan failure');await new Promise(r=>setTimeout(r,1));return b.slice(start,end).buffer}finally{inflight--}}}}};
  await reject(()=>e.buildStream(faulty,{...opts,scanConcurrency:4}),/injected scan failure/);check(inflight===0,'unsettled failure');
  return {scanMaxConcurrent:warm.scanMaxConcurrent,scanBatches:warm.scanBatches};
 });
 return rows;
}
