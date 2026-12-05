import {kernel,canonicalParams,KERNEL_VERSION} from './operators.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const integer=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
const abort=s=>{if(s?.aborted)throw new DOMException('calibration cancelled','AbortError')};
const equal=(a,b)=>a instanceof Uint8Array&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const inline={async run(name,params,inputs,n){const out=new Uint8Array(n);kernel(name,params,inputs,out);return out}};
/** Explicit opt-in calibration. Only caller-approved, already-open trusted backends.
 * Exact kernel + size buckets; unknown workloads stay on inline CPU.
 * No runtime fallback on errors; no user data leaves device during calibration.
 * External executor resident buffers must be accounted for separately by caller.
 */
export class AdaptiveExecutor{
 static async calibrate({candidates=[],sizes=[4096,65536,262144],kernels=['xor'],budgetBytes=8*1048576,samples=3,minSampleMs=12,maxRounds=128,margin=0.15,signal}={}){
  check(Array.isArray(candidates)&&candidates.length<=4&&Array.isArray(sizes)&&sizes.length>=1&&sizes.length<=8&&Array.isArray(kernels)&&kernels.length>=1&&kernels.length<=5,'invalid calibration workload');
  check(integer(budgetBytes,1,Number.MAX_SAFE_INTEGER)&&integer(samples,3,9)&&integer(minSampleMs,1,100)&&integer(maxRounds,1,1024)&&typeof margin==='number'&&margin>=0&&margin<1,'invalid calibration options');
  const names=new Set(['inline']),arms=[{id:'inline',executor:inline,maxBytes:4*1048576}];
  for(const c of candidates){
   check(typeof c.id==='string'&&/^[A-Za-z0-9._-]{1,32}$/.test(c.id)&&!names.has(c.id)&&typeof c.executor?.run==='function'&&integer(c.maxBytes,1,4*1048576),'invalid calibration candidate');
   names.add(c.id);arms.push({...c});
  }
  check(new Set(sizes).size===sizes.length&&new Set(kernels).size===kernels.length,'duplicate calibration cases');
  const routes=new Map(),rows=[];
  for(const name of kernels){
   const params=canonicalParams(name,name==='xor'?{mask:165}:{}),arity=name==='add'?2:1;
   for(const n of sizes){
    abort(signal);check(integer(n,1,4*1048576)&&24*n+16384<=budgetBytes,'calibration reservation rejected');
    const makeInputs=()=>Array.from({length:arity},(_,k)=>Uint8Array.from({length:n},(_,i)=>(i*31+(i>>>8)*17+k*71)&255));
    const inputs=makeInputs();
    const reference=await inline.run(name,params,inputs,n),eligible=arms.filter(a=>n<=a.maxBytes);
    const result=new Map(eligible.map(a=>[a.id,{times:[],rounds:[],failure:null}]));
    // Warm each executor before timing. Verify output and input preservation separately.
    for(const a of eligible){
     try{const inputs=makeInputs(),out=await a.executor.run(name,params,inputs,n,signal);check(equal(out,reference),'calibration oracle mismatch');check(inputs.every((v,k)=>v.every((x,i)=>x===((i*31+(i>>>8)*17+k*71)&255))),'calibration input mutated')}
     catch(e){abort(signal);if(a.id==='inline')throw e;result.get(a.id).failure=String(e)}
    }
    for(let trial=0;trial<samples;trial++){
     for(const a of [...eligible.slice(trial%eligible.length),...eligible.slice(0,trial%eligible.length)]){
      abort(signal);const r=result.get(a.id);if(r.failure)continue;
      try{
       const inputs=makeInputs();let count=0,out,elapsed=0;const start=performance.now();
       do{abort(signal);out=await a.executor.run(name,params,inputs,n,signal);count++;elapsed=performance.now()-start}while(count<maxRounds&&elapsed<minSampleMs);
       check(equal(out,reference),'calibration oracle mismatch');
       check(inputs.every((v,k)=>v.every((x,i)=>x===((i*31+(i>>>8)*17+k*71)&255))),'calibration input mutated');
       r.times.push(elapsed/count);r.rounds.push(count);
      }catch(e){abort(signal);if(a.id==='inline')throw e;r.failure=String(e)}
     }
    }
    const measured=eligible.map(a=>{const r=result.get(a.id);return {id:a.id,...r,medianMs:r.failure||r.times.length!==samples?null:median(r.times)}});
    const baseline=measured[0].medianMs;let selected='inline',best=baseline;
    // Do not choose a candidate on zero-duration or near-tie measurements.
    if(baseline>0)for(const m of measured.slice(1))if(m.medianMs>0&&m.medianMs<best&&m.medianMs<=baseline*(1-margin)){selected=m.id;best=m.medianMs}
    routes.set(name+':'+n,selected);rows.push({kernel:name,bytes:n,selected,measurements:measured});
   }
  }
  return new AdaptiveExecutor(arms,routes,rows);
 }
 constructor(arms,routes,rows){this.arms=new Map(arms.map(a=>[a.id,a.executor]));this.routes=routes;this.rows=rows;this.counts=new Map(arms.map(a=>[a.id,0]));this.closed=false}
 async run(name,params,inputs,bytes,signal){
  check(!this.closed,'adaptive executor closed');abort(signal);
  const config=canonicalParams(name,params);check(integer(bytes,1,4*1048576)&&Array.isArray(inputs)&&inputs.length===(name==='add'?2:1)&&inputs.every(b=>b instanceof Uint8Array&&b.length===bytes),'adaptive kernel shape mismatch');
  const id=this.routes.get(name+':'+bytes)??'inline',out=await this.arms.get(id).run(name,config,inputs,bytes,signal);
  abort(signal);check(out instanceof Uint8Array&&out.length===bytes,'adaptive backend invalid result');this.counts.set(id,this.counts.get(id)+1);return out;
 }
 stats(){return {backend:'adaptive-v1',kernelVersion:KERNEL_VERSION,calibration:structuredClone(this.rows),counts:Object.fromEntries(this.counts),closed:this.closed}}
 // Borrowed backends: the caller owns and closes them.
 async close(){this.closed=true}
}
