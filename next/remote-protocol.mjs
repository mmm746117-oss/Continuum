import {digest} from './engine.mjs';
import {canonicalParams,KERNEL_VERSION} from './operators.mjs';
export const MAX_REMOTE_BYTES=4*1048576,MAX_HEADER=2048,FRAME_TYPE='application/x-continuum-kernel-v1';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true}),HASH=/^[a-f0-9]{64}$/,UUID=/^[a-f0-9-]{36}$/;
const check=(v,m)=>{if(!v)throw Error(m)};
export function tokenValid(token){return typeof token==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(token)}
export function frame(meta,parts){
 const h=enc.encode(JSON.stringify(meta));check(h.length<=MAX_HEADER&&h.length>0,'header size');
 const bytes=new Uint8Array(4+h.length+parts.reduce((n,p)=>n+p.byteLength,0));new DataView(bytes.buffer).setUint32(0,h.length,false);
 bytes.set(h,4);let offset=4+h.length;for(const p of parts){bytes.set(p,offset);offset+=p.length}return bytes;
}
export function parseFrame(raw){
 check(raw instanceof Uint8Array&&raw.length>=5,'short frame');
 const n=new DataView(raw.buffer,raw.byteOffset,raw.byteLength).getUint32(0,false);
 check(n>0&&n<=MAX_HEADER&&4+n<=raw.length,'invalid frame header size');
 const meta=JSON.parse(dec.decode(raw.subarray(4,4+n)));check(meta&&typeof meta==='object'&&!Array.isArray(meta),'invalid header');
 return {meta,body:raw.subarray(4+n)};
}
export function validateShape(name,params,inputs,bytes,max=MAX_REMOTE_BYTES){
 const config=canonicalParams(name,params);
 check(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=max&&Array.isArray(inputs)&&inputs.length===(name==='add'?2:1)&&inputs.every(b=>b instanceof Uint8Array&&b.length===bytes),'remote kernel shape mismatch');return config;
}
export async function makeRequest(name,params,inputs,bytes,max){
 const config=validateShape(name,params,inputs,bytes,max);
 const id=crypto.randomUUID(),hashes=await Promise.all(inputs.map(digest));
 const meta={protocol:1,id,kernel:name,version:KERNEL_VERSION,params:config,bytes,hashes};
 return {id,raw:frame(meta,inputs)};
}
export async function readRequest(raw,max){
 const {meta:m,body}=parseFrame(raw);
 check(m.protocol===1&&typeof m.id==='string'&&UUID.test(m.id)&&m.version===KERNEL_VERSION&&Number.isSafeInteger(m.bytes)&&m.bytes>0&&m.bytes<=max,'unsupported request');
 const n=m.kernel==='add'?2:1;check(body.length===n*m.bytes&&Array.isArray(m.hashes)&&m.hashes.length===n&&m.hashes.every(h=>HASH.test(h)),'request shape mismatch');
 const inputs=Array.from({length:n},(_,i)=>body.subarray(i*m.bytes,(i+1)*m.bytes));
 const params=validateShape(m.kernel,m.params,inputs,m.bytes,max);
 const hashes=await Promise.all(inputs.map(digest));check(hashes.every((h,i)=>h===m.hashes[i]),'request digest mismatch');
 return {id:m.id,name:m.kernel,params,inputs,bytes:m.bytes};
}
export async function makeResponse(id,output){return frame({protocol:1,id,bytes:output.length,sha256:await digest(output)},[output])}
export async function readResponse(raw,id,bytes){
 const {meta:m,body}=parseFrame(raw);
 check(m.protocol===1&&m.id===id&&m.bytes===bytes&&body.length===bytes&&HASH.test(m.sha256),'response identity mismatch');
 check(await digest(body)===m.sha256,'response digest mismatch');return body;
}
// Read at most a configured frame size, without trusting Content-Length.
export async function readBounded(stream,max){
 check(stream&&Number.isSafeInteger(max)&&max>0,'invalid stream limit');
 // Bound retained allocation even if a peer fragments the body into tiny chunks.
 let out=new Uint8Array(Math.min(4096,max)),size=0;
 for await(const part of stream){
  const b=part instanceof Uint8Array?part:new Uint8Array(part),next=size+b.length;
  check(next<=max,'frame too large');
  if(next>out.length){const grown=new Uint8Array(Math.min(max,Math.max(next,2*out.length)));grown.set(out.subarray(0,size));out=grown}
  out.set(b,size);size=next;
 }
 return out.subarray(0,size);
}
