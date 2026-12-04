// Native filesystem reference. Each tile and its frontier share a snapshot.
// No claim of browser equivalence; no native memory accounting.
import { Repository, Storage } from '@earthmover/icechunk';
import * as zarr from 'zarrita';
import { existsSync, writeSync } from 'node:fs';
import { source, outputs, affected, editOutputs, fixture, storageKey, hash, calculate, verify, Budget, coords, size } from './terrain-common.mjs';
const [path,command='run',gArg='0',fault='',atArg='3']=process.argv.slice(2);
if(!path)throw Error('repository path required');
const g=Number(gArg),at=Number(atArg);
if(![0,1].includes(g))throw Error('bad generation');
const storage=await Storage.newLocalFilesystem(path);
const newRepo=command==='init';
const repo=newRepo?await Repository.create(storage):await Repository.open(storage);
const branch='main',ledger=new Budget();
const name=(generation,level,kind)=>'/g'+generation+'l'+level+kind;
const view=async()=>zarr.root((await repo.readonlySession({branch})).store);
const array=(root,n)=>zarr.open(root.resolve(n),{kind:'array'});
const set1=async(arr,values)=>zarr.set(arr,null,{data:values,shape:[values.length],stride:[1]});
const state=async root=>Array.from((await zarr.get(await array(root,'/frontier'))).data);
const create=async(root,n,shape,chunks,type)=>zarr.create(root.resolve(n),{shape,chunk_shape:chunks,data_type:type});
function decode(k){const [gen,level,x,y]=k.split(/[:/]/).map(Number);const cs=coords(level);return{gen,level,i:cs.findIndex(c=>c.x===x&&c.y===y),n:size(cs[0])}}
async function read(root,k){
 const {gen,level,i,n}=decode(k);
 const bytes=(await zarr.get(await array(root,name(gen,level,'bytes')),[i,zarr.slice(0,n)])).data;
 const digest=(await zarr.get(await array(root,name(gen,level,'hash')),[i,zarr.slice(0,32)])).data;
 return {bytes:new Uint8Array(bytes),digest:Array.from(digest,v=>v.toString(16).padStart(2,'0')).join('')};
}
async function write(root,k,bytes){
 const {gen,level,i,n}=decode(k);
 const digest=Uint8Array.from((await hash(bytes)).match(/../g),v=>parseInt(v,16));
 await zarr.set(await array(root,name(gen,level,'bytes')),[i,zarr.slice(0,n)],{data:bytes,shape:[n],stride:[1]});
 await zarr.set(await array(root,name(gen,level,'hash')),[i,zarr.slice(0,32)],{data:digest,shape:[32],stride:[1]});
}
async function change(fn,message){
 const session=await repo.writableSession(branch),root=zarr.root(session.store);
 await fn(root);return session.commit(message);
}
function emit(o){writeSync(1,JSON.stringify(o)+'\n')}
if(newRepo){
 await change(async root=>{
   await zarr.create(root);
   await set1(await create(root,'/frontier',[4],[4],'int32'),new Int32Array([0,0,0,-1]));
   for(let generation=0;generation<=1;generation++)for(let l=0;l<=6;l++){
     const cs=coords(l),n=size(cs[0]);
     await create(root,name(generation,l,'bytes'),[cs.length,n],[1,n],'uint8');
     await create(root,name(generation,l,'hash'),[cs.length,32],[1,32],'uint8');
   }
 },'initialize fixture');
 emit({initialized:true});process.exit(0);
}
if(command==='verify'){
 const root=await view(),s=await state(root);
 if(s[3]<0)throw Error('no published generation');
 emit(await verify(s[3],k=>read(root,k)));process.exit(0);
}
if(command==='inspect'){emit({state:await state(await view())});process.exit(0)}
if(command!=='run')throw Error('bad command');
let s=await state(await view());
if(g===1&&s[0]===0){if(s[3]!==0)throw Error('base incomplete');s=[1,0,0,0];await change(root=>set1From(root,s),'start edit')}
if(s[0]!==g)throw Error('generation mismatch');
const initial=s[2],start=performance.now(),src=g?source.filter(affected):source,work=g?editOutputs:outputs;
let staged=0,computed=0;
async function set1From(root,next){await set1(await array(root,'/frontier'),Int32Array.from(next))}
function interrupt(phase,i){if(fault===phase&&i===at){emit({fault:phase,state:s,computed,staged});process.exit(75)}}
for(let i=s[1];i<src.length;i++){
 const c=src[i],next=[g,i+1,s[2],s[3]];
 await ledger.tile(c,()=>change(async root=>{await write(root,storageKey(g,c),fixture(c,g===1));await set1From(root,next)},'stage '+i));s=next;staged++;
}
for(let i=s[2];i<work.length;i++){
 const c=work[i],next=[g,s[1],i+1,s[3]];
 await ledger.tile(c,async()=>{
  const root=await view(),bytes=await calculate(c,g,k=>read(root,k));computed++;interrupt('before',i);
  await change(async r=>{await write(r,storageKey(g,c),bytes);await set1From(r,next)},'output '+i);
  s=next;interrupt('after',i);
 });
}
const current=await view();const verified=await verify(g,k=>read(current,k));
if(s[3]!==g){s=[g,s[1],s[2],g];await change(root=>set1From(root,s),'publish '+g)}
emit({state:s,initial,staged,computed,verified,peakManagedBytes:ledger.peak,elapsedMs:performance.now()-start});
