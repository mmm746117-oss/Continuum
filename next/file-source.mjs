import {open} from 'node:fs/promises';
function signature(s){return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':')}
// File-backed Blob-shaped reader. Caller must keep input stable throughout the build.
// Metadata checks detect ordinary changes, not a malicious or fully atomic snapshot.
export async function openFileSource(path){
 const handle=await open(path,'r');
 try{
  const stat=await handle.stat({bigint:true});
  if(!stat.isFile()||stat.size<=0n||stat.size>BigInt(Number.MAX_SAFE_INTEGER))throw Error('input must be a nonempty regular file');
  const size=Number(stat.size),initial=signature(stat);
  async function assertStable(){
   if(signature(await handle.stat({bigint:true}))!==initial)throw Error('input changed while processing; use a stable copy');
  }
  return {size,assertStable,close:()=>handle.close(),slice(start,end){
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>size)throw Error('invalid file slice');
   return {async arrayBuffer(){
    await assertStable();const out=new Uint8Array(end-start);
    let offset=0;while(offset<out.length){
     const r=await handle.read(out,offset,out.length-offset,start+offset);
     if(!r.bytesRead)throw Error('unexpected input EOF');offset+=r.bytesRead;
    }
    await assertStable();return out.buffer;
   }};
  }};
 }catch(e){await handle.close();throw e}
}
