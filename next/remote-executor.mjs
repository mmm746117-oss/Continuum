import {MAX_REMOTE_BYTES,MAX_HEADER,FRAME_TYPE,tokenValid,makeRequest,readResponse,readBounded} from './remote-protocol.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const abort=s=>{if(s?.aborted)throw new DOMException('remote task cancelled','AbortError')};
function endpoint(value){
 const u=new URL(value);
 check((u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(u.hostname))&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/v1/kernel','remote endpoint must be HTTPS or loopback HTTP /v1/kernel');
 return u.href;
}
/** Trusted worker pool. TLS for non-loopback transport. Hashes check accidental
 * transport corruption, not dishonest workers. Never share a trusted CAS with
 * untrusted workers. Caller reserves network/runtime memory beyond engine estimate.
 */
export class RemoteExecutor{
 constructor({endpoints,token,maxBytes=256*1024,concurrency=4,timeoutMs=30000}){
  check(Array.isArray(endpoints)&&endpoints.length>=1&&endpoints.length<=16&&tokenValid(token),'invalid worker endpoints/token');
  check(Number.isSafeInteger(maxBytes)&&maxBytes>=1&&maxBytes<=MAX_REMOTE_BYTES&&Number.isSafeInteger(concurrency)&&concurrency>=1&&concurrency<=16&&Number.isSafeInteger(timeoutMs)&&timeoutMs>=1000&&timeoutMs<=120000,'invalid remote limits');
  this.endpoints=endpoints.map(endpoint);this.token=token;this.maxBytes=maxBytes;this.concurrency=concurrency;this.timeoutMs=timeoutMs;this.active=new Set();this.tasks=new Set();this.next=0;this.completed=0;this.peak=0;this.closed=false;this.perEndpoint=this.endpoints.map(()=>0);
 }
 async run(name,params,inputs,bytes,signal){
  check(!this.closed,'remote executor closed');abort(signal);check(this.active.size<this.concurrency,'remote concurrency limit exceeded');
  const c=new AbortController(),cancel=()=>c.abort(signal?.reason),timeout=setTimeout(()=>c.abort(new Error('remote timeout')),this.timeoutMs);
  signal?.addEventListener('abort',cancel,{once:true});this.active.add(c);this.peak=Math.max(this.peak,this.active.size);
  const i=this.next++%this.endpoints.length;
  const job=(async()=>{
   const {id,raw}=await makeRequest(name,params,inputs,bytes,this.maxBytes);abort(c.signal);
   const response=await fetch(this.endpoints[i],{method:'POST',headers:{'Content-Type':FRAME_TYPE,Authorization:'Bearer '+this.token},body:raw,signal:c.signal,redirect:'error',cache:'no-store'});
   if(!response.ok||response.headers.get('content-type')!==FRAME_TYPE){await response.body?.cancel();throw Error('remote worker rejected request: '+response.status)}
   const data=await readBounded(response.body,bytes+MAX_HEADER+4);
   const result=await readResponse(data,id,bytes);abort(c.signal);this.completed++;this.perEndpoint[i]++;return result;
  })();this.tasks.add(job);
  try{return await job}finally{this.tasks.delete(job);this.active.delete(c);clearTimeout(timeout);signal?.removeEventListener('abort',cancel)}
 }
 stats(){return {backend:'remote-v1',endpoints:this.endpoints.length,active:this.active.size,peakActive:this.peak,completed:this.completed,perEndpoint:[...this.perEndpoint],closed:this.closed}}
 async close(){if(this.closed)return;this.closed=true;for(const c of this.active)c.abort();await Promise.allSettled([...this.tasks]);this.token=''}
}
