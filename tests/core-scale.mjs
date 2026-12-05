import {Continuum,planBlobTransform,exportPublished} from '../dist/core/index.js';
const chunk=512*1024,count=256,budgetBytes=8*1048576;
const assert=(v,m)=>{if(!v)throw Error(m)};
const namespace='scale-'+crypto.randomUUID(),c=new Continuum(namespace);
try{
 const start=performance.now();
 // Build the fixture from bounded repeated Blob slices; backing Blob storage is outside Core budget.
 const parts=[];
 for(let k=0;k<count;k++){const b=new Uint8Array(chunk);b.fill(k);parts.push(new Blob([b]))}
 const source=new Blob(parts),transform={operator:'xor',version:'1',config:'165',transform(input,out){for(let i=0;i<input.length;i++)out[i]=input[i]^165}};
 const prepare=blob=>planBlobTransform(blob,transform,{budgetBytes,chunkBytes:chunk});
 const p=await prepare(source);
 const controller=new AbortController();let cancelled=false;
 try{await c.build(p.plan,{budgetBytes,signal:controller.signal,onProgress:q=>{if(q.committed===129)controller.abort()}})}catch(e){if(e.name!=='AbortError')throw e;cancelled=true}
 assert(cancelled,'cancel not reached');
 const checkpoint=await c.inspect();assert(checkpoint.pending.entries.length===129&&checkpoint.root===null,'checkpoint');
 const r=await c.build(p.plan,{budgetBytes});assert(r.initial===129&&r.computed===192&&r.staged===191,'resume counts');
 const receipt=await exportPublished(c,new WritableStream({write(){}}),budgetBytes);
 const changed=[...parts],edit=new Uint8Array(chunk);edit.fill(17);edit[123]=99;changed[17]=new Blob([edit]);
 const ep=await prepare(new Blob(changed)),er=await c.build(ep.plan,{budgetBytes});assert(er.staged===1&&er.computed===1&&er.reused===510,'edit counts');
 const edited=await exportPublished(c,new WritableStream({write(){}}),budgetBytes);
 const repeat=await c.build(ep.plan,{budgetBytes});assert(repeat.computed===0&&repeat.reused===512,'repeat counts');
 let after=null,deleted=0;do{const q=await c.cleanup(after,128);deleted+=q.deleted;after=q.nextAfter}while(after!==null);assert(deleted===2,'cleanup count');
 window.scaleResult={pass:true,bytes:source.size,chunks:count,checkpoint:129,sourceSha256:p.sourceSha256,editedSourceSha256:ep.sourceSha256,outputSha256:receipt.sha256,editedOutputSha256:edited.sha256,exportBytes:receipt.bytes,editedExportBytes:edited.bytes,scanPeak:p.peakManagedBytes,buildPeak:r.peakManagedBytes,editComputed:er.computed,repeatComputed:repeat.computed,deleted,elapsedMs:performance.now()-start};
}catch(e){window.scaleResult={pass:false,error:String(e),stack:e.stack}}
