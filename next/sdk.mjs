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
