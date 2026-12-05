import type {Plan,SourceNode} from './types.js';
import {sha256} from './plan.js';
import {StreamSHA256} from './stream-hash.js';
import {MAX_PLAN_NODES,MAX_NODE_BYTES} from './limits.js';
export interface AssetInput {path:string;blob:Blob}
export interface AssetPackOptions {budgetBytes:number;chunkBytes?:number;signal?:AbortSignal;onScan?:(done:number,total:number)=>void|Promise<void>}
export interface AssetRecord {path:string;bytes:number;sha256:string;crc32:number}
const encoder=new TextEncoder(), MAX_FILES=128,MAX_NODES=MAX_PLAN_NODES,MAX_U32=0xffffffff;
const table=Uint32Array.from({length:256},(_,n)=>{let x=n;for(let i=0;i<8;i++)x=(x>>>1)^((x&1)?0xedb88320:0);return x>>>0});
function crc(c:number,b:Uint8Array){for(const x of b)c=(c>>>8)^table[(c^x)&255];return c>>>0}
function cancelled(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('asset scan cancelled','AbortError')}
function u32(n:number){if(!Number.isSafeInteger(n)||n<0||n>=MAX_U32)throw Error('ZIP32 size or offset limit');return n}
function validPath(path:string){
 if(typeof path!=='string'||!path.length||path!==path.normalize('NFC')||encoder.encode(path).length>240||/[\\\x00-\x1f\x7f<>:"|?*]/u.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..'||/[. ]$/.test(s)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)))throw Error('unsafe or noncanonical asset path');
 return path;
}
function local(name:Uint8Array,size:number,sum:number){
 const b=new Uint8Array(30+name.length),d=new DataView(b.buffer);
 d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);
 d.setUint16(12,33,true);d.setUint32(14,sum,true);d.setUint32(18,size,true);d.setUint32(22,size,true);d.setUint16(26,name.length,true);b.set(name,30);return b;
}
function central(name:Uint8Array,size:number,sum:number,offset:number){
 const b=new Uint8Array(46+name.length),d=new DataView(b.buffer);
 d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);
 d.setUint16(14,33,true);d.setUint32(16,sum,true);d.setUint32(20,size,true);d.setUint32(24,size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);b.set(name,46);return b;
}
function end(count:number,size:number,offset:number){
 const b=new Uint8Array(22),d=new DataView(b.buffer);
 d.setUint32(0,0x06054b50,true);d.setUint16(8,count,true);d.setUint16(10,count,true);d.setUint32(12,size,true);d.setUint32(16,offset,true);return b;
}
async function literal(id:string,bytes:Uint8Array):Promise<SourceNode>{
 return {kind:'source',id,bytes:bytes.length,sha256:await sha256(bytes),load(out){out.set(bytes)}};
}
/** Deterministic, uncompressed ZIP32. Paths, chunk boundaries, CRCs and content are verified by plan identity. */
export async function planAssetPack(inputs:readonly AssetInput[],options:AssetPackOptions):Promise<{plan:Plan;assets:AssetRecord[];zipBytes:number;peakScanManagedBytes:number}>{
 if(!Array.isArray(inputs)||!inputs.length||inputs.length>MAX_FILES)throw Error('asset count must be 1..128');
 const chunk=options.chunkBytes??512*1024,budget=options.budgetBytes;
 if(!Number.isSafeInteger(chunk)||chunk<1||chunk>MAX_NODE_BYTES||!Number.isSafeInteger(budget)||budget<1)throw Error('invalid chunk or budget');
 const items=inputs.map(x=>({path:validPath(x.path),blob:x.blob})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 const names=new Set<string>(),ids=new Set<string>();let total=0,nodesNeeded=1,headerBytes=22;
 for(const item of items){
  const fold=item.path.toLowerCase();if(names.has(fold))throw Error('duplicate asset path');names.add(fold);
  u32(item.blob.size);total=u32(total+item.blob.size);
  nodesNeeded+=2+Math.ceil(item.blob.size/chunk);
  headerBytes+=76+2*encoder.encode(item.path).length;
 }
 for(const name of names){const parts=name.split('/');for(let i=1;i<parts.length;i++)if(names.has(parts.slice(0,i).join('/')))throw Error('file and directory path conflict')}
 if(nodesNeeded>MAX_NODES)throw Error('asset plan exceeds '+MAX_NODES+' nodes');
 // Retained headers + scan work buffers (metadata objects and caller Blob backing storage excluded).
 const scanPeak=4*Math.min(chunk,Math.max(...items.map(x=>x.blob.size)))+4*headerBytes+4096;
 if(scanPeak>budget)throw Error('managed reservation rejected for asset scan');
 const nodes:SourceNode[]=[],directory:SourceNode[]=[],assets:AssetRecord[]=[];
 let offset=0,scanned=0,centralSize=0;
 for(const {path,blob} of items){
  cancelled(options.signal);
  const name=encoder.encode(path),prefix='a'+(await sha256(name)).slice(0,48);
  if(ids.has(prefix))throw Error('asset ID collision');ids.add(prefix);
  const content:SourceNode[]=[],hash=new StreamSHA256();let sum=0xffffffff;
  for(let i=0,start=0;start<blob.size;i++,start+=chunk){
   cancelled(options.signal);const length=Math.min(chunk,blob.size-start),at=start;
   const digest=await (async()=>{const b=new Uint8Array(await blob.slice(at,at+length).arrayBuffer());if(b.length!==length)throw Error('short asset read');cancelled(options.signal);sum=crc(sum,b);hash.update(b);return sha256(b)})();
   content.push({kind:'source',id:prefix+'-d'+i,bytes:length,sha256:digest,async load(out,signal){cancelled(signal);const b=new Uint8Array(await blob.slice(at,at+length).arrayBuffer());if(b.length!==length)throw Error('short asset read');cancelled(signal);out.set(b)}});
   scanned+=length;await options.onScan?.(scanned,total);
  }
  sum=(sum^0xffffffff)>>>0;const lh=local(name,blob.size,sum),cd=central(name,blob.size,sum,offset);
  nodes.push(await literal(prefix+'-h',lh),...content);directory.push(await literal(prefix+'-c',cd));
  offset=u32(offset+lh.length+blob.size);centralSize=u32(centralSize+cd.length);
  assets.push({path,bytes:blob.size,sha256:hash.digestHex(),crc32:sum});
 }
 const eocd=end(items.length,centralSize,offset);
 nodes.push(...directory,await literal('zip-eocd',eocd));cancelled(options.signal);
 return {plan:{nodes,outputs:nodes.map(n=>n.id)},assets,zipBytes:u32(offset+centralSize+22),peakScanManagedBytes:scanPeak};
}
