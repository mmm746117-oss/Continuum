import {NextEngine,StreamEngine,planChunks} from '../sdk.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection')}
export async function warmSuite(store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const b=new Uint8Array(96*1024);for(let i=0;i<b.length;i++)b[i]=(i*31+(i>>>10)*17)&255;
 const blob=new Blob([b]),opts={chunkBytes:1024,budgetBytes:8*1048576,concurrency:1};
 const plan=await planChunks(blob,opts);
 const graph=new NextEngine(store,'warm-graph'),stream=new StreamEngine(store,'warm-stream');
 await graph.build(plan,opts);await stream.buildStream(blob,opts);
 await run('Strict unchanged graph and stream perform zero write transactions',async()=>{
  let writes=0;const proxy={read:k=>store.read(k),readMany:k=>store.readMany(k),atomic(...a){writes++;return store.atomic(...a)}};
  const g=new NextEngine(proxy,'warm-graph'),s=new StreamEngine(proxy,'warm-stream'),oldG=await g.inspect(),oldS=await s.inspect();
  const gr=await g.build(plan,opts),sr=await s.buildStream(blob,opts);
  check(writes===0&&gr.readOnlyWarm&&sr.readOnlyWarm&&!gr.published&&!sr.published);
  check(gr.reused===192&&sr.reused===192&&gr.verifiedObjects===192&&sr.verifiedObjects===192,'strict verification count');
  check((await g.inspect()).epoch===oldG.epoch&&(await s.inspect()).epoch===oldS.epoch,'warm epoch changed');
  check(gr.verificationBatches===2&&gr.peakManagedBytes<=opts.budgetBytes,'bounded verification windows');
  return {writes,graph:gr,stream:sr};
 });
 await run('Read-only warm detects changed epoch and root during verification',async()=>{
  const altered=b.slice();altered[0]^=1;const other=await planChunks(new Blob([altered]),opts);
  let replaced=false;
  const proxy={read:k=>store.read(k),readMany:async keys=>{
   const r=await store.readMany(keys);
   if(!replaced&&keys.some(k=>k.startsWith('obj:'))){replaced=true;await graph.build(other,opts)}
   return r;
  },atomic:(...a)=>store.atomic(...a)};
  await reject(()=>new NextEngine(proxy,'warm-graph').build(plan,opts),/stale root/);
  check(replaced);check(!(await graph.build(other,opts)).published);
 });
 await run('Parallel action verification rejects altered action identity',async()=>{
  const g=(await graph.inspect()).root.generation,key='entry:'+g+':96',old=await store.read(key);
  await store.atomic([key],t=>t.put(key,{...old,action:'0'.repeat(64)}));
  const altered=b.slice();altered[0]^=1;const p=await planChunks(new Blob([altered]),opts);
  try{await reject(()=>graph.build(p,opts),/entry identity mismatch/)}
  finally{await store.atomic([key],t=>t.put(key,old))}
  check(!(await graph.build(p,opts)).published);
 });
 await run('Fused graph verification preserves output order, bytes and bounded reads',async()=>{
  const p=await planChunks(blob,opts),e=new NextEngine(store,'fused-graph');
  await e.build(p,opts);
  let reads=0,offset=0;
  const proxy={read:k=>store.read(k),readMany:async keys=>{reads+=keys.filter(k=>k.startsWith('obj:')).length;return store.readMany(keys)},atomic:(...a)=>store.atomic(...a)};
  const g=new NextEngine(proxy,'fused-graph');
  const r=await g.build(p,{...opts,onVerifiedOutput:(entry,buf)=>{
   check(entry.id===p.outputs[offset/1024],'output order');
   for(let j=0;j<buf.length;j++)check(buf[j]===(b[offset+j]^165),'byte oracle');
   offset+=buf.length;buf.fill(0);
  }});
  check(offset===b.length&&r.visitedUnchanged&&r.visitedOutputs===p.outputs.length&&!r.published);
  check(reads===r.verifiedObjects&&r.peakManagedBytes<=opts.budgetBytes,'extra payload reads or budget');
  check(!(await g.build(p,opts)).published);
  check((await store.scanKeys('pin:')).length===0,'pin leak');
  return {reads,metrics:r};
 });
 await run('Fused visitor failure, cancellation, corruption and unordered plans fail closed',async()=>{
  const e=new NextEngine(store,'fused-graph'),p=await planChunks(blob,opts);
  await reject(()=>e.build(p,{...opts,onVerifiedOutput:()=>{throw Error('visitor failed')}}),/visitor failed/);
  const controller=new AbortController();
  await reject(()=>e.build(p,{...opts,signal:controller.signal,onVerifiedOutput:()=>controller.abort()}),/AbortError/);
  await reject(()=>e.build({...p,outputs:[...p.outputs].reverse()},{...opts,onVerifiedOutput:()=>{}}),/topological order/);
  const g=(await e.inspect()).root.generation,entry=await store.read('entry:'+g+':0'),key='obj:'+entry.digest,old=await store.read(key),bad=old.slice();bad[0]^=1;
  await store.atomic([key],t=>t.put(key,bad));
  try{await reject(()=>e.build(p,{...opts,onVerifiedOutput:()=>{}}),/object integrity failure/)}
  finally{await store.atomic([key],t=>t.put(key,old))}
  check((await store.scanKeys('pin:')).length===0,'pin leak');
  check(!(await e.build(p,opts)).published);
 });
 return rows;
}
