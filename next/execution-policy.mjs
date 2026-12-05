import {StreamEngine} from './stream-engine.mjs';
import {planChunks} from './chunks.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
/** Deterministic resource policy, not an autotuned fastest-path guarantee.
 *  Backend is explicitly chosen by caller (inline, worker pool, WASM executor).
 *  Mode selection independent of worker count and budget for stable resume identity.
 */
export function selectExecution(size,{chunkBytes=256*1024,mode='auto',residentNodeLimit=8192}={}){
 check(Number.isSafeInteger(size)&&size>0&&Number.isSafeInteger(chunkBytes)&&chunkBytes>=1&&chunkBytes<=4*1048576,'invalid file/chunk size');
 check(['auto','graph','stream'].includes(mode)&&Number.isSafeInteger(residentNodeLimit)&&residentNodeLimit>=2&&residentNodeLimit<=100000,'invalid execution policy');
 const chunks=Math.ceil(size/chunkBytes),nodes=chunks*2;
 check(chunks<=500000,'chunk count exceeds stream cap');
 const selected=mode==='auto'?(nodes>residentNodeLimit?'stream':'graph'):mode;
 check(selected!=='graph'||nodes<=100000,'graph node limit exceeded');
 return {mode:selected,chunks,nodes,reason:mode!=='auto'?'explicit':selected==='stream'?'resident node threshold exceeded':'within resident node threshold'};
}
export async function buildFile(store,project,source,options={}){
 const {mode='auto',residentNodeLimit=8192,...rest}=options;
 const selection=selectExecution(source?.size,{chunkBytes:rest.chunkBytes,mode,residentNodeLimit});
 const engine=new StreamEngine(store,project);
 const result=selection.mode==='stream'?await engine.buildStream(source,rest):await engine.build(await planChunks(source,rest),rest);
 return {selection,result,engine};
}
