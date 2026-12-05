import {Worker} from 'node:worker_threads';
import {WorkerPool} from './worker-pool.mjs';
export function nativePool(size=4){
 return new WorkerPool(()=>{
  const w=new Worker(new URL('./worker-native.mjs',import.meta.url));
  return {send:(m,t)=>w.postMessage(m,t),listen:(receive,fail)=>{w.on('message',receive);w.on('error',fail);w.on('messageerror',fail);w.on('exit',code=>fail(Error('worker exited: '+code)))},terminate:()=>w.terminate()};
 },size);
}
