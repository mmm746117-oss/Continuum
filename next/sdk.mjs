export {NextEngine,digest} from './engine.mjs';
export {WasmExecutor} from './wasm-executor.mjs';
export {selectExecution,buildFile} from './execution-policy.mjs';
export {StreamEngine} from './stream-engine.mjs';
export {planChunks} from './chunks.mjs';
export {kernelNode} from './operators.mjs';
export {collectGarbage,inspectMaintenance} from './gc.mjs';
// Stream one verified output at a time. The sink is caller-owned; atomic publication
// of the internal root does not imply atomicity of the external destination.
export async function writePublished(engine,sink,{budgetBytes=32*1048576,signal,batchSize=32,expectedGeneration,expectedIdentity}={}){
 let bytes=0,chunks=0;
 const receipt=await engine.visitPublished(budgetBytes,async(entry,buffer)=>{
  await sink(buffer,entry);bytes+=buffer.byteLength;chunks++;
 },signal,{batchSize,expectedGeneration,expectedIdentity});
 return {...receipt,bytes,chunks};
}
export {AdaptiveExecutor} from './adaptive-executor.mjs';
export {planAssetPack} from './asset-pack.mjs';
export {createImmutableSource,clearSourceScan} from './immutable-source.mjs';

export {PagedGraphEngine} from './paged-graph.mjs';

// Build and stream a resident graph without a redundant warm output traversal.
// The sink must stage its output and commit only after this promise resolves.
// Non-topological output ordering uses the ordinary pinned export path.
export async function buildAndWriteGraph(engine,plan,sink,options={}){
 if(typeof sink!=='function'||options.onVerifiedOutput!==undefined)throw Error('invalid graph sink or visitor option');
 const {budgetBytes=32*1048576,signal,batchSize=32,...buildOptions}=options;
 if(!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>128)throw Error('invalid export limits');
 if(options.expectedGeneration!==undefined||options.expectedIdentity!==undefined)throw Error('publication guards are derived from build result');
 const indices=new Map((Array.isArray(plan?.nodes)?plan.nodes:[]).map((n,i)=>[n?.id,i]));
 const ordered=Array.isArray(plan?.outputs)&&plan.outputs.every((id,i)=>indices.has(id)&&(i===0||indices.get(id)>indices.get(plan.outputs[i-1])));
 let bytes=0,chunks=0;
 const build=await engine.build(plan,{...buildOptions,budgetBytes,signal,onVerifiedOutput:ordered?async(entry,buffer)=>{
  await sink(buffer,entry);bytes+=buffer.byteLength;chunks++;
 }:undefined});
 if(build.visitedUnchanged){
  if(chunks!==plan.outputs.length)throw Error('fused output count mismatch');
  return {build,receipt:{identity:build.identity,generation:build.generation,bytes,chunks,peakManagedBytes:build.peakManagedBytes,fused:true}};
 }
 if(chunks!==0)throw Error('unexpected fused output');
 const receipt=await writePublished(engine,sink,{budgetBytes,signal,batchSize,expectedGeneration:build.generation,expectedIdentity:build.identity});
 return {build,receipt:{...receipt,fused:false}};
}
