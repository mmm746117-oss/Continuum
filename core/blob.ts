import type {Continuum} from './index.js';
import type {Plan,Node,Manifest} from './types.js';
import {sha256} from './plan.js';
import {StreamSHA256} from './stream-hash.js';
import {MAX_PLAN_NODES,MAX_NODE_BYTES} from './limits.js';
const cancelled=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('operation cancelled','AbortError')};
export interface BlobTransform {
 operator:string;version:string;config:string;scratchBytes?:number;
 /** Same-size chunk transform; offset and length are part of the cache identity. */
 transform(input:Uint8Array,output:Uint8Array,offset:number,signal?:AbortSignal):void|Promise<void>;
}
export interface BlobPlanOptions {
 budgetBytes:number;chunkBytes?:number;signal?:AbortSignal;
 onScan?:(scannedBytes:number,totalBytes:number)=>void|Promise<void>;
}
/** Scan immutable Blob slices, never materialize the entire file. Caller-owned Blob memory is excluded. */
export async function planBlobTransform(blob:Blob,transform:BlobTransform,options:BlobPlanOptions):Promise<{plan:Plan;sourceSha256:string;chunks:number;peakManagedBytes:number}>{
 const chunk=options.chunkBytes??512*1024,scratch=transform.scratchBytes??0;
 if(!Number.isSafeInteger(chunk)||chunk<1||chunk>MAX_NODE_BYTES||!Number.isSafeInteger(scratch)||scratch<0||scratch>MAX_NODE_BYTES||!Number.isSafeInteger(blob.size)||blob.size<1)throw Error('invalid blob or chunk size');
 const chunks=Math.ceil(blob.size/chunk);
 if(chunks>MAX_PLAN_NODES/2)throw Error('blob plan exceeds '+MAX_PLAN_NODES/2+' chunks / '+MAX_PLAN_NODES+' nodes');
 if(!Number.isSafeInteger(options.budgetBytes)||options.budgetBytes<1||8*Math.min(chunk,blob.size)+scratch+4096>options.budgetBytes)throw Error('managed reservation rejected for chunk transform');
 const {operator,version,config,transform:compute}=transform;
 if(typeof compute!=='function'||typeof operator!=='string'||!operator.length||operator.length>1024||typeof version!=='string'||!version.length||version.length>1024||typeof config!=='string'||!config.length||config.length>800)throw Error('invalid blob transform identity');
 const nodes:Node[]=[],outputs:string[]=[],stream=new StreamSHA256();let peak=0;
 for(let i=0;i<chunks;i++){
  cancelled(options.signal);const offset=i*chunk,length=Math.min(chunk,blob.size-offset),sourceId='in-'+i,outId='out-'+i;
  const reservation=4*length+4096;peak=Math.max(peak,reservation);
  // Scope the temporary scan buffer so the plan contains only digests and Blob slice callbacks.
  const digest=await (async()=>{const b=new Uint8Array(await blob.slice(offset,offset+length).arrayBuffer());if(b.length!==length)throw Error('short blob read');cancelled(options.signal);stream.update(b);return sha256(b)})();
  nodes.push({kind:'source',id:sourceId,bytes:length,sha256:digest,async load(out,signal){cancelled(signal);const b=new Uint8Array(await blob.slice(offset,offset+length).arrayBuffer());if(b.length!==length)throw Error('short blob read');cancelled(signal);out.set(b)}});
  nodes.push({kind:'compute',id:outId,bytes:length,deps:[sourceId],operator,version,config:JSON.stringify([config,offset,length]),scratchBytes:scratch,compute:([input],output,signal)=>compute(input,output,offset,signal)});
  outputs.push(outId);await options.onScan?.(offset+length,blob.size);
 }
 cancelled(options.signal);
 return {plan:{nodes,outputs},sourceSha256:stream.digestHex(),chunks,peakManagedBytes:peak};
}
/** Write one verified chunk at a time with backpressure. A sink may retain bytes outside our budget. */
export async function exportPublished(engine:Continuum,sink:WritableStream<Uint8Array>,budgetBytes:number,signal?:AbortSignal):Promise<{manifest:Manifest;bytes:number;sha256:string}>{
 const writer=sink.getWriter(),hash=new StreamSHA256();let bytes=0;
 try{
  const manifest=await engine.visitPublished(budgetBytes,async(_entry,b)=>{cancelled(signal);hash.update(b);bytes+=b.length;await writer.write(b)},signal);
  cancelled(signal);await writer.close();return {manifest,bytes,sha256:hash.digestHex()};
 }catch(e){try{await writer.abort(e)}catch{}throw e}finally{writer.releaseLock()}
}
