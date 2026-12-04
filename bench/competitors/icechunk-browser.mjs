import {Repository,Storage} from '@earthmover/icechunk';
import * as zarr from 'zarrita';
import {openBackend} from './icechunk-idb.mjs';
const assert=(condition,label)=>{if(!condition)throw Error(label)};
const report=x=>{window.iceResult=x;document.querySelector('#result').textContent=JSON.stringify(x,null,2)};
const phase=new URLSearchParams(location.search).get('phase')??'create';
const callbacks={};let stage='direct IDB contract';
const instrument=functions=>Object.fromEntries(Object.entries(functions).map(([name,fn])=>[name,async(...args)=>{const s=callbacks[name]??={entered:0,returned:0,failed:0};s.entered++;try{const r=await fn(...args);s.returned++;return r}catch(e){s.failed++;s.lastError=String(e);throw e}}]));
try{
 const backend=await openBackend('icechunk-browser-contract-v1');
 const other=await openBackend('icechunk-browser-contract-v1');
 const a=backend.core,b=other.core;
 if(phase==='create'){
  const first=await a.putObject({path:'test/one',data:Uint8Array.of(1,2,3),previousVersion:{}});
  assert(first.kind==='updated','create');
  const race=await Promise.all([a,b].map((s,i)=>s.putObject({path:'test/one',data:Uint8Array.of(i+7,8,9),previousVersion:first.newVersion})));
  assert(race.filter(r=>r.kind==='updated').length===1,'atomic compare and swap');
  const range=await a.getObjectRange({path:'test/one',rangeStart:1,rangeEnd:3});
  assert(String(range.data)==='8,9','range');
  assert((await a.getObjectConditional({path:'test/one',previousVersion:range.version})).kind==='on_latest_version','conditional read');
  assert((await b.copyObject({from:'test/one',to:'test/two',version:first.newVersion})).kind==='not_on_latest_version','stale source copy rejected');
  assert((await a.copyObject({from:'test/one',to:'test/two',version:range.version})).kind==='updated','copy');
  assert((await a.listObjects('test/')).length===2,'list');
  assert((await a.deleteBatch({prefix:'test/',batch:[{id:'two',size:3}]})).deletedBytes===3,'delete');
 }
 backend.close();other.close();
 stage='WASM custom repository';
 const local=await openBackend('icechunk-browser-repo-v1');
 const storage=await Storage.newCustom(instrument(local.callbacks));
 const repo=phase==='create'?await Repository.create(storage):await Repository.open(storage);
 if(phase==='create'){
  const s=await repo.writableSession('main'),root=zarr.root(s.store);
  await zarr.create(root);
  const arr=await zarr.create(root.resolve('/minmax'),{shape:[4],chunkShape:[4],dtype:'int16'});
  await zarr.set(arr,null,{data:new Int16Array([-32768,32767,-3,10]),shape:[4],stride:[1]});
  await s.commit('browser fixture');
 }
 const session=await repo.readonlySession({branch:'main'});
 const loaded=await zarr.open(zarr.root(session.store).resolve('/minmax'),{kind:'array'});
 const data=Array.from((await zarr.get(loaded)).data);
 assert(String(data)==='-32768,32767,-3,10','snapshot oracle');
 local.close();report({pass:true,phase,data,crossOriginIsolated,callbacks,storage:'strict IndexedDB custom backend'});
}catch(e){report({pass:false,phase,stage,callbacks,error:String(e),stack:e?.stack})}
