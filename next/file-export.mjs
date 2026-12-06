import {open,link,unlink,lstat} from 'node:fs/promises';
import {dirname,basename,join,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {writePublished,buildAndWriteGraph} from './sdk.mjs';
// Same-directory temporary file, sync and close before atomic no-clobber link.
// If hard links are unsupported, fail rather than replace an existing destination.
// An abrupt process death can leave the temporary file; no OS power-loss guarantee.
async function atomicOutput(destination,options,produce){
 const target=resolve(destination),temp=join(dirname(target),'.'+basename(target)+'.continuum-'+randomUUID()+'.tmp');
 // Preflight occupied destinations before a build can mutate the cache.
 // The final hard link remains the no-clobber race fence.
 try{await lstat(target);throw Object.assign(Error('output already exists: '+target),{code:'EEXIST'})}catch(e){if(e.code!=='ENOENT')throw e}
 const hash=createHash('sha256');let handle,created=false;
 try{
  handle=await open(temp,'wx',0o600);created=true;
  const result=await produce(async buffer=>{
   if(options.signal?.aborted)throw new DOMException('export cancelled','AbortError');
   let offset=0;while(offset<buffer.length){
    const r=await handle.write(buffer,offset,buffer.length-offset,null);
    if(!r.bytesWritten)throw Error('short output write');offset+=r.bytesWritten;
   }
   hash.update(buffer);
  });
  if(options.expectedGeneration!==undefined&&result.generation!==options.expectedGeneration)throw Error('published generation changed; retry explicit export');
  if(options.expectedIdentity!==undefined&&result.identity!==options.expectedIdentity)throw Error('published identity changed; retry explicit export');
  if(options.signal?.aborted)throw new DOMException('export cancelled','AbortError');
  await handle.sync();await handle.close();handle=null;
  if(options.signal?.aborted)throw new DOMException('export cancelled','AbortError');
  await link(temp,target);
  return {...result,sha256:hash.digest('hex'),path:target};
 }finally{
  try{await handle?.close()}finally{if(created)await unlink(temp)}
 }
}
export async function exportFile(engine,destination,options={}){
 return atomicOutput(destination,options,sink=>writePublished(engine,sink,options));
}
// Warm stream output already passes strict per-object hashing in buildStream.
// Reuse those verified buffers instead of reading/hashing outputs a second time.
// Cold/edit builds use the normal separate pinned export.
export async function buildAndExportStream(engine,source,destination,options={}){
 let build;
 const receipt=await atomicOutput(destination,options,async sink=>{
  let bytes=0,chunks=0;
  build=await engine.buildStream(source,{...options,onVerifiedOutput:async(_entry,buffer)=>{
   await sink(buffer);bytes+=buffer.byteLength;chunks++;
  }});
  await source.assertStable?.();
  if(build.visitedUnchanged){
   if(bytes!==source.size||chunks!==build.total/2)throw Error('fused output count mismatch');
   return {identity:build.identity,generation:build.generation,bytes,chunks,peakManagedBytes:build.peakManagedBytes,fused:true,additionalPayloadReads:0};
  }
  if(bytes||chunks)throw Error('unexpected visitor during changed build');
  const result=await writePublished(engine,sink,{...options,expectedGeneration:build.generation,expectedIdentity:build.identity});
  if(result.generation!==build.generation)throw Error('published generation changed; retry explicit export');
  await source.assertStable?.();
  return {...result,fused:false};
 });
 return {build,receipt};
}

// Resident graph counterpart to buildAndExportStream. The file itself is the
// staging sink; callers never need to manage partial visitor output.
export async function buildAndExportGraph(engine,plan,destination,options={}){
 let build;
 const receipt=await atomicOutput(destination,options,async sink=>{
  const r=await buildAndWriteGraph(engine,plan,sink,options);build=r.build;return r.receipt;
 });
 return {build,receipt};
}
