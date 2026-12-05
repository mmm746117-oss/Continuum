import {open,link,unlink} from 'node:fs/promises';
import {dirname,basename,join,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {writePublished} from './sdk.mjs';
// Same-directory temporary file, sync and close before atomic no-clobber link.
// If hard links are unsupported, fail rather than replace an existing destination.
// An abrupt process death can leave the temporary file; no OS power-loss guarantee.
export async function exportFile(engine,destination,options={}){
 const target=resolve(destination),temp=join(dirname(target),'.'+basename(target)+'.continuum-'+randomUUID()+'.tmp');
 const hash=createHash('sha256');let handle,created=false;
 try{
  handle=await open(temp,'wx',0o600);created=true;
  const result=await writePublished(engine,async buffer=>{
   let offset=0;while(offset<buffer.length){
    const r=await handle.write(buffer,offset,buffer.length-offset,null);
    if(!r.bytesWritten)throw Error('short output write');offset+=r.bytesWritten;
   }
   hash.update(buffer);
  },options);
  if(options.expectedGeneration!==undefined&&result.generation!==options.expectedGeneration)throw Error('published generation changed; retry explicit export');
  if(options.signal?.aborted)throw new DOMException('export cancelled','AbortError');
  await handle.sync();await handle.close();handle=null;
  if(options.signal?.aborted)throw new DOMException('export cancelled','AbortError');
  await link(temp,target);
  return {...result,sha256:hash.digest('hex'),path:target};
 }finally{
  try{await handle?.close()}finally{if(created)await unlink(temp)}
 }
}
