import {SQLiteStore,PagedGraphEngine,digest} from '../native-sdk.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const groups=130,bytes=32,budgetBytes=256*1024,cut=32;
function input(g,k,edit){
 const b=new Uint8Array(bytes);let x=(g+1)*1234567+k*76543;
 for(let j=0;j<bytes;j++){x^=x<<13;x^=x>>>17;x^=x<<5;b[j]=x&255}
 if(edit&&g===3&&k===0)b[0]^=1;
 return b;
}
function provider(edit){
 return {count:groups*4,outputCount:groups,output:i=>i*4+3,async node(i){
  const g=Math.floor(i/4),base=g*4,k=i%4;
  if(k<2){const b=input(g,k,edit);return {kind:'source',bytes,sha256:await digest(b),load(out){out.set(b)}}}
  return {kind:'compute',bytes,deps:k===2?[base,base+1]:[base+2],operator:k===2?'crash.add':'crash.invert',version:'1',config:'{}',compute(inputs,out){
   for(let j=0;j<bytes;j++)out[j]=k===2?inputs[0][j]+inputs[1][j]:255-inputs[0][j];
  }};
 }};
}
const opts={budgetBytes,concurrency:4};
async function oracle(e,edit){
 let i=0;
 await e.visitPublished(budgetBytes,(entry,b)=>{
  assert.equal(entry.id,'node-'+(i*4+3));
  const x=input(i,0,edit),y=input(i,1,edit),expected=Uint8Array.from(x,(v,j)=>255-((v+y[j])&255));
  assert.deepEqual(b,expected);i++;
 });
 assert.equal(i,groups);
}
async function child(path){
 const store=await SQLiteStore.open(path,{nativeMetadataHash:true}),e=new PagedGraphEngine(store,'crash-paged');
 await e.buildPaged(provider(true),{...opts,onProgress:p=>{
  if(p.committed>=cut)process.exit(73);
 }});
 throw Error('fault checkpoint not reached');
}
export async function crashPaged(path){
 let store;
 try{
  store=await SQLiteStore.open(path);
  let e=new PagedGraphEngine(store,'crash-paged');
  const cold=await e.buildPaged(provider(false),opts);assert(cold.published);
  await oracle(e,false);store.close();store=null;
  const proc=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--fault',path],{encoding:'utf8',timeout:120000});
  assert.equal(proc.status,73,JSON.stringify({error:String(proc.error),stdout:proc.stdout,stderr:proc.stderr,signal:proc.signal}));
  store=await SQLiteStore.open(path);e=new PagedGraphEngine(store,'crash-paged');
  const saved=await e.inspect();assert.equal(saved.root.generation,cold.generation);
  assert(saved.pending.committed>=cut&&saved.pending.committed<cut+opts.concurrency);
  await oracle(e,false);
  const resumed=await e.buildPaged(provider(true),opts);
  assert(resumed.published&&resumed.initial===saved.pending.committed&&resumed.computed===0&&resumed.staged===0);
  assert.equal(resumed.reused,groups*4-resumed.initial);
  await oracle(e,true);
  store.close();store=await SQLiteStore.open(path);e=new PagedGraphEngine(store,'crash-paged');
  const warm=await e.buildPaged(provider(true),opts);assert(!warm.published&&warm.verifiedObjects===groups*4&&warm.computed===0);
  await oracle(e,true);
  return {label:'Abrupt native child exit during indexed edit; old root and durable frontier preserved',pass:true,exitStatus:proc.status,checkpoint:saved.pending.committed,cold,resumed,warm};
 }finally{store?.close()}
}
if(process.argv[2]==='--fault')await child(process.argv[3]);
