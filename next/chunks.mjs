import {digest} from './engine.mjs';
import {kernelNode} from './operators.mjs';
// Caller provides immutable Blob (or an explicit read adapter with same semantics).
// Source hashes are recomputed on each preparation; identical content shares CAS.
export async function planChunks(blob,{name='xor',params={mask:165},chunkBytes=256*1024,budgetBytes=32*1048576,pool,signal,onScan}={}){
 if(!Number.isSafeInteger(blob?.size)||blob.size<1||!Number.isSafeInteger(chunkBytes)||chunkBytes<1||chunkBytes>4*1048576||!Number.isSafeInteger(budgetBytes)||budgetBytes<1)throw Error('invalid chunk plan');
 const count=Math.ceil(blob.size/chunkBytes);
 if(count>50000)throw Error('chunk count exceeds current graph cap');
 if((pool?16:12)*Math.min(chunkBytes,blob.size)+8192>budgetBytes)throw Error('chunk exceeds managed task budget');
 if(name==='add')throw Error('chunk planner accepts unary kernels only');
 const sources=[],outputs=[];let scanned=0;
 for(let i=0;i<count;i++){
  if(signal?.aborted)throw new DOMException('scan cancelled','AbortError');
  const offset=i*chunkBytes,bytes=Math.min(chunkBytes,blob.size-offset),id='in-'+i;
  const read=async()=>{const x=new Uint8Array(await blob.slice(offset,offset+bytes).arrayBuffer());if(x.length!==bytes)throw Error('short source read');return x};
  const sha256=await digest(await read());
  sources.push({kind:'source',id,bytes,sha256,async load(out,s){if(s?.aborted)throw new DOMException('cancelled','AbortError');out.set(await read())}});
  outputs.push(kernelNode({id:'out-'+i,name,params,deps:[id],bytes},pool));
  scanned+=bytes;await onScan?.(scanned,blob.size);
 }
 return {nodes:[...sources,...outputs],outputs:outputs.map(n=>n.id)};
}
