// Deterministic byte kernels, deliberately shared by local and worker execution.
export const KERNEL_VERSION='1';
export function kernel(name,params,inputs,out){
 const input=inputs[0];
 if(!(out instanceof Uint8Array)||!Array.isArray(inputs)||inputs.some(x=>!(x instanceof Uint8Array)||x.length!==out.length))throw Error('kernel shape mismatch');
 switch(name){
 case 'copy':
 case 'invert':
 case 'xor':
 case 'parity':
  if(inputs.length!==1)throw Error('unary kernel requires one input');
  if(name==='xor'&&(!Number.isInteger(params?.mask)||params.mask<0||params.mask>255))throw Error('invalid XOR mask');
  for(let i=0;i<out.length;i++)out[i]=name==='copy'?input[i]:name==='invert'?255-input[i]:name==='parity'?input[i]&1:input[i]^params.mask;
  break;
 case 'add':
  if(inputs.length!==2)throw Error('add requires two inputs');
  for(let i=0;i<out.length;i++)out[i]=inputs[0][i]+inputs[1][i];
  break;
 default:throw Error('unknown kernel: '+name);
 }
}
export function canonicalParams(name,params={}){
 if(name==='xor'){if(!Number.isInteger(params.mask)||params.mask<0||params.mask>255)throw Error('invalid XOR mask');return {mask:params.mask}}
 if(!['copy','invert','parity','add'].includes(name))throw Error('unknown kernel: '+name);
 return {};
}
// Additional reservation for copied transfer buffers and worker result. The base engine
// separately reserves input/output buffers. This is a cooperative byte estimate, not RSS.
export function kernelNode({id,name,params={},deps,bytes},pool){
 const config=canonicalParams(name,params);
 if(!Number.isSafeInteger(bytes)||bytes<1||!Array.isArray(deps)||deps.length!==(name==='add'?2:1))throw Error('kernel node shape');
 return {kind:'compute',id,bytes,deps:[...deps],operator:'continuum.builtin.'+name,version:KERNEL_VERSION,config:JSON.stringify(config),
  scratchBytes:pool?2*bytes*(deps.length+1):0,
  async compute(inputs,out,signal){
   if(pool){const r=await pool.run(name,config,inputs,out.length,signal);out.set(r)}
   else kernel(name,config,inputs,out);
  }};
}
