import {NextEngine,digest} from '../../next/engine.mjs';
import {PagedGraphEngine} from '../../next/paged-graph.mjs';
import {OpfsStore} from '../../next/opfs.mjs';
import {BrowserStore} from '../../next/idb.mjs';
import {source,outputs,fixture,children,key,byteSize,reduce,checkDigest} from './protocol-common.mjs';
import oracle from '../../dist/protocol/oracle.json';
const id=c=>'tile-'+key(c).replaceAll('/','-'),budget=8*1048576;
const query=new URLSearchParams(location.search),fault=query.get('fault'),at=Number(query.get('at')??3);
const backend=query.get('backend')??'idb';
if(!['idb','opfs','opfs-worker','raw'].includes(backend))throw Error('invalid benchmark backend');
const overlapVerification=query.get('overlap')==='1';
const paged=query.get('paged')==='1';
const optimized=query.get('optimized')==='1',fused=query.get('fused')==='1',plans=new Map();
const stats={computed:0,staged:0,peakManagedBytes:0};
const report=v=>{window.terrainResult=v;document.querySelector('#result').textContent=JSON.stringify(v,null,2)};
const store=backend.startsWith('opfs')?await OpfsStore.open('next-terrain-compare',{verifyInWorker:backend==='opfs-worker'}):await BrowserStore.open('next-terrain-compare',{rawObjects:backend==='raw'}),engine=paged?new PagedGraphEngine(store,'terrain'):new NextEngine(store,'terrain');
async function plan(g){
 // Only this closed deterministic fixture can reuse the source identities.
 // Ordinary mutable files and external graph plans are never implicitly cached.
 if(optimized&&plans.has(g))return {plan:plans.get(g),reused:true};
 const nodes=[];
 for(const c of source){
  const b=fixture(c,g===1),sha256=await digest(b);
  nodes.push({kind:'source',id:id(c),bytes:b.length,sha256,load(out){out.set(fixture(c,g===1))}});
 }
 for(const c of outputs){
  const kids=children(c);
  nodes.push({kind:'compute',id:id(c),bytes:byteSize(c),operator:'terrain.minmax-u16le',version:'1',config:JSON.stringify({level:c.level}),deps:kids.map(id),scratchBytes:byteSize(c),compute(inputs,out){out.set(reduce(c,new Map(kids.map((k,i)=>[key(k),inputs[i]]))))}});
 }
 const index=paged?new Map(nodes.map((n,i)=>[n.id,i])):null;
 // Same small deterministic benchmark fixture; this adapter retains its plan.
 // It exercises indexed execution, not the out-of-core provider memory claim.
 const p=paged?{count:nodes.length,outputCount:outputs.length,output:i=>index.get(id(outputs[i])),node:i=>{const n=nodes[i];return n.kind==='source'?n:{...n,deps:n.deps.map(d=>index.get(d))}}}:{nodes,outputs:outputs.map(id)};
 if(optimized)plans.set(g,p);
 return {plan:p,reused:false};
}
async function root(){
 const s=await engine.inspect();if(!s.root)return null;
 // Publication generation marker is derived from verified output digest; no separate mutable root.
 const e=await store.read('entry:'+s.root.generation+':84');
 if(e?.digest===oracle.generations[0].tiles[20].sha256)return 0;
 if(e?.digest===oracle.generations[1].tiles[20].sha256)return 1;
 throw Error('unrecognized published root');
}
async function visit(includeBytes=false){
 const g=await root();if(g===null)throw Error('nothing published');
 let i=0,bytes=0;const hashes=[],tiles=[];
 await engine.visitPublished(budget,async(e,b)=>{
  const c=outputs[i++];if(!c||e.id!==(paged?'node-'+(source.length+i-1):id(c)))throw Error('output order');
  if(optimized){
   // visitPublished already independently hashes this exact buffer. Compare its
   // digest to the Python golden tile rather than hashing the same bytes twice.
   if(!(b instanceof Uint8Array)||b.length!==byteSize(c)||e.digest!==oracle.generations[g].tiles[i-1].sha256)throw Error('independent oracle mismatch '+key(c));
  }else await checkDigest(b,c,g,e.digest);
  bytes+=b.length;hashes.push({key:key(c),sha256:e.digest});
  if(includeBytes){let raw='';for(let j=0;j<b.length;j+=8192)raw+=String.fromCharCode(...b.subarray(j,j+8192));tiles.push({generation:g,key:key(c),data:btoa(raw)})}
 });
 if(i!==outputs.length)throw Error('output count');
 return {generation:g,verified:i,bytes,hashes,expectedStreamSha256:oracle.generations[g].streamSha256,...(includeBytes?{tiles}:{})};
}
window.inspectTerrain=async()=>({root:await root(),stats:{...stats}});
window.verifyTerrain=()=>visit(false);
window.exportTerrain=async()=>(await visit(true)).tiles;
window.startTerrain=async(g)=>{
 const t=performance.now(),prev={...stats};let paused=false;
 try{
  const {plan:p,reused:planReused}=await plan(g),planMs=performance.now()-t;
  const buildStart=performance.now();
  let fusedBytes=0;const fusedHashes=[];
  const onVerifiedOutput=fused?async(e,b)=>{
   const i=fusedHashes.length,c=outputs[i];
   if(!c||e.id!==(paged?'node-'+(source.length+i):id(c))||b.length!==byteSize(c)||e.digest!==oracle.generations[g].tiles[i].sha256)throw Error('fused output oracle mismatch');
   fusedBytes+=b.length;fusedHashes.push({key:key(c),sha256:e.digest});
  }:undefined;
  const r=await (paged?engine.buildPaged.bind(engine):engine.build.bind(engine))(p,{budgetBytes:budget,concurrency:1,onVerifiedOutput,overlapVerification,onProgress:async x=>{
   stats.computed=prev.computed+x.computed;stats.staged=prev.staged+x.staged;stats.peakManagedBytes=Math.max(stats.peakManagedBytes,x.peakManagedBytes);
   if(fault==='after-commit'&&!paused&&x.computed===at){paused=true;window.terrainFault={g,phase:fault,i:at,stats:{...stats},root:await root(),committed:x.committed};await new Promise(()=>{})}
  }});
  stats.computed=prev.computed+r.computed;stats.staged=prev.staged+r.staged;stats.peakManagedBytes=Math.max(stats.peakManagedBytes,r.peakManagedBytes);
  const buildMs=performance.now()-buildStart,verifyStart=performance.now();
  if(r.visitedUnchanged&&(fusedHashes.length!==outputs.length||fusedBytes!==5505024))throw Error('fused output count');
  const result=r.visitedUnchanged?{generation:g,verified:fusedHashes.length,bytes:fusedBytes,hashes:fusedHashes,expectedStreamSha256:oracle.generations[g].streamSha256}:await visit(false),verifyMs=performance.now()-verifyStart;
  report({pass:true,root:await root(),output:result,stats:{...stats},build:r,optimized,fused,paged,backend,overlapVerification,planReused,planMs,buildMs,verifyMs,elapsedMs:performance.now()-t});
 }catch(e){report({pass:false,error:String(e),stack:e.stack,stats:{...stats}})}
};
window.terrainReady=true;
