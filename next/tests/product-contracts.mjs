import {AdaptiveExecutor,NextEngine,planAssetPack,planChunks} from '../sdk.mjs';
import {assets} from './asset-fixture.mjs';
const check=(v,m='assertion failed')=>{if(!v)throw Error(m)};
const opts={budgetBytes:16*1048576,chunkBytes:4096,concurrency:4};
async function rejects(fn,re){try{await fn()}catch(e){check(re.test(String(e)),String(e));return}throw Error('expected rejection: '+re)}
async function verifyAsset(engine,plan){
 let size=0;await engine.visitPublished(opts.budgetBytes,(_,b)=>{size+=b.length});check(size===plan.zipBytes,'archive size mismatch');
}
export async function productSuite(store,pool,save){
 const rows=[],run=async(label,fn)=>{try{rows.push({label,pass:true,...await fn()})}catch(e){rows.push({label,pass:false,error:String(e),stack:e.stack})}};
 await run('Calibrated real worker and corrupt-candidate rejection',async()=>{
  const broken={async run(name,params,inputs,n){return new Uint8Array(n)}};
  const a=await AdaptiveExecutor.calibrate({candidates:[{id:'worker',executor:pool,maxBytes:65536},{id:'bad',executor:broken,maxBytes:65536}],sizes:[4096,65536],minSampleMs:5,maxRounds:16});
  try{
   const stats=a.stats();check(stats.calibration.length===2&&stats.calibration.every(r=>r.measurements.find(m=>m.id==='bad').failure&&r.selected!=='bad'),'bad candidate selected');
   const input=new Uint8Array(4096).fill(173),out=await a.run('xor',{mask:165},[input],input.length);
   check(out.every(v=>v===(173^165)),'adaptive oracle');
   const small=new Uint8Array([1,2,3]);check((await a.run('copy',{},[small],3)).every((v,i)=>v===small[i]),'unknown route fallback');
   const e=new NextEngine(store,'adaptive'),p=await planChunks(new Blob([input]),{...opts,pool:a}),r=await e.build(p,opts);check(r.computed===1);
   const local=await e.build(await planChunks(new Blob([input]),opts),opts);check(local.computed===0&&local.reused===2);
   return {calibration:stats.calibration,counts:a.stats().counts};
  }finally{await a.close()}
 });
 await run('Calibration budget and cancellation gates',async()=>{
  await rejects(()=>AdaptiveExecutor.calibrate({sizes:[65536],budgetBytes:1024}),/reservation rejected/);
  const c=new AbortController();c.abort();await rejects(()=>AdaptiveExecutor.calibrate({signal:c.signal}),/AbortError/);
 });
 const e=new NextEngine(store,'audio-pack');let p,q,old;
 await run('100-track audio asset pack with deterministic sorted paths',async()=>{
  p=await planAssetPack(assets(),opts);check(p.assets.length===202&&p.peakScanManagedBytes<=opts.budgetBytes);
  const r=await e.build(p.plan,opts);check(r.published&&r.computed===0&&r.total===p.plan.nodes.length);
  old=r.generation;await verifyAsset(e,p);await save?.('base.zip',e);
  const reverse=await planAssetPack(assets().reverse(),opts);const repeat=await e.build(reverse.plan,opts);
  check(!repeat.published&&repeat.reused===r.total);return {cold:r,zipBytes:p.zipBytes,assetCount:p.assets.length};
 });
 await run('One lyric edit interrupted and resumed with prior archive intact',async()=>{
  q=await planAssetPack(assets(true),opts);const c=new AbortController();
  await rejects(()=>e.build(q.plan,{...opts,signal:c.signal,onProgress:r=>{if(r.committed>=8)c.abort()}}),/AbortError/);
  const state=await e.inspect();check(state.root.generation===old&&state.pending.committed>=8);await verifyAsset(e,p);await save?.('interrupted.zip',e);
  const r=await e.build(q.plan,opts);check(r.published&&r.initial===state.pending.committed&&r.staged===3,'edited metrics '+JSON.stringify(r));
  await verifyAsset(e,q);await save?.('edited.zip',e);
  const repeat=await e.build(q.plan,opts);check(!repeat.published&&repeat.staged===0&&repeat.reused===r.total);
  return {edit:r,repeat,zipBytes:q.zipBytes};
 });
 await run('Archive validation rejects unsafe names and path collisions',async()=>{
  const blob=new Blob(['x']);
  for(const path of ['../evil','/root','a\\b','NUL.txt','x.','a//b'])await rejects(()=>planAssetPack([{path,blob}],opts),/unsafe/);
  await rejects(()=>planAssetPack([{path:'A',blob},{path:'a',blob}],opts),/duplicate/);
  await rejects(()=>planAssetPack([{path:'A',blob},{path:'a/b',blob}],opts),/conflict/);
  await rejects(()=>planAssetPack([{path:'a',blob}],{...opts,budgetBytes:1}),/reservation rejected/);
 });
 return rows;
}
