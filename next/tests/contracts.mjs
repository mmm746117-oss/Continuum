import {buildAndWriteGraph} from '../sdk.mjs';
import {NextEngine,digest} from '../engine.mjs';
const assert=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function rejects(fn,pattern){try{await fn()}catch(e){assert(pattern.test(String(e)),String(e));return}throw Error('expected rejection '+pattern)}
const options={budgetBytes:65536,concurrency:4};
export async function sample(edited=false){
 const a=new Uint8Array(8).fill(edited?3:1),b=new Uint8Array(8).fill(2);
 const source=async(id,x)=>({kind:'source',id,bytes:x.length,sha256:await digest(x),load(out){out.set(x)}});
 const op=(id,deps,operator,compute)=>({kind:'compute',id,bytes:8,deps,operator,version:'1',config:'{}',compute});
 return {nodes:[await source('a',a),await source('b',b),op('parity',['a'],'parity',async([x],out)=>{for(let i=0;i<8;i++)out[i]=x[i]&1}),op('double',['b'],'double',([x],out)=>{for(let i=0;i<8;i++)out[i]=x[i]*2}),op('combine',['parity','double'],'sum',([x,y],out)=>{for(let i=0;i<8;i++)out[i]=x[i]+y[i]})],outputs:['combine']};
}
async function output(e){const got=[];await e.visitPublished(65536,(_,b)=>got.push(...b));return got}
export async function suite(store){
 const rows=[],run=async(label,fn)=>{try{const details=await fn();rows.push({label,pass:true,...(details??{})})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const c=new NextEngine(store,'project'),p=await sample(),q=await sample(true);
 await run('Atomic backend rollback and declared-key restriction',async()=>{
  await rejects(()=>store.atomic(['probe'],t=>{t.put('probe',{value:1});throw Error('deliberate abort')}),/deliberate abort/);
  assert(await store.read('probe')===null);await rejects(()=>store.atomic(['probe'],t=>t.get('other')),/undeclared read/);
 });
 await run('Fresh graph and bounded ready batches',async()=>{
  const r=await c.build(p,options);assert(r.staged===2&&r.computed===3&&r.maxConcurrent===2&&r.batches===3&&r.published,JSON.stringify(r));assert(r.peakManagedBytes<=options.budgetBytes);
  assert((await output(c)).join()==='5,5,5,5,5,5,5,5');return {metrics:r};
 });
 await run('Actual-output change pruning',async()=>{
  const r=await c.build(q,options);assert(r.staged===1&&r.computed===1&&r.reused===3,JSON.stringify(r));assert((await output(c)).every(x=>x===5));return {metrics:r};
 });
 await run('Historical reversion and cross-project CAS',async()=>{
  const r=await c.build(p,options),other=new NextEngine(store,'other'),x=await other.build(q,options);
  assert(r.computed===0&&r.staged===0&&r.reused===5&&r.published);assert(x.computed===0&&x.staged===0&&x.reused===5&&x.published);assert((await output(other)).every(x=>x===5));
 });
 await run('Warm repeat and immutable old publication during edit',async()=>{
  const warm=await c.build(p,options);assert(!warm.published&&warm.reused===5&&warm.computed===0);
  const before=(await c.inspect()).root;const controller=new AbortController();
  await rejects(()=>c.build(q,{...options,signal:controller.signal,onProgress:r=>{if(r.committed===2)controller.abort()}}),/AbortError/);
  const s=await c.inspect();assert(s.root.generation===before.generation&&s.pending.committed===2);assert((await output(c)).every(x=>x===5));
  const r=await c.build(q,options);assert(r.initial===2&&r.published&&r.reused===3);
  const root=(await c.inspect()).root,ek='entry:'+root.generation+':4',entry=await store.read(ek);
  let reads=0,settled=0,visited=0;
  const wrapped={read:k=>store.read(k),atomic:(...a)=>store.atomic(...a),async readMany(keys){
   if(keys.some(k=>k.startsWith('obj:'))){reads++;await new Promise(r=>setTimeout(r,10));try{return await store.readMany(keys)}finally{settled++}}
   return store.readMany(keys);
  }};
  const overlap=new NextEngine(wrapped,'project');
  const w=await overlap.build(q,{...options,overlapVerification:true,onVerifiedOutput(_,b){assert(b.every(v=>v===5));visited++;b.fill(0)}});
  assert(w.visitedUnchanged&&visited===1&&w.overlappedVerificationBatches>0&&w.peakManagedBytes<=options.budgetBytes);
  assert(reads===settled&&reads>0);
  await store.atomic([ek],t=>t.put(ek,{...entry,action:'0'.repeat(64)}));
  reads=settled=0;visited=0;
  try{await rejects(()=>overlap.build(q,{...options,overlapVerification:true,onVerifiedOutput(){visited++}}),/entry identity mismatch/);
   assert(reads===settled&&reads>0&&visited===0,'failed overlapping checks must drain before returning');
  }finally{await store.atomic([ek],t=>t.put(ek,entry))}
  assert((await store.scanKeys('pin:',null,128)).length===0,'reader pin leaked');
  assert((await output(c)).every(x=>x===5));
  // The resident engine must reject a corrupt action record even if every
  // entry and payload still has the correct digest.
  const ak='act:'+entry.action,record=await store.read(ak);
  assert(record?.digest===entry.digest);
  for(const corrupt of [null,{...record,bytes:record.bytes+1}]){
   await store.atomic([ak],t=>corrupt===null?t.remove(ak):t.put(ak,corrupt));
   try{
    let called=0;
    await rejects(()=>c.build(q,{...options,onVerifiedOutput(){called++}}),/action cache integrity failure/);
    assert(called===0&&!(await store.scanKeys('pin:',null,128)).length);
   }finally{await store.atomic([ak],t=>t.put(ak,record))}
  }
  assert(!(await c.build(q,options)).published);
  const current=(await c.inspect()).root;
  let delivered=0;
  await rejects(()=>c.visitPublished(65536,()=>{delivered++},undefined,{expectedGeneration:'wrong-generation'}),/published generation changed/);
  await rejects(()=>c.visitPublished(65536,()=>{delivered++},undefined,{expectedIdentity:'0'.repeat(64)}),/published identity changed/);
  assert(delivered===0&&!(await store.scanKeys('pin:',null,128)).length,'mismatched publication must never deliver bytes or leak pin');
  const receipt=await c.visitPublished(65536,(_,b)=>{assert(b.every(x=>x===5));delivered++},undefined,{expectedGeneration:current.generation,expectedIdentity:current.identity});
  assert(delivered===1&&receipt.generation===current.generation&&receipt.identity===current.identity);
  await rejects(()=>overlap.build(q,{...options,overlapVerification:1}),/invalid overlapVerification/);
  const simple=new NextEngine(store,'simple-delivery');
  const p2=await sample();p2.outputs=['parity','combine'];
  const received=[];
  const sink=(b,e)=>{received.push({id:e.id,bytes:[...b]});b.fill(0)};
  const cold=await buildAndWriteGraph(simple,p2,sink,options);
  assert(cold.build.published&&!cold.receipt.fused&&cold.receipt.chunks===2);
  const expected=JSON.stringify(received);received.length=0;
  const warm2=await buildAndWriteGraph(simple,p2,sink,options);
  assert(!warm2.build.published&&warm2.receipt.fused&&JSON.stringify(received)===expected);
  p2.outputs.reverse();received.length=0;
  await buildAndWriteGraph(simple,p2,sink,options);received.length=0;
  const reversed=await buildAndWriteGraph(simple,p2,sink,options);
  assert(!reversed.receipt.fused&&received.map(v=>v.id).join()==='combine,parity');
  await rejects(()=>buildAndWriteGraph(simple,p2,sink,{...options,batchSize:0}),/invalid export limits/);
  await rejects(()=>buildAndWriteGraph(simple,p2,()=>{throw Error('sink rejected')},options),/sink rejected/);
  assert(!(await store.scanKeys('pin:',null,128)).length);
  return {overlap:w,oneCallDelivery:{cold:cold.receipt,warm:warm2.receipt,reordered:reversed.receipt}};

 });
 await run('Fenced competing writer and recovery',async()=>{
  const first=new NextEngine(store,'race'),second=new NextEngine(store,'race');let replacement;
  await rejects(()=>first.build(p,{...options,onProgress:async r=>{if(r.committed===2&&!replacement)replacement=await second.build(p,options)}}),/stale writer/);
  assert(replacement?.initial===2&&replacement.published);assert((await output(first)).every(x=>x===5));
 });
 await run('Failed batch commits neither frontier nor objects',async()=>{
  const x=new Uint8Array(8).fill(71),y=new Uint8Array(8).fill(72),dx=await digest(x),dy=await digest(y);
  const bad={nodes:[{kind:'source',id:'x',bytes:8,sha256:dx,load(out){out.set(x)}},{kind:'source',id:'y',bytes:8,sha256:dy,load(out){out.fill(0)}}],outputs:['x']};
  const e=new NextEngine(store,'bad');await rejects(()=>e.build(bad,options),/source digest mismatch/);
  assert((await e.inspect()).pending.committed===0);assert(await store.read('obj:'+dx)===null);
  const correct={...bad,nodes:[bad.nodes[0],{...bad.nodes[1],load(out){out.set(y)}}]};
  assert((await e.build(correct,options)).published);
  // Exercise failed commit and lost acknowledgement separately. The adapter
  // throws inside the real transaction or after it has durably committed.
  const receipts=[];
  for(const [i,afterCommit] of [false,true].entries()){
   const project='storage-fault-'+i,key='project:'+project;
   const mk=async(id,v)=>{const b=new Uint8Array(8).fill(v);return {kind:'source',id,bytes:b.length,sha256:await digest(b),load(out){out.set(b)}}};
   const base={nodes:[await mk('a',101+i)],outputs:['a']};
   const edit={nodes:[await mk('a',111+i),await mk('b',121+i)],outputs:['a','b']};
   const normal=new NextEngine(store,project),first=await normal.build(base,options);
   let armed=true;
   const wrapped={read:k=>store.read(k),readMany:k=>store.readMany(k),async atomic(keys,fn,opts){
    if(armed&&keys.includes(key)&&keys.some(k=>k.startsWith('entry:'))){
     armed=false;
     if(afterCommit){await store.atomic(keys,fn,opts);throw Error('injected lost acknowledgement')}
     return store.atomic(keys,t=>{fn(t);throw Error('injected storage rollback')},opts);
    }
    return store.atomic(keys,fn,opts);
   }};
   const faulty=new NextEngine(wrapped,project);
   await rejects(()=>faulty.build(edit,{...options,concurrency:1}),/injected (lost acknowledgement|storage rollback)/);
   const s=await normal.inspect();
   assert(!armed&&s.root.generation===first.generation&&s.pending.committed===(afterCommit?1:0));
   assert((await output(normal)).every(x=>x===101+i));
   assert((await store.read('obj:'+edit.nodes[0].sha256)!==null)===afterCommit);
   const resumed=await normal.build(edit,{...options,concurrency:1});
   assert(resumed.published&&resumed.initial===(afterCommit?1:0));
   assert((await output(normal)).join()===Array(8).fill(111+i).concat(Array(8).fill(121+i)).join());
   let failRead=true,visits=0;
   const readFault=new NextEngine({read:k=>store.read(k),atomic:(...args)=>store.atomic(...args),readMany(keys){
    if(failRead&&keys.some(k=>k.startsWith('obj:'))){failRead=false;throw Error('injected storage read failure')}
    return store.readMany(keys);
   }},project);
   await rejects(()=>readFault.build(edit,{...options,onVerifiedOutput(){visits++}}),/injected storage read failure/);
   assert(!failRead&&visits===0&&!(await store.scanKeys('pin:',null,128)).length);
   assert((await readFault.build(edit,{...options,onVerifiedOutput(){visits++}})).visitedUnchanged&&visits===2);
   receipts.push({afterCommit,initial:resumed.initial});
  }
  return {storageFaultReceipts:receipts};
 });
 await run('Budget rejection before claiming and concurrency constrained',async()=>{
  const e=new NextEngine(store,'budget');await rejects(()=>e.build(p,{budgetBytes:100,concurrency:4}),/managed reservation/);
  assert((await e.inspect()).epoch===0);
  const r=await e.build(p,{budgetBytes:9000,concurrency:4});assert(r.maxConcurrent===1&&r.peakManagedBytes<=9000);
 });
 await run('Different pending identity requires explicit discard',async()=>{
  const e=new NextEngine(store,'discard'),controller=new AbortController();
  await rejects(()=>e.build(p,{...options,signal:controller.signal,onProgress:()=>controller.abort()}),/AbortError/);
  const old=await e.inspect();await rejects(()=>e.build(q,options),/different pending plan/);
  assert(await e.discardPending(old.pending.identity));assert((await e.build(q,options)).published);
 });
 await run('Corruption fails closed on warm verification and export',async()=>{
  const bytes=new Uint8Array(8).fill(93),d=await digest(bytes),e=new NextEngine(store,'corrupt');
  const plan={nodes:[{kind:'source',id:'a',bytes:8,sha256:d,load(out){out.set(bytes)}}],outputs:['a']};
  await e.build(plan,options);await store.atomic(['obj:'+d],t=>t.put('obj:'+d,new Uint8Array(8)));
  await rejects(()=>e.build(plan,options),/object integrity failure/);
  await rejects(()=>output(e),/object integrity failure/);
 });
 return rows;
}
