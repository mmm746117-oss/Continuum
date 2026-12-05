import {Continuum,planAssetPack} from '../core/index.js';
let controller;
self.onmessage=async({data:m})=>{
 if(m.action==='cancel'){controller?.abort();return}
 if(controller){self.postMessage({type:'error',message:'busy'});return}
 controller=new AbortController();
 try{
  const {namespace,assets,cutAt}=m,engine=new Continuum(namespace),budgetBytes=8*1048576;
  const prepared=await planAssetPack(assets,{budgetBytes,chunkBytes:512*1024,signal:controller.signal,onScan:(done,total)=>self.postMessage({type:'scan',done,total})});
  const result=await engine.build(prepared.plan,{budgetBytes,signal:controller.signal,onProgress:async p=>{
   self.postMessage({type:'progress',...p});
   if(cutAt===p.committed){self.postMessage({type:'cut',committed:p.committed});await new Promise(()=>{})}
  }});
  self.postMessage({type:'done',result,assets:prepared.assets,zipBytes:prepared.zipBytes,scanPeak:prepared.peakScanManagedBytes});
 }catch(e){self.postMessage({type:'error',message:String(e)})}
 finally{controller=undefined;self.close()}
};