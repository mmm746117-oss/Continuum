#!/usr/bin/env node
// Example consumer of the qualified private SDK, not part of the SDK package.
import {openAsBlob} from 'node:fs';
import {lstat,readdir,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute,sep,dirname} from 'node:path';
import {parseArgs} from 'node:util';
import {SQLiteStore,NextEngine,planAssetPack,exportFile} from 'continuum-next-experimental/native';

const check=(v,m)=>{if(!v)throw Error(m)};
const signature=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
const inside=(root,p)=>{const r=relative(root,p);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep))};
async function inventory(root){
 const files=[];
 async function walk(dir,prefix=''){
  for(const ent of await readdir(dir,{withFileTypes:true})){
   const path=resolve(dir,ent.name),name=prefix+ent.name,s=await lstat(path,{bigint:true});
   check(!s.isSymbolicLink(),'symbolic links not supported: '+name);
   if(s.isDirectory())await walk(path,name+'/');
   else {check(s.isFile(),'unsupported input: '+name);files.push({path,name,signature:signature(s)});check(files.length<=4096,'asset count exceeds limit')}
  }
 }
 await walk(root);files.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);check(files.length>0,'no assets');return files;
}
async function stable(root,files){
 const now=await inventory(root);
 check(now.length===files.length&&now.every((f,i)=>f.name===files[i].name&&f.signature===files[i].signature),'input directory changed; use a stable build directory');
}
function integer(v,def,min,max){const n=v===undefined?def:Number(v);check(Number.isSafeInteger(n)&&n>=min&&n<=max,'invalid numeric option');return n}
async function main(){
 const {values:v}=parseArgs({options:{input:{type:'string'},db:{type:'string'},output:{type:'string'},project:{type:'string',default:'site'},'budget-mib':{type:'string',default:'32'},'chunk-kib':{type:'string',default:'256'},'interrupt-after':{type:'string'},help:{type:'boolean'}},strict:true});
 if(v.help){console.log('node pack-directory.mjs --input dist --db cache/site.sqlite --output releases/site.zip [--project site --budget-mib 32 --chunk-kib 256]');return}
 check(v.input&&v.db&&v.output,'input, db and output required');
 const root=await realpath(v.input),db=resolve(v.db),output=resolve(v.output);
 check((await lstat(root)).isDirectory(),'input must be directory');
 for(const p of [db,output]){const parent=await realpath(dirname(p));check(!inside(root,p)&&!inside(root,parent),'cache and output must be outside input directory');}
 check(db!==output,'database and output must differ');
 const budgetBytes=integer(v['budget-mib'],32,1,4096)*1048576,chunkBytes=integer(v['chunk-kib'],256,1,4096)*1024;
 const cut=v['interrupt-after']===undefined?null:integer(v['interrupt-after'],0,1,100000);
 const signal=new AbortController(),cancel=()=>signal.abort();process.on('SIGINT',cancel);let store;
 try{
  const t=performance.now(),files=await inventory(root),inputs=[];
  for(const f of files)inputs.push({path:f.name,blob:await openAsBlob(f.path)});
  const {plan,assets,zipBytes,peakScanManagedBytes}=await planAssetPack(inputs,{budgetBytes,chunkBytes,signal:signal.signal});
  await stable(root,files);const scanMs=performance.now()-t;
  store=await SQLiteStore.open(db,{nativeMetadataHash:true});
  const engine=new NextEngine(store,v.project),start=performance.now();
  const build=await engine.build(plan,{budgetBytes,concurrency:4,signal:signal.signal,onProgress(p){
   if(cut!==null&&p.committed>=cut){console.log(JSON.stringify({interrupted:true,committed:p.committed,total:p.total}));process.exit(73)}
  }});
  const buildMs=performance.now()-start;await stable(root,files);
  const exporting=performance.now(),receipt=await exportFile(engine,output,{budgetBytes,signal:signal.signal,expectedGeneration:build.generation});
  check(receipt.bytes===zipBytes,'ZIP length mismatch');
  const exportMs=performance.now()-exporting;
  // Caller must leave source directory immutable until operation finishes.
  // Publication and external file export are separate; a failed export does
  // not roll back the internally published generation.
  console.log(JSON.stringify({files:assets.length,inputBytes:assets.reduce((n,a)=>n+a.bytes,0),zipBytes,peakScanManagedBytes,scanMs,buildMs,exportMs,build,receipt},null,2));
 }finally{process.off('SIGINT',cancel);store?.close()}
}
try{await main()}catch(e){console.error(String(e));process.exitCode=1}
