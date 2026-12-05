import {digest} from './engine.mjs';
// Ordered delivery from bounded concurrent reads/hashes. Caller owns a stable
// source that supports independent positional reads. Drain failures before
// returning, and never retain the full set of digests here.
export async function scanSource(source,{chunkBytes,count,budgetBytes,scanConcurrency=1,signal,onDigest}){
 if(!Number.isSafeInteger(scanConcurrency)||scanConcurrency<1||scanConcurrency>16)throw Error('invalid scan concurrency');
 const abort=()=>{if(signal?.aborted)throw new DOMException('scan cancelled','AbortError')};
 let peak=0,maxConcurrent=0,scannedBytes=0,batches=0;
 for(let start=0;start<count;){
  abort();let end=start,reserved=0;
  while(end<count&&end-start<scanConcurrency){
   const n=Math.min(chunkBytes,source.size-end*chunkBytes),cost=6*n+8192;
   if(reserved+cost>budgetBytes)break;
   reserved+=cost;end++;
  }
  if(end===start)throw Error('scan reservation rejected');
  peak=Math.max(peak,reserved);maxConcurrent=Math.max(maxConcurrent,end-start);
  const results=await Promise.allSettled(Array.from({length:end-start},async(_,j)=>{
   abort();const i=start+j,offset=i*chunkBytes,n=Math.min(chunkBytes,source.size-offset);
   const v=new Uint8Array(await source.slice(offset,offset+n).arrayBuffer());
   if(v.length!==n)throw Error('short source read');
   abort();return {i,n,sha256:await digest(v)};
  }));
  const failed=results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
  for(const {value:r} of results){abort();await onDigest(r);scannedBytes+=r.n}
  batches++;start=end;
 }
 abort();return {peak,maxConcurrent,scannedBytes,batches};
}
