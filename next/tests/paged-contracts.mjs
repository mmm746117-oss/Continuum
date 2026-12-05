import {PagedGraphEngine,digest,collectGarbage} from '../sdk.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection '+re)}
const groups=130,bytes=32,opts={budgetBytes:65536};
function source(group,which,edit){
 const b=new Uint8Array(bytes);let x=(group+1)*1234567+which*76543;
 for(let j=0;j<bytes;j++){x^=x<<13;x^=x>>>17;x^=x<<5;b[j]=x&255}
 if(edit&&group===3&&which===0)b[0]^=1;
 return b;
}
export function provider(edit=false){
 return {count:groups*5,outputCount:groups,output:i=>i*5+4,async node(i){
  const group=Math.floor(i/5),base=group*5,k=i%5;
  if(k<2){const b=source(group,k,edit);return {kind:'source',bytes,sha256:await digest(b),load(out){out.set(b)}}}
  const deps=k===2?[base,base+1]:k===3?[base]:[base+2,base+3];
  return {kind:'compute',bytes,deps,operator:k===3?'test.invert':'test.add',version:'1',config:'{}',compute(inputs,out){for(let j=0;j<bytes;j++)out[j]=k===3?255-inputs[0][j]:inputs[0][j]+inputs[1][j]}};
 }};
}
async function verify(e){
 let i=0;const r=await e.visitPublished(opts.budgetBytes,(entry,b)=>{
  check(entry.id==='node-'+(i*5+4),'output order');const expected=source(i,1,false);
  check(b.length===bytes&&b.every((v,j)=>v===((expected[j]+255)&255)),'independent byte oracle');i++;
 });
 check(i===groups&&r.peakManagedBytes<=opts.budgetBytes,'output count or budget');
}
export async function pagedSuite(store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const e=new PagedGraphEngine(store,'paged-test'),p=provider(),q=provider(true);
 await run('Indexed branching graph, two output pages and bounded managed buffers',async()=>{
  const r=await e.buildPaged(p,opts);check(r.published&&r.staged===groups*2&&r.computed===groups*3&&r.total===groups*5,JSON.stringify(r));
  check(r.digestIndexBytes===0&&r.residentPlanNodes===0&&r.peakManagedBytes<=opts.budgetBytes);
  await verify(e);return {metrics:r};
 });
 await run('Read-only warm verification and changed graph pruning',async()=>{
  const before=await e.inspect(),r=await e.buildPaged(p,opts);
  check(!r.published&&r.reused===groups*5&&r.verifiedObjects===groups*5&&r.readOnlyWarm);
  check((await e.inspect()).epoch===before.epoch);
  const c=new AbortController();
  await reject(()=>e.buildPaged(q,{...opts,signal:c.signal,onProgress:x=>{if(x.committed===20)c.abort()}}),/AbortError/);
  const paused=await e.inspect();check(paused.root.generation===before.root.generation&&paused.pending.committed===20);
  await verify(e);
  const r2=await new PagedGraphEngine(store,'paged-test').buildPaged(q,opts);
  check(r2.initial===20&&r2.computed===0&&r2.published&&r2.reused===groups*5-20,JSON.stringify(r2));
  await verify(e);return {warm:r,resumed:r2};
 });
 await run('Logical GC retains paged publication and evicts obsolete history',async()=>{
  const g=await collectGarbage(store);check(g.done&&g.deleted>0);
  await verify(e);const r=await e.buildPaged(q,opts);check(!r.published&&r.reused===groups*5);
  return {deleted:g.deleted};
 });
 await run('Invalid topology, budget and output ordering fail before claim',async()=>{
  const x=new PagedGraphEngine(store,'paged-invalid');
  await reject(()=>x.buildPaged({...p,node:async i=>i===2?{kind:'compute',bytes,deps:[2],operator:'test',version:'1',config:'{}',compute(){}}:p.node(i)},opts),/topological/);
  await reject(()=>x.buildPaged(p,{budgetBytes:100}),/managed reservation/);
  await reject(()=>x.buildPaged({...p,output:()=>4},opts),/strictly increasing/);
  check((await x.inspect()).epoch===0);
 });
 await run('Warm graph rejects altered object and action metadata',async()=>{
  const g=(await e.inspect()).root.generation,ent=await store.read('entry:'+g+':2'),ak='act:'+ent.action,old=await store.read(ak);
  await store.atomic([ak],t=>t.put(ak,{...old,bytes:old.bytes+1}));
  try{await reject(()=>e.buildPaged(q,opts),/action cache integrity/)}finally{await store.atomic([ak],t=>t.put(ak,old))}
  const k='obj:'+ent.digest,b=await store.read(k),bad=b.slice();bad[0]^=1;
  await store.atomic([k],t=>t.put(k,bad));
  try{await reject(()=>e.buildPaged(q,opts),/object integrity failure/)}finally{await store.atomic([k],t=>t.put(k,b))}
  check(!(await e.buildPaged(q,opts)).published);
 });
 return rows;
}
