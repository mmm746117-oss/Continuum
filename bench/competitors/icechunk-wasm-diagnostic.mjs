import {Repository,Storage} from '@earthmover/icechunk';
import * as zarr from 'zarrita';
const mode=new URLSearchParams(location.search).get('mode')??'builtin';
const counts={},objects=new Map();
const version=r=>({etag:r.etag}),missing=p=>Error('ObjectNotFound: '+p);
const get=p=>{const r=objects.get(p);if(!r)throw missing(p);return r};
const match=(r,v)=>!!r&&!!v?.etag&&r.etag===v.etag&&!v.generation;
const conflict=()=>({kind:'not_on_latest_version'});
const core={
 canWrite:async()=>true,
 getObjectRange:async({path,rangeStart,rangeEnd})=>{const r=get(path);return{data:r.bytes.slice(rangeStart??0,rangeEnd??r.bytes.length),version:version(r)}},
 putObject:async({path,data,previousVersion})=>{const old=objects.get(path);
  if(previousVersion!=null&&(previousVersion.etag==null&&previousVersion.generation==null?!!old:!match(old,previousVersion)))return conflict();
  const r={bytes:Uint8Array.from(data),etag:crypto.randomUUID(),time:Date.now()};objects.set(path,r);return{kind:'updated',newVersion:version(r)}},
 copyObject:async({from,to,version:v})=>{const r=get(from);if(v?.etag&&!match(r,v))return conflict();objects.set(to,r);return{kind:'updated',newVersion:version(r)}},
 listObjects:async prefix=>[...objects].filter(([k])=>k.startsWith(prefix)).map(([k,r])=>({id:k.slice(prefix.length),createdAt:new Date(r.time),sizeBytes:r.bytes.length})),
 deleteBatch:async({prefix,batch})=>{let deletedObjects=0,deletedBytes=0;for(const {id} of batch){const k=prefix.endsWith('/')||!prefix?prefix+id:prefix+'/'+id,r=objects.get(k);if(r){objects.delete(k);deletedObjects++;deletedBytes+=r.bytes.length}}return{deletedObjects,deletedBytes}},
 getObjectLastModified:async path=>new Date(get(path).time),
 getObjectConditional:async({path,previousVersion})=>{const r=get(path);return match(r,previousVersion)?{kind:'on_latest_version'}:{kind:'modified',data:r.bytes.slice(),newVersion:version(r)}}
};
const callbacks=Object.fromEntries(Object.entries(core).map(([name,fn])=>[name,async(...args)=>{
 const n=counts[name]??={entered:0,returned:0,failed:0};n.entered++;
 try{if(args.length>=2&&args[0]!=null)throw args[0];const r=await fn(args.length>=2?args[1]:args[0]);n.returned++;return r}catch(e){n.failed++;n.lastError=String(e);throw e}
}]));
const report=r=>{window.diagnosticResult=r;document.querySelector('#result').textContent=JSON.stringify(r,null,2)};
let stage='storage';
try{
 const storage=mode==='builtin'?await Storage.newInMemory():await Storage.newCustom(callbacks);
 stage='create';const repo=await Repository.create(storage);
 stage='commit';const s=await repo.writableSession('main'),root=zarr.root(s.store);
 await zarr.create(root);const arr=await zarr.create(root.resolve('/probe'),{shape:[4],chunkShape:[4],dtype:'int16'});
 await zarr.set(arr,null,{data:Int16Array.of(-3,2,9,4),shape:[4],stride:[1]});await s.commit('diagnostic');
 stage='reopen';const reopened=await Repository.open(storage);const view=await reopened.readonlySession({branch:'main'});
 const result=Array.from((await zarr.get(await zarr.open(zarr.root(view.store).resolve('/probe'),{kind:'array'}))).data);
 if(String(result)!=='-3,2,9,4')throw Error('oracle mismatch');
 report({pass:true,mode,stage,counts,result});
}catch(e){report({pass:false,mode,stage,counts,error:String(e),stack:e?.stack})}
