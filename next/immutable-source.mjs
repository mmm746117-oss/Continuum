// An explicit owned byte snapshot. No File, external revision token or
// caller-supplied hash can enter the scan cache.
const owned=new WeakMap();
export function createImmutableSource(parts){
 if(!Array.isArray(parts)||!parts.length||!parts.every(p=>p instanceof Uint8Array&&p.buffer instanceof ArrayBuffer))throw Error('expected ordinary ArrayBuffer-backed byte arrays');
 const blob=new Blob(parts);if(!blob.size)throw Error('empty snapshot');
 const source=Object.freeze({size:blob.size,slice:(start,end)=>blob.slice(start,end)});
 owned.set(source,{stream:null});return source;
}
export function cachedStreamIdentity(source,seed){
 const item=owned.get(source)?.stream;return item?.seed===seed?item.identity:null;
}
export function rememberStreamIdentity(source,seed,identity){
 const item=owned.get(source);if(item)item.stream={seed,identity};
}
export function clearSourceScan(source){
 const item=owned.get(source);if(item)item.stream=null;
}
