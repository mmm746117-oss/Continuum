import {Continuum,sha256} from '../dist/core/index.js';
self.onmessage=async({data:{namespace,pause}})=>{
 try{
  const nodes=[],outputs=[];
  for(const [i,values] of [[1,[2,3,4]],[2,[5,6,7]]]){
   const b=Uint8Array.from(values),id='in'+i,out='out'+i;
   nodes.push({kind:'source',id,bytes:b.length,sha256:await sha256(b),load(o){o.set(b)}});
   nodes.push({kind:'compute',id:out,bytes:b.length,deps:[id],operator:'double-plus-one',version:'1',config:'{}',compute([x],o){for(let j=0;j<x.length;j++)o[j]=2*x[j]+1}});
   outputs.push(out);
  }
  const r=await new Continuum(namespace).build({nodes,outputs},{budgetBytes:65536,onProgress:async p=>{if(pause&&p.committed===3){self.postMessage({committed:p.committed});await new Promise(()=>{})}}});
  self.postMessage(r);
 }catch(e){self.postMessage({error:String(e)})}
};
