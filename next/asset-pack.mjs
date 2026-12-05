import {digest} from './engine.mjs';
const enc=new TextEncoder(),MAX_U32=0xffffffff,MAX_FILES=4096,MAX_NODES=100000;
const table=Uint32Array.from({length:256},(_,n)=>{let x=n;for(let i=0;i<8;i++)x=(x>>>1)^((x&1)?0xedb88320:0);return x>>>0});
const check=(v,m)=>{if(!v)throw Error(m)};
const abort=s=>{if(s?.aborted)throw new DOMException('asset scan cancelled','AbortError')};
function u32(n){check(Number.isSafeInteger(n)&&n>=0&&n<MAX_U32,'ZIP32 size or offset limit');return n}
function pathName(path){
 check(typeof path==='string'&&path.length&&path===path.normalize('NFC')&&enc.encode(path).length<=240&&!/[\\\x00-\x1f\x7f<>:"|?*]/u.test(path)&&!path.split('/').some(s=>!s||s==='.'||s==='..'||/[. ]$/.test(s)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)),'unsafe or noncanonical asset path');return path;
}
function local(name,size,sum){
 const b=new Uint8Array(30+name.length),d=new DataView(b.buffer);
 d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(12,33,true);
 d.setUint32(14,sum,true);d.setUint32(18,size,true);d.setUint32(22,size,true);d.setUint16(26,name.length,true);b.set(name,30);return b;
}
function central(name,size,sum,offset){
 const b=new Uint8Array(46+name.length),d=new DataView(b.buffer);
 d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);
 d.setUint32(16,sum,true);d.setUint32(20,size,true);d.setUint32(24,size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);b.set(name,46);return b;
}
function end(count,size,offset){
 const b=new Uint8Array(22),d=new DataView(b.buffer);d.setUint32(0,0x06054b50,true);d.setUint16(8,count,true);d.setUint16(10,count,true);
 d.setUint32(12,size,true);d.setUint32(16,offset,true);return b;
}
async function literal(id,b){return {kind:'source',id,bytes:b.length,sha256:await digest(b),load(out){out.set(b)}}}
/** Deterministic stored ZIP32. Content-addressed chunks survive path changes,
 * offsets/CRC changes only invalidate affected headers. Inputs immutable.
 * General graph path: metadata resident; not out-of-core ZIP/ZIP64/compression.
 */
export async function planAssetPack(inputs,{budgetBytes=32*1048576,chunkBytes=256*1024,signal,onScan}={}){
 check(Array.isArray(inputs)&&inputs.length>=1&&inputs.length<=MAX_FILES,'invalid asset count');
 check(Number.isSafeInteger(chunkBytes)&&chunkBytes>=1&&chunkBytes<=4*1048576&&Number.isSafeInteger(budgetBytes)&&budgetBytes>=1,'invalid asset options');
 const items=inputs.map(x=>({path:pathName(x.path),blob:x.blob})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 const names=new Set(),ids=new Set();let total=0,nodesNeeded=1,headerBytes=22,maxAsset=0;
 for(const {path,blob} of items){
  const fold=path.toLowerCase();check(!names.has(fold),'duplicate asset path');names.add(fold);
  check(typeof blob?.slice==='function','invalid asset source');u32(blob.size);total=u32(total+blob.size);maxAsset=Math.max(maxAsset,blob.size);
  nodesNeeded+=2+Math.ceil(blob.size/chunkBytes);headerBytes+=76+2*enc.encode(path).length;
 }
 for(const n of names){const pieces=n.split('/');for(let i=1;i<pieces.length;i++)check(!names.has(pieces.slice(0,i).join('/')),'file and directory path conflict')}
 check(nodesNeeded<=MAX_NODES,'asset graph exceeds limit');
 const peakScanManagedBytes=6*Math.min(chunkBytes,maxAsset)+4*headerBytes+8192;
 check(peakScanManagedBytes<=budgetBytes,'managed reservation rejected for asset scan');
 const nodes=[],directory=[],assets=[];let offset=0,centralBytes=0,scanned=0;
 for(const {path,blob} of items){
  abort(signal);const name=enc.encode(path),prefix='a'+(await digest(name)).slice(0,48);
  check(!ids.has(prefix),'asset ID collision');ids.add(prefix);const content=[];let crc=0xffffffff;
  for(let i=0,at=0;at<blob.size;i++,at+=chunkBytes){
   abort(signal);const start=at,length=Math.min(chunkBytes,blob.size-at);
   const read=async()=>{const b=new Uint8Array(await blob.slice(start,start+length).arrayBuffer());check(b.length===length,'short asset read');return b};
   const b=await read();abort(signal);for(const x of b)crc=(crc>>>8)^table[(crc^x)&255];
   const sha256=await digest(b);
   content.push({kind:'source',id:prefix+'-d'+i,bytes:length,sha256,async load(out,s){abort(s);out.set(await read());abort(s)}});
   scanned+=length;await onScan?.(scanned,total);
  }
  const sum=(crc^0xffffffff)>>>0,lh=local(name,blob.size,sum),cd=central(name,blob.size,sum,offset);
  nodes.push(await literal(prefix+'-h',lh));for(const n of content)nodes.push(n);
  directory.push(await literal(prefix+'-c',cd));offset=u32(offset+lh.length+blob.size);centralBytes=u32(centralBytes+cd.length);
  assets.push({path,bytes:blob.size,crc32:sum});
 }
 for(const n of directory)nodes.push(n);nodes.push(await literal('zip-eocd',end(items.length,centralBytes,offset)));abort(signal);
 return {plan:{nodes,outputs:nodes.map(n=>n.id)},assets,zipBytes:u32(offset+centralBytes+22),peakScanManagedBytes};
}
