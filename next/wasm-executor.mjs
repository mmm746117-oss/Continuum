import {canonicalParams} from './operators.mjs';
const OPS=Object.freeze({copy:0,invert:1,xor:2,parity:3,add:4});
const check=(v,m)=>{if(!v)throw Error(m)};
/** Trusted local module, not an untrusted plugin sandbox. Fixed-capacity linear memory.
 *  Caller must reserve the reported resident memory separately from engine buffers.
 *  Synchronous execution in caller context; use workers for UI isolation.
 */
export class WasmExecutor{
 static async open(moduleBytes,{maxBytes=256*1024,memoryLimitBytes=16*1048576}={}){
  check(Number.isSafeInteger(maxBytes)&&maxBytes>=1&&maxBytes<=4*1048576&&Number.isSafeInteger(memoryLimitBytes)&&memoryLimitBytes>=1,'invalid WASM limits');
  const {instance}=await WebAssembly.instantiate(moduleBytes,{});
  const e=instance.exports;
  check(e.memory instanceof WebAssembly.Memory&&e.abi_version?.()===1&&typeof e.setup==='function'&&typeof e.execute==='function','invalid kernel ABI');
  const ptr=e.setup(maxBytes);
  check(Number.isInteger(ptr)&&ptr>0&&ptr+3*maxBytes<=e.memory.buffer.byteLength,'invalid kernel buffer');
  check(e.memory.buffer.byteLength<=memoryLimitBytes,'WASM resident memory exceeds limit');
  return new WasmExecutor(e,ptr,maxBytes,memoryLimitBytes);
 }
 constructor(e,ptr,cap,limit){this.e=e;this.ptr=ptr;this.cap=cap;this.limit=limit;this.completed=0;this.closed=false}
 async run(name,params,inputs,bytes,signal){
  check(!this.closed,'WASM executor closed');
  if(signal?.aborted)throw new DOMException('cancelled','AbortError');
  check(Object.hasOwn(OPS,name),'unknown kernel');
  const config=canonicalParams(name,params),n=name==='add'?2:1;
  check(Number.isSafeInteger(bytes)&&bytes>=1&&bytes<=this.cap&&Array.isArray(inputs)&&inputs.length===n&&inputs.every(b=>b instanceof Uint8Array&&b.length===bytes),'WASM kernel shape mismatch');
  const e=this.e,mem=new Uint8Array(e.memory.buffer);
  check(mem.byteLength<=this.limit,'WASM resident memory exceeds limit');
  mem.set(inputs[0],this.ptr);
  if(n===2)mem.set(inputs[1],this.ptr+this.cap);
  check(e.execute(OPS[name],bytes,config.mask??0)===1,'WASM kernel rejected');
  const after=new Uint8Array(e.memory.buffer);
  check(after.byteLength===mem.byteLength&&after.byteLength<=this.limit,'unexpected WASM memory growth');
  const result=after.slice(this.ptr+2*this.cap,this.ptr+2*this.cap+bytes);this.completed++;return result;
 }
 stats(){return {backend:'rust-wasm-v1',capacityBytes:this.cap,residentMemoryBytes:this.e?.memory.buffer.byteLength??0,completed:this.completed,closed:this.closed}}
 async close(){this.closed=true;this.e=null}
}
