// Bounded worker pool. Transport must offer send, listen and terminate.
// Fail closed on transport error. No transparent retry of an uncertain task.
const aborted=()=>new DOMException('worker task cancelled','AbortError');
export class WorkerPool{
 constructor(factory,size=4){
  if(!Number.isSafeInteger(size)||size<1||size>16)throw Error('invalid pool size');
  this.slots=[];this.queue=[];this.seq=0;this.closed=false;this.active=0;this.peakActive=0;this.completed=0;
  try{for(let i=0;i<size;i++){
   const transport=factory(),slot={transport,task:null};
   this.slots.push(slot);transport.listen(m=>this.receive(slot,m),e=>this.fail(e));
  }}catch(e){this.fail(e);throw e}
 }
 run(name,params,inputs,bytes,signal){
  if(this.closed)return Promise.reject(Error('worker pool closed'));
  if(signal?.aborted)return Promise.reject(aborted());
  if(this.queue.length>=32)return Promise.reject(Error('worker queue capacity exceeded'));
  // Copy only on dispatch, and transfer copies, never detach engine-owned inputs.
  return new Promise((resolve,reject)=>{
   const task={id:++this.seq,name,params,inputs,bytes,signal,resolve,reject};
   this.queue.push(task);this.pump();
  });
 }
 pump(){
  if(this.closed)return;
  for(const slot of this.slots){
   if(slot.task)continue;
   while(this.queue.length){
    const t=this.queue.shift();
    if(t.signal?.aborted){t.reject(aborted());continue}
    slot.task=t;this.active++;this.peakActive=Math.max(this.peakActive,this.active);
    try{
     const copies=t.inputs.map(b=>new Uint8Array(b));
     slot.transport.send({id:t.id,name:t.name,params:t.params,inputs:copies,bytes:t.bytes},copies.map(b=>b.buffer));
    }catch(e){this.fail(e)}
    break;
   }
  }
 }
 receive(slot,m){
  if(this.closed)return;
  const t=slot.task;
  if(!t||m?.id!==t.id){this.fail(Error('worker protocol mismatch'));return}
  slot.task=null;this.active--;
  if(t.signal?.aborted)t.reject(aborted());
  else if(typeof m.error==='string')t.reject(Error(m.error));
  else if(!(m.output instanceof Uint8Array)||m.output.length!==t.bytes)t.reject(Error('invalid worker output'));
  else{this.completed++;t.resolve(m.output)}
  this.pump();
 }
 fail(error){
  if(this.closed)return;
  this.closed=true;
  for(const t of this.queue)t.reject(error);this.queue=[];
  for(const s of this.slots){s.task?.reject(error);s.task=null;try{const p=s.transport.terminate();p?.catch?.(()=>{})}catch{}}
  this.active=0;
 }
 async close(){
  if(this.closed)return;
  this.closed=true;for(const t of this.queue)t.reject(Error('worker pool closed'));this.queue=[];
  const jobs=this.slots.map(async s=>{s.task?.reject(Error('worker pool closed'));s.task=null;await s.transport.terminate()});
  this.active=0;await Promise.allSettled(jobs);
 }
 stats(){return {size:this.slots.length,active:this.active,peakActive:this.peakActive,completed:this.completed,closed:this.closed}}
}
