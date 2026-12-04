// Shared fixture and oracle are compiled from the raw baseline without modification.
export * from '../../dist/bench/terrain.js';
export { expected } from '../../dist/bench/oracle.js';
import { shape, hash, key, outputs, storageKey, children, reduce } from '../../dist/bench/terrain.js';
import { expected } from '../../dist/bench/oracle.js';
export const size=c=>{const [w,h]=shape(c);return w*h*(c.level?4:2)};
export class Budget {
  constructor(limit=8*1048576){this.limit=limit;this.peak=0;this.live=0}
  async with(bytes,fn){if(this.live||bytes>this.limit)throw Error('managed reservation rejected');
    this.live=bytes;this.peak=Math.max(this.peak,bytes);
    try{return await fn()}finally{this.live=0}}
  tile(c,fn){return this.with(4*(size(c)+(c.level?children(c).reduce((n,k)=>n+size(k),0):0))+4096,fn)}
}
export async function checked(tile,c){
  if(!tile||!(tile.bytes instanceof Uint8Array)||tile.bytes.length!==size(c)||await hash(tile.bytes)!==tile.digest)
    throw Error('tile integrity '+key(c));
  return tile.bytes;
}
export async function calculate(c,g,read){
  const map=new Map();
  for(const k of children(c))map.set(key(k),await checked(await read(storageKey(g,k)),k));
  return reduce(c,map);
}
export async function verify(g,read){
  let bytes=0;
  for(const c of outputs){
    const a=await checked(await read(storageKey(g,c)),c),b=expected(c.level,c.x,c.y,g===1);
    if(a.length!==b.length||a.some((v,i)=>v!==b[i]))throw Error('oracle mismatch '+key(c));
    bytes+=a.length;
  }
  return {generation:g,verified:outputs.length,bytes};
}
