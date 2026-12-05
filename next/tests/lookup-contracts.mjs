import {NextEngine,digest} from '../engine.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
async function reject(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection')}
export async function lookupSuite(store){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 const source=async(i)=>{const b=new Uint8Array(8192).fill(i+17);return {kind:'source',id:'in-'+i,bytes:b.length,sha256:await digest(b),load(out){out.set(b)}}};
 const sources=await Promise.all(Array.from({length:16},(_,i)=>source(i)));
 const outputs=sources.map((s,i)=>({kind:'compute',id:'out-'+i,bytes:s.bytes,deps:[s.id],operator:'lookup-test-xor',version:'1',config:'165',compute([b],out){for(let j=0;j<b.length;j++)out[j]=b[j]^165}}));
 const plan={nodes:[...sources,...outputs],outputs:outputs.map(x=>x.id)},opts={budgetBytes:8*1048576,concurrency:4};
 const engine=new NextEngine(store,'lookup');
 await run('Ready window groups source, action and dependency reads',async()=>{
  const r=await engine.build(plan,opts);check(r.staged===16&&r.computed===16&&r.batches===8&&r.lookupBatches===12,JSON.stringify(r));
  let i=0;await engine.visitPublished(opts.budgetBytes,(_,b)=>{check(b.every(v=>v===((i+17)^165)));i++});check(i===16);
  const same=new NextEngine(store,'lookup-reuse'),reuse=await same.build(plan,opts);
  check(reuse.computed===0&&reuse.staged===0&&reuse.reused===32&&reuse.lookupBatches===12);
  return {fresh:r,reuse};
 });
 await run('Shared dependency buffers are isolated between callbacks',async()=>{
  const s=await source(89),a={kind:'compute',id:'a',bytes:s.bytes,deps:[s.id],operator:'lookup-mutating-test',version:'1',config:'a',compute([b],out){b.fill(0);out.fill(42)}};
  const b={...a,id:'b',config:'b',compute([input],out){check(input.every(v=>v===106),'shared buffer mutated');out.set(input)}};
  const c=new NextEngine(store,'lookup-isolation');const r=await c.build({nodes:[s,a,b],outputs:['a','b']},opts);check(r.computed===2);
  let i=0;await c.visitPublished(opts.budgetBytes,(_,v)=>{check(v.every(x=>x===(i===0?42:106)));i++});
  check(i===2);
 });
 await run('Corrupt cached source rejected before commit',async()=>{
  const k='obj:'+sources[0].sha256,old=await store.read(k),bad=old.slice();bad[0]^=1;
  const c=new NextEngine(store,'lookup-corruption');await store.atomic([k],t=>t.put(k,bad));
  try{await reject(()=>c.build(plan,opts),/object integrity failure/);check((await c.inspect()).pending.committed===0)}
  finally{await store.atomic([k],t=>t.put(k,old))}
  check((await c.build(plan,opts)).published);
 });
 return rows;
}
