import {WorkerPool} from './worker-pool.mjs';
export function browserPool(size=4){
 return new WorkerPool(()=>{
  const w=new Worker(new URL('./worker-browser.mjs',import.meta.url),{type:'module'});
  return {send:(m,t)=>w.postMessage(m,t),listen:(receive,fail)=>{w.onmessage=e=>receive(e.data);w.onerror=e=>fail(Error(e.message||'worker error'));w.onmessageerror=()=>fail(Error('worker message error'))},terminate:()=>w.terminate()};
 },size);
}
