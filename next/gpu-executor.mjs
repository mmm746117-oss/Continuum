import {canonicalParams} from './operators.mjs';
const OPS=Object.freeze({copy:0,invert:1,xor:2,parity:3,add:4});
const check=(v,m)=>{if(!v)throw Error(m)};
const abort=s=>{if(s?.aborted)throw new DOMException('GPU task cancelled','AbortError')};
// Packed four-byte lanes. Addition masks prevent carry between adjacent bytes.
export const GPU_SHADER=`
struct Params { words:u32, op:u32, mask:u32, padding:u32 };
@group(0) @binding(0) var<storage,read> a:array<u32>;
@group(0) @binding(1) var<storage,read> b:array<u32>;
@group(0) @binding(2) var<storage,read_write> dst:array<u32>;
@group(0) @binding(3) var<uniform> p:Params;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3<u32>) {
 let i=gid.x;
 if(i>=p.words){return;}
 let x=a[i];
 switch p.op {
  case 0u: {dst[i]=x;}
  case 1u: {dst[i]=~x;}
  case 2u: {dst[i]=x ^ (p.mask * 0x01010101u);}
  case 3u: {dst[i]=x & 0x01010101u;}
  case 4u: {
   let y=b[i];
   let lo=((x & 0x00ff00ffu)+(y & 0x00ff00ffu)) & 0x00ff00ffu;
   let hi=(((x >> 8u) & 0x00ff00ffu)+((y >> 8u) & 0x00ff00ffu)) & 0x00ff00ffu;
   dst[i]=lo | (hi << 8u);
  }
  default: {dst[i]=0u;}
 }
}
`;
/** Optional WebGPU executor; fixed device buffers, serial GPU submissions.
 * The caller reserves resident device memory separately from engine buffers.
 * No implicit fallback. Requires WebGPU and a secure context.
 */
export class GpuExecutor{
 static async open({maxBytes=256*1024,deviceLimitBytes=16*1048576,adapter}={}){
  check(Number.isSafeInteger(maxBytes)&&maxBytes>=1&&maxBytes<=4*1048576&&Number.isSafeInteger(deviceLimitBytes)&&deviceLimitBytes>0,'invalid GPU limits');
  const capacity=Math.ceil(maxBytes/4)*4,resident=4*capacity+16;
  check(resident<=deviceLimitBytes,'GPU resident buffer budget exceeded');
  adapter??=await globalThis.navigator?.gpu?.requestAdapter();
  check(adapter,'WebGPU adapter unavailable');
  const device=await adapter.requestDevice();
  const buffers=[];
  try{
   check(capacity<=device.limits.maxStorageBufferBindingSize&&capacity<=device.limits.maxBufferSize&&Math.ceil(capacity/256)<=device.limits.maxComputeWorkgroupsPerDimension,'GPU limits insufficient');
   const U=globalThis.GPUBufferUsage;
   const make=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);return b};
   device.pushErrorScope('validation');device.pushErrorScope('out-of-memory');
   let pipeline,bind;
   try{
    const a=make(capacity,U.STORAGE|U.COPY_DST),b=make(capacity,U.STORAGE|U.COPY_DST),out=make(capacity,U.STORAGE|U.COPY_SRC),read=make(capacity,U.COPY_DST|U.MAP_READ),params=make(16,U.UNIFORM|U.COPY_DST);
    const module=device.createShaderModule({code:GPU_SHADER});
    const info=await module.getCompilationInfo();check(!info.messages.some(m=>m.type==='error'),info.messages.map(m=>m.message).join('; '));
    pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
    bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[a,b,out,params].map((buffer,binding)=>({binding,resource:{buffer}}))});
   }finally{const oom=await device.popErrorScope(),err=await device.popErrorScope();if(oom||err)throw Error('GPU initialization: '+(oom??err).message)}
   return new GpuExecutor(device,buffers,pipeline,bind,maxBytes,capacity,resident);
  }catch(e){for(const b of buffers)b.destroy();device.destroy();throw e}
 }
 constructor(device,buffers,pipeline,bind,maxBytes,capacity,resident){
  this.device=device;this.buffers=buffers;this.pipeline=pipeline;this.bind=bind;this.cap=maxBytes;this.capacity=capacity;this.resident=resident;
  this.tail=Promise.resolve();this.pending=0;this.completed=0;this.closed=false;this.lost=false;
  device.lost.then(()=>{this.lost=true});
 }
 async run(name,params,inputs,bytes,signal){
  check(!this.closed&&!this.lost,'GPU executor unavailable');abort(signal);
  check(Object.hasOwn(OPS,name),'unknown GPU kernel');const config=canonicalParams(name,params);
  check(Number.isSafeInteger(bytes)&&bytes>=1&&bytes<=this.cap&&Array.isArray(inputs)&&inputs.length===(name==='add'?2:1)&&inputs.every(b=>b instanceof Uint8Array&&b.length===bytes),'GPU kernel shape mismatch');
  check(this.pending<16,'GPU queue full');this.pending++;
  const job=this.tail.then(()=>this.execute(name,config,inputs,bytes,signal));
  this.tail=job.catch(()=>{});
  try{return await job}finally{this.pending--}
 }
 async execute(name,config,inputs,bytes,signal){
  abort(signal);check(!this.lost,'GPU device lost');
  const d=this.device,[a,b,out,read,params]=this.buffers,n=Math.ceil(bytes/4)*4;
  const upload=(target,source)=>{
   if(source.byteLength===n)d.queue.writeBuffer(target,0,source);
   else{const padded=new Uint8Array(n);padded.set(source);d.queue.writeBuffer(target,0,padded)}
  };
  d.pushErrorScope('validation');d.pushErrorScope('out-of-memory');
  let result,mapped=false,failed;
  try{
   upload(a,inputs[0]);if(name==='add')upload(b,inputs[1]);
   d.queue.writeBuffer(params,0,new Uint32Array([n/4,OPS[name],config.mask??0,0]));
   const encoder=d.createCommandEncoder(),pass=encoder.beginComputePass();
   pass.setPipeline(this.pipeline);pass.setBindGroup(0,this.bind);pass.dispatchWorkgroups(Math.ceil(n/256));pass.end();
   encoder.copyBufferToBuffer(out,0,read,0,n);d.queue.submit([encoder.finish()]);
   await read.mapAsync(globalThis.GPUMapMode.READ,0,n);mapped=true;
   result=new Uint8Array(read.getMappedRange(0,n)).slice(0,bytes);
  }catch(e){failed=e}
  finally{
   if(mapped)read.unmap();
   const oom=await d.popErrorScope(),validation=await d.popErrorScope();
   if(!failed&&(oom||validation))failed=Error('GPU error: '+(oom??validation).message);
  }
  if(failed)throw failed;abort(signal);check(!this.lost,'GPU device lost');this.completed++;return result;
 }
 stats(){return {backend:'webgpu-v1',capacityBytes:this.cap,residentDeviceBufferBytes:this.closed?0:this.resident,completed:this.completed,pending:this.pending,closed:this.closed,lost:this.lost}}
 async close(){if(this.closed)return;this.closed=true;await this.tail;for(const b of this.buffers)b.destroy();this.device.destroy()}
}
