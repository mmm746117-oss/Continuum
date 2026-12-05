// Dedicated worker: exclusive synchronous OPFS handle; append-only payload log.
let handle=null,tail=0;
const check=(v,m)=>{if(!v)throw Error(m)};
const valid=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function readAt(offset,bytes){
 check(valid(offset,0,Number.MAX_SAFE_INTEGER)&&valid(bytes,1,64*1048576)&&offset+bytes<=tail,'invalid OPFS extent');
 const out=new Uint8Array(bytes);let at=0;
 while(at<bytes){const n=handle.read(out.subarray(at),{at:offset+at});check(n>0,'short OPFS read');at+=n}
 return out;
}
self.onmessage=async({data:m})=>{
 try{
  let result,transfer=[];
  if(m.op==='open'){
   check(!handle,'already open');const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('continuum-next-opfs-v1',{create:true});
   check(m.slot===undefined||m.slot===0||m.slot===1,'invalid log slot');
   const logDir=m.slot===1?await dir.getDirectoryHandle('alternate-v2',{create:true}):dir;
   const file=await logDir.getFileHandle(m.name+'.bin',{create:true});handle=await file.createSyncAccessHandle();tail=handle.getSize();check(valid(tail,0,Number.MAX_SAFE_INTEGER),'invalid file size');result=tail;
  }else{
   check(handle,'OPFS closed');
   if(m.op==='read'){
    check(Array.isArray(m.extents)&&m.extents.length<=512,'invalid read batch');
    result=m.extents.map(e=>readAt(e.offset,e.bytes));transfer=result.map(b=>b.buffer);
   }else if(m.op==='verify'){
    check(Array.isArray(m.extents)&&m.extents.length<=512,'invalid verification batch');
    const tasks=m.extents.map(async e=>{
     check(typeof e.digest==='string'&&/^[a-f0-9]{64}$/.test(e.digest)&&typeof e.retain==='boolean','invalid verification request');
     const b=readAt(e.offset,e.bytes),raw=new Uint8Array(await crypto.subtle.digest('SHA-256',b));
     const hex=Array.from(raw,x=>x.toString(16).padStart(2,'0')).join('');
     check(hex===e.digest,'object integrity failure: '+e.digest);
     return {digest:e.digest,bytes:e.bytes,value:e.retain?b:null};
    });
    const settled=await Promise.allSettled(tasks),failure=settled.find(x=>x.status==='rejected');
    if(failure)throw failure.reason;
    result=settled.map(x=>x.value);transfer=result.filter(x=>x.value!==null).map(x=>x.value.buffer);
   }else if(m.op==='append'){
    check(Array.isArray(m.values)&&m.values.length<=512,'invalid append batch');
    result=[];
    for(const v of m.values){
     check(v instanceof Uint8Array&&valid(v.length,1,64*1048576)&&valid(tail+v.length,0,Number.MAX_SAFE_INTEGER),'invalid OPFS payload');
     const offset=tail;let at=0;
     while(at<v.length){const n=handle.write(v.subarray(at),{at:offset+at});check(n>0,'short OPFS write');at+=n}
     tail+=v.length;result.push({offset,bytes:v.length});
    }
    handle.flush();
   }else if(m.op==='reset'){handle.truncate(0);handle.flush();tail=0;result=0}
   else if(m.op==='size')result=tail;
   else if(m.op==='close'){handle.close();handle=null;result=true}
   else throw Error('unknown OPFS command');
  }
  self.postMessage({id:m.id,result},transfer);
 }catch(e){
  // A failed write may have extended the file. Never overwrite any possibly
  // committed extent; refresh size before accepting another append.
  try{if(handle)tail=handle.getSize()}catch{}
  self.postMessage({id:m.id,error:String(e)});
 }
};
