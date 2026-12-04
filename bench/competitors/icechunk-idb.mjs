// Provisional Icechunk 2.3.1 browser StorageBackend. All CAS writes use one strict IDB transaction.
// Contract: upstream v2.3.1 icechunk-js/src/storage.rs and icechunk-arrow-object-store/src/lib.rs.
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const version=r=>({etag:r.etag});
const missing=p=>new Error('ObjectNotFound: '+p);
const conflict=()=>({kind:'not_on_latest_version'});
const matches=(r,v)=>!!r&&!!v?.etag&&r.etag===v.etag&&!v.generation;
const pathOf=(p,id)=>p.endsWith('/')||!p?p+id:p+'/'+id;
export async function openBackend(name){
 const r=indexedDB.open(name,1);
 r.onupgradeneeded=()=>{r.result.createObjectStore('metadata');r.result.createObjectStore('payload')};
 const db=await req(r);
 async function transaction(write,fn){
  const t=db.transaction(['metadata','payload'],write?'readwrite':'readonly',write?{durability:'strict'}:undefined);
  const done=new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error??Error('transaction aborted'))});
  try{
   if(write&&t.durability!=='strict')throw Error('strict IDB durability unsupported');
   const value=await fn(t.objectStore('metadata'),t.objectStore('payload'));
   await done;return value;
  }catch(e){try{t.abort()}catch{}await done.catch(()=>{});throw e}
 }
 async function get(path){
  return transaction(false,async(m,p)=>{
   const meta=await req(m.get(path));if(!meta)throw missing(path);
   const blob=await req(p.get(path));if(!(blob instanceof Blob)||blob.size!==meta.size)throw Error('object payload mismatch');
   return {meta,blob};
  });
 }
 function record(blob,contentType,metadata){return {etag:crypto.randomUUID(),size:blob.size,modified:Date.now(),contentType,metadata}}
 const core={
  canWrite:async()=>true,
  getObjectRange:async({path,rangeStart,rangeEnd})=>{
   const {meta,blob}=await get(path);
   const start=rangeStart??0,end=rangeEnd??blob.size;
   if(start<0||end<start||end>blob.size||!Number.isSafeInteger(start)||!Number.isSafeInteger(end))throw Error('invalid range');
   return {data:new Uint8Array(await blob.slice(start,end).arrayBuffer()),version:version(meta)};
  },
  putObject:async({path,data,contentType,metadata,previousVersion})=>{
   const blob=new Blob([data]),next=record(blob,contentType,metadata);
   return transaction(true,async(m,p)=>{
    const old=await req(m.get(path));
    if(previousVersion!=null){
     if(previousVersion.etag==null&&previousVersion.generation==null){if(old)return conflict()}
     else if(!matches(old,previousVersion))return conflict();
    }
    m.put(next,path);p.put(blob,path);
    return {kind:'updated',newVersion:version(next)};
   });
  },
  copyObject:async({from,to,contentType,version:v})=>transaction(true,async(m,p)=>{
   const old=await req(m.get(from));if(!old)throw missing(from);
   if(v?.etag!=null&&!matches(old,v))return conflict();
   if(v?.generation!=null)return conflict();
   const blob=await req(p.get(from));if(!(blob instanceof Blob)||blob.size!==old.size)throw Error('copy payload mismatch');
   const next={...old,modified:Date.now(),contentType:contentType??old.contentType};
   m.put(next,to);p.put(blob,to);
   return {kind:'updated',newVersion:version(next)};
  }),
  listObjects:async prefix=>transaction(false,async m=>{
   const rows=[];
   // Metadata only: do not load every binary object into RAM.
   await new Promise((ok,no)=>{
    const r=m.openCursor();r.onerror=()=>no(r.error);
    r.onsuccess=()=>{const c=r.result;if(!c){ok();return}
     if(typeof c.key==='string'&&c.key.startsWith(prefix))rows.push({id:c.key.slice(prefix.length),createdAt:new Date(c.value.modified),sizeBytes:c.value.size});
     c.continue();
    };
   });return rows;
  }),
  deleteBatch:async({prefix,batch})=>transaction(true,async(m,p)=>{
   let deletedObjects=0,deletedBytes=0;
   for(const {id} of batch){const k=pathOf(prefix,id),old=await req(m.get(k));if(old){m.delete(k);p.delete(k);deletedObjects++;deletedBytes+=old.size}}
   return {deletedObjects,deletedBytes};
  }),
  getObjectLastModified:async path=>new Date((await get(path)).meta.modified),
  getObjectConditional:async({path,previousVersion})=>{
   const {meta,blob}=await get(path);
   if(matches(meta,previousVersion))return {kind:'on_latest_version'};
   return {kind:'modified',data:new Uint8Array(await blob.arrayBuffer()),newVersion:version(meta)};
  }
 };
 // NAPI v2.3.1 callbacks receive error-first arguments (see upstream fetch-storage.mjs).
 const callbacks=Object.fromEntries(Object.entries(core).map(([k,fn])=>[k,async(...args)=>{
   if(args.length>=2){if(args[0]!=null)throw args[0];return fn(args[1])}
   return fn(args[0]);
 }]));
 return {core,callbacks,close:()=>db.close()};
}
